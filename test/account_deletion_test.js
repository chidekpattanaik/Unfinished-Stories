const assert = require('assert');
const fs = require('fs');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const { pathToFileURL } = require('url');
const jwt = require('jsonwebtoken');

const TEST_DB = path.resolve(__dirname, 'account_deletion_test.sqlite');
if (fs.existsSync(TEST_DB)) {
  fs.unlinkSync(TEST_DB);
}

process.env.DB_PATH = TEST_DB;
process.env.DB_CLIENT = 'sqlite';
process.env.JWT_SECRET = 'account_deletion_test_secret_2026';
process.env.NODE_ENV = 'test';
process.env.GOOGLE_CLIENT_ID = 'test-google-client-id.apps.googleusercontent.com';

const app = require('../src/app');
const { initializeDatabase, getRow, getAllRows, closeDatabase } = require('../src/config/database');

let passed = 0;
function check(condition, label) {
  assert(condition, label);
  console.log(`  ✓ PASS: ${label}`);
  passed++;
}

async function apiJson(baseUrl, pathname, { method = 'GET', token = null, body = undefined } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${pathname}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  return { status: res.status, data };
}

async function run() {
  let server = null;
  try {
    await initializeDatabase();

    // Configure mock Google RS256 signer so Google-only account deletion can also be verified
    const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    const signGoogleJwt = (payload) => jwt.sign(payload, privateKey, { algorithm: 'RS256', keyid: 'test-del-key' });
    app.set('googleTokenVerifier', async (token) => {
      const decoded = jwt.verify(token, publicKey, {
        algorithms: ['RS256'],
        audience: process.env.GOOGLE_CLIENT_ID,
        issuer: ['https://accounts.google.com', 'accounts.google.com']
      });
      return {
        sub: decoded.sub,
        email: decoded.email.toLowerCase(),
        emailVerified: true,
        name: decoded.name || '',
        givenName: decoded.given_name || ''
      };
    });

    server = http.createServer(app);
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;
    const baseUrl = `http://127.0.0.1:${port}/api`;

    console.log('\n--- 1. Creating Multi-User Relational Dataset ---');
    const aliceReg = await apiJson(baseUrl, '/auth/register', {
      method: 'POST',
      body: { username: 'alice_del', email: 'alice_del@example.com', password: 'Password123!' }
    });
    const bobReg = await apiJson(baseUrl, '/auth/register', {
      method: 'POST',
      body: { username: 'bob_keep', email: 'bob_keep@example.com', password: 'Password123!' }
    });
    const charlieReg = await apiJson(baseUrl, '/auth/register', {
      method: 'POST',
      body: { username: 'charlie_keep', email: 'charlie_keep@example.com', password: 'Password123!' }
    });

    check(aliceReg.status === 201 && bobReg.status === 201 && charlieReg.status === 201, 'Three users registered cleanly');
    const aliceToken = aliceReg.data.token;
    const bobToken = bobReg.data.token;
    const charlieToken = charlieReg.data.token;
    const aliceId = aliceReg.data.user.id;
    const bobId = bobReg.data.user.id;
    const charlieId = charlieReg.data.user.id;

    // Alice creates prose, poetry, couplet, and an unfinished story
    const aliceStoryRes = await apiJson(baseUrl, '/writings', {
      method: 'POST',
      token: aliceToken,
      body: { title: 'Alice Deleted Prose', content: 'A short prose piece by Alice.', type: 'short_story' }
    });
    const alicePoemRes = await apiJson(baseUrl, '/writings', {
      method: 'POST',
      token: aliceToken,
      body: { title: 'Alice Deleted Poem', content: 'Stanza one\nStanza two', type: 'poetry' }
    });
    const aliceCoupletRes = await apiJson(baseUrl, '/writings', {
      method: 'POST',
      token: aliceToken,
      body: { title: 'Alice Couplet', line1: 'Ink settles on the page,', line2: 'then vanishes without a trace.', type: 'couplet' }
    });
    const aliceUnfinishedRes = await apiJson(baseUrl, '/stories', {
      method: 'POST',
      token: aliceToken,
      body: { title: 'Alice Open Tale', content: 'The door stood ajar at dusk.' }
    });

    // Bob creates his own writings and unfinished story
    const bobWritingRes = await apiJson(baseUrl, '/writings', {
      method: 'POST',
      token: bobToken,
      body: { title: 'Bob Preserved Prose', content: 'Bob still remains in the library.', type: 'short_story' }
    });
    const bobUnfinishedRes = await apiJson(baseUrl, '/stories', {
      method: 'POST',
      token: bobToken,
      body: { title: 'Bob Preserved Tale', content: 'The lantern burned past midnight.' }
    });

    check(
      aliceStoryRes.status === 201 &&
      alicePoemRes.status === 201 &&
      aliceCoupletRes.status === 201 &&
      aliceUnfinishedRes.status === 201 &&
      bobWritingRes.status === 201 &&
      bobUnfinishedRes.status === 201,
      'Alice and Bob published works successfully'
    );

    const aliceUnfinishedId = aliceUnfinishedRes.data.story.id;
    const bobUnfinishedId = bobUnfinishedRes.data.story.id;

    // Cross-user endings: Bob writes ending on Alice's story; Alice writes ending on Bob's story; Bob writes ending on Bob's story
    const bobOnAliceEnding = await apiJson(baseUrl, `/stories/${aliceUnfinishedId}/endings`, {
      method: 'POST',
      token: bobToken,
      body: { content: 'Bob stepped through Alice door.' }
    });
    const aliceOnBobEnding = await apiJson(baseUrl, `/stories/${bobUnfinishedId}/endings`, {
      method: 'POST',
      token: aliceToken,
      body: { content: 'Alice trimmed the lantern wick.' }
    });
    const bobOnBobEnding = await apiJson(baseUrl, `/stories/${bobUnfinishedId}/endings`, {
      method: 'POST',
      token: bobToken,
      body: { content: 'Bob watched the harbor lights.' }
    });
    check(
      bobOnAliceEnding.status === 201 && aliceOnBobEnding.status === 201 && bobOnBobEnding.status === 201,
      'Cross-story endings created cleanly'
    );

    // Friendships: Alice <-> Bob (accepted), Alice -> Charlie (pending), Bob <-> Charlie (accepted)
    const reqAB = await apiJson(baseUrl, `/friends/request/${bobId}`, { method: 'POST', token: aliceToken });
    const accAB = await apiJson(baseUrl, `/friends/requests/${reqAB.data.friendship.id}/accept`, { method: 'POST', token: bobToken });
    const reqAC = await apiJson(baseUrl, `/friends/request/${charlieId}`, { method: 'POST', token: aliceToken });
    const reqBC = await apiJson(baseUrl, `/friends/request/${charlieId}`, { method: 'POST', token: bobToken });
    const accBC = await apiJson(baseUrl, `/friends/requests/${reqBC.data.friendship.id}/accept`, { method: 'POST', token: charlieToken });
    check(accAB.status === 200 && reqAC.status === 201 && accBC.status === 200, 'Friendships established cleanly');

    console.log('\n--- 2. Testing Security & Authorization Guards ---');
    const unauthDel = await apiJson(baseUrl, '/users/profile', {
      method: 'DELETE',
      body: { confirmation: 'DELETE' }
    });
    check(unauthDel.status === 401, 'Unauthenticated account deletion rejected (401)');

    const badTokenDel = await apiJson(baseUrl, '/users/profile', {
      method: 'DELETE',
      token: 'not.a.valid.jwt',
      body: { confirmation: 'DELETE' }
    });
    check(badTokenDel.status === 401, 'Invalid JWT account deletion rejected (401)');

    const idorPathDel = await apiJson(baseUrl, `/users/${bobId}`, {
      method: 'DELETE',
      token: aliceToken,
      body: { confirmation: 'DELETE' }
    });
    check(idorPathDel.status === 404, 'Arbitrary /api/users/:id DELETE route does not exist (404)');

    const idorBodyDel = await apiJson(baseUrl, '/users/profile', {
      method: 'DELETE',
      token: aliceToken,
      body: { confirmation: 'DELETE', userId: bobId }
    });
    check(idorBodyDel.status === 403, 'Attempt to target another userId in request body rejected (403)');

    const missingConfirmDel = await apiJson(baseUrl, '/users/profile', {
      method: 'DELETE',
      token: aliceToken,
      body: { confirmation: 'delete' }
    });
    check(missingConfirmDel.status === 400, 'Exact confirmation string "DELETE" is required (400)');

    const bobStillHere = await getRow('SELECT id FROM users WHERE id = ?', [bobId]);
    const aliceStillHere = await getRow('SELECT id FROM users WHERE id = ?', [aliceId]);
    check(Boolean(bobStillHere) && Boolean(aliceStillHere), 'Neither user deleted when security/confirmation guards fail');

    console.log('\n--- 3. Executing Permanent Deletion & Verifying DB Integrity ---');
    const aliceDeleteRes = await apiJson(baseUrl, '/users/profile', {
      method: 'DELETE',
      token: aliceToken,
      body: { confirmation: 'DELETE' }
    });
    check(aliceDeleteRes.status === 200 && aliceDeleteRes.data.success === true, 'Authenticated user successfully deletes own account (200)');

    const aliceRowAfter = await getRow('SELECT id FROM users WHERE id = ?', [aliceId]);
    const aliceWritingsAfter = await getAllRows('SELECT id FROM writings WHERE user_id = ?', [aliceId]);
    const aliceStoriesAfter = await getAllRows('SELECT id FROM stories WHERE user_id = ?', [aliceId]);
    const aliceEndingsAfter = await getAllRows('SELECT id FROM endings WHERE user_id = ?', [aliceId]);
    const orphanEndingsOnAliceStory = await getAllRows('SELECT id FROM endings WHERE story_id = ?', [aliceUnfinishedId]);
    const aliceFriendshipsAfter = await getAllRows(
      'SELECT id FROM friendships WHERE requester_id = ? OR addressee_id = ?',
      [aliceId, aliceId]
    );

    check(!aliceRowAfter, 'Deleted user row is gone from users table');
    check(aliceWritingsAfter.length === 0, 'All writings belonging to deleted user removed');
    check(aliceStoriesAfter.length === 0, 'All unfinished stories belonging to deleted user removed');
    check(aliceEndingsAfter.length === 0, 'All continuations authored by deleted user removed');
    check(orphanEndingsOnAliceStory.length === 0, 'No orphaned endings remain for deleted user stories');
    check(aliceFriendshipsAfter.length === 0, 'All friendships involving deleted user removed');

    // Verify zero impact on Bob & Charlie
    const bobAfter = await getRow('SELECT id FROM users WHERE id = ?', [bobId]);
    const charlieAfter = await getRow('SELECT id FROM users WHERE id = ?', [charlieId]);
    const bobWritingsAfter = await getAllRows('SELECT id FROM writings WHERE user_id = ?', [bobId]);
    const bobStoriesAfter = await getAllRows('SELECT id FROM stories WHERE user_id = ?', [bobId]);
    const bobEndingsLeft = await getAllRows('SELECT id, user_id FROM endings WHERE story_id = ?', [bobUnfinishedId]);
    const bobCharlieFriendships = await getAllRows(
      'SELECT id FROM friendships WHERE (requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?)',
      [bobId, charlieId, charlieId, bobId]
    );
    check(
      Boolean(bobAfter) &&
      Boolean(charlieAfter) &&
      bobWritingsAfter.length === 1 &&
      bobStoriesAfter.length === 1 &&
      bobEndingsLeft.length === 1 &&
      bobEndingsLeft[0].user_id === bobId &&
      bobCharlieFriendships.length === 1,
      'Other users, their writings, stories, own endings, and friendships remain completely intact'
    );

    // Public endpoints reflect deletion cleanly without broken references
    const alicePublic = await apiJson(baseUrl, '/users/alice_del');
    const bobPublic = await apiJson(baseUrl, '/users/bob_keep');
    const discoverRes = await apiJson(baseUrl, '/discover');
    check(alicePublic.status === 404, 'Deleted user public profile returns 404');
    check(
      bobPublic.status === 200 &&
      bobPublic.data.profile.short_stories.length === 1 &&
      bobPublic.data.profile.unfinished_stories[0].endings_count === 1,
      'Remaining writer public profile & ending count stay consistent'
    );
    check(
      discoverRes.status === 200 &&
      !discoverRes.data.discover.writers.some(w => w.id === aliceId) &&
      !discoverRes.data.discover.recent_short_stories.some(s => s.user_id === aliceId) &&
      discoverRes.data.discover.writers.some(w => w.id === bobId),
      'Discover endpoint excludes deleted writer and includes surviving writers cleanly'
    );

    console.log('\n--- 4. Verifying Immediate Session / Token Invalidation ---');
    const replayMe = await apiJson(baseUrl, '/auth/me', { token: aliceToken });
    const replayUpdate = await apiJson(baseUrl, '/users/profile', {
      method: 'PUT',
      token: aliceToken,
      body: { bio: 'Trying after deletion' }
    });
    const replayCreateWriting = await apiJson(baseUrl, '/writings', {
      method: 'POST',
      token: aliceToken,
      body: { title: 'Ghost Story', content: 'Should fail', type: 'short_story' }
    });
    const replayCreateStory = await apiJson(baseUrl, '/stories', {
      method: 'POST',
      token: aliceToken,
      body: { title: 'Ghost Tale', content: 'Should fail' }
    });
    const replayFriends = await apiJson(baseUrl, '/friends', { token: aliceToken });
    const replayDelete = await apiJson(baseUrl, '/users/profile', {
      method: 'DELETE',
      token: aliceToken,
      body: { confirmation: 'DELETE' }
    });
    const aliceRelogin = await apiJson(baseUrl, '/auth/login', {
      method: 'POST',
      body: { username: 'alice_del', password: 'Password123!' }
    });

    check(replayMe.status === 401, 'Deleted user token rejected by GET /api/auth/me (401)');
    check(replayUpdate.status === 401, 'Deleted user token rejected by PUT /api/users/profile (401)');
    check(replayCreateWriting.status === 401, 'Deleted user token rejected by POST /api/writings (401)');
    check(replayCreateStory.status === 401, 'Deleted user token rejected by POST /api/stories (401)');
    check(replayFriends.status === 401, 'Deleted user token rejected by GET /api/friends (401)');
    check(replayDelete.status === 401, 'Deleted user token rejected on repeat DELETE /api/users/profile (401)');
    check(aliceRelogin.status === 401, 'Deleted user cannot log back in (401)');

    console.log('\n--- 5. Testing Google-Only Account Deletion ---');
    const googleTokenId = signGoogleJwt({
      sub: 'google-del-sub-999',
      email: 'maya_del@gmail.com',
      name: 'Maya Delete',
      given_name: 'maya',
      aud: process.env.GOOGLE_CLIENT_ID,
      iss: 'https://accounts.google.com',
      exp: Math.floor(Date.now() / 1000) + 3600
    });
    const mayaAuth = await apiJson(baseUrl, '/auth/google', {
      method: 'POST',
      body: { credential: googleTokenId }
    });
    check(mayaAuth.status === 201 && mayaAuth.data.token, 'Google-only account created cleanly');

    const mayaDel = await apiJson(baseUrl, '/users/profile', {
      method: 'DELETE',
      token: mayaAuth.data.token,
      body: { confirmation: 'DELETE' }
    });
    const mayaMeReplay = await apiJson(baseUrl, '/auth/me', { token: mayaAuth.data.token });
    const mayaRow = await getRow('SELECT id FROM users WHERE google_sub = ?', ['google-del-sub-999']);
    check(mayaDel.status === 200 && mayaMeReplay.status === 401 && !mayaRow, 'Google-only account deleted cleanly and session invalidated');

    console.log('\n--- 6. Verifying Frontend Profile UI & Confirmation Modal Behavior ---');
    const rootDir = path.resolve(__dirname, '..');
    const indexHtml = fs.readFileSync(path.join(rootDir, 'public/index.html'), 'utf8');
    check(indexHtml.includes('id="deleteAccountModal"'), 'index.html includes #deleteAccountModal');
    check(indexHtml.includes('id="deleteAccountConfirmInput"'), 'index.html includes #deleteAccountConfirmInput');
    check(indexHtml.includes('id="confirmDeleteAccountBtn" disabled'), 'Confirm delete button starts disabled in HTML');

    const profileCss = fs.readFileSync(path.join(rootDir, 'public/css/profile.css'), 'utf8');
    const modalsCss = fs.readFileSync(path.join(rootDir, 'public/css/modals.css'), 'utf8');
    check(profileCss.includes('.profile-danger-zone') && profileCss.includes("[data-theme='dark']"), 'profile.css defines light & dark styles for profile danger zone');
    check(modalsCss.includes('.delete-account-warning') && modalsCss.includes("[data-theme='dark']"), 'modals.css defines light & dark styles for confirmation dialog');

    const apiJsUrl = pathToFileURL(path.join(rootDir, 'public/js/api.js')).href;
    const authJsUrl = pathToFileURL(path.join(rootDir, 'public/js/auth.js')).href;
    const profileJsUrl = pathToFileURL(path.join(rootDir, 'public/js/profile.js')).href;

    const frontendScript = `
      import assert from 'node:assert/strict';
      import fs from 'node:fs';
      import { JSDOM } from 'jsdom';

      const html = fs.readFileSync(${JSON.stringify(path.join(rootDir, 'public/index.html'))}, 'utf8');
      const dom = new JSDOM(html, { url: 'http://localhost:5000/#writer/alice_ui' });
      globalThis.window = dom.window;
      globalThis.document = dom.window.document;
      globalThis.localStorage = dom.window.localStorage;
      globalThis.CustomEvent = dom.window.CustomEvent;
      globalThis.HTMLElement = dom.window.HTMLElement;

      let deletedCalled = 0;
      let deleteShouldFail = true;
      let currentToken = 'signed_alice_ui_jwt';
      localStorage.setItem('token', currentToken);

      globalThis.fetch = async (url, options = {}) => {
        const u = String(url);
        if (u.endsWith('/api/auth/me')) {
          return {
            ok: true, status: 200,
            text: async () => JSON.stringify({ success: true, user: { id: 10, username: 'alice_ui', email: 'alice_ui@example.com' } })
          };
        }
        if (u.endsWith('/api/auth/config')) {
          return { ok: true, status: 200, text: async () => JSON.stringify({ success: true, googleEnabled: false, googleClientId: null }) };
        }
        if (u.endsWith('/api/users/alice_ui')) {
          return {
            ok: true, status: 200,
            text: async () => JSON.stringify({
              success: true,
              profile: { id: 10, username: 'alice_ui', bio: 'Hello', instagram_username: null, created_at: '2026-01-01T00:00:00Z', short_stories: [], poems: [], couplets: [], unfinished_stories: [], submitted_endings: [] }
            })
          };
        }
        if (u.endsWith('/api/users/other_writer')) {
          return {
            ok: true, status: 200,
            text: async () => JSON.stringify({
              success: true,
              profile: { id: 20, username: 'other_writer', bio: 'Other', instagram_username: null, created_at: '2026-01-01T00:00:00Z', short_stories: [], poems: [], couplets: [], unfinished_stories: [], submitted_endings: [] }
            })
          };
        }
        if (u.endsWith('/api/friends/status/20')) {
          return { ok: true, status: 200, text: async () => JSON.stringify({ status: 'none', is_friend: false }) };
        }
        if (u.endsWith('/api/friends') || u.endsWith('/api/friends/requests')) {
          return { ok: true, status: 200, text: async () => JSON.stringify({ success: true, friends: [], received: [], sent: [] }) };
        }
        if (u.endsWith('/api/users/profile') && options.method === 'DELETE') {
          deletedCalled++;
          const body = JSON.parse(options.body || '{}');
          assert.equal(body.confirmation, 'DELETE');
          if (deleteShouldFail) {
            return { ok: false, status: 500, text: async () => JSON.stringify({ success: false, message: 'Temporary database outage' }) };
          }
          return { ok: true, status: 200, text: async () => JSON.stringify({ success: true, message: 'Your account has been permanently deleted.' }) };
        }
        return { ok: false, status: 404, text: async () => JSON.stringify({ success: false }) };
      };

      const { initAuth, getCurrentUser } = await import(${JSON.stringify(authJsUrl)});
      const { openWriterProfilePage } = await import(${JSON.stringify(profileJsUrl)});

      await initAuth();
      assert.equal(getCurrentUser().username, 'alice_ui');

      // Other writer profile must NOT display Delete Account option
      await openWriterProfilePage('other_writer');
      assert.equal(document.getElementById('openDeleteAccountBtn'), null, 'Other profile hides Delete Account');

      // Own profile displays Delete Account inside Edit Profile settings
      await openWriterProfilePage('alice_ui');
      const openBtn = document.getElementById('openDeleteAccountBtn');
      assert.ok(openBtn, 'Own profile includes #openDeleteAccountBtn');

      // Clicking Delete Account opens confirmation modal WITHOUT calling API yet
      openBtn.click();
      const modal = document.getElementById('deleteAccountModal');
      const input = document.getElementById('deleteAccountConfirmInput');
      const confirmBtn = document.getElementById('confirmDeleteAccountBtn');
      const form = document.getElementById('deleteAccountForm');
      const errorEl = document.getElementById('deleteAccountError');

      assert.ok(modal.classList.contains('open'), 'Confirmation modal opens on Delete Account click');
      assert.equal(deletedCalled, 0, 'API not called before confirmation');
      assert.equal(confirmBtn.disabled, true, 'Confirm button remains disabled initially');

      // Partial/wrong input keeps confirm disabled
      input.value = 'delete';
      input.dispatchEvent(new dom.window.Event('input'));
      assert.equal(confirmBtn.disabled, true, 'Confirm button disabled until exact DELETE');

      // Exact DELETE enables submit
      input.value = 'DELETE';
      input.dispatchEvent(new dom.window.Event('input'));
      assert.equal(confirmBtn.disabled, false, 'Confirm button enables when DELETE typed');

      // Test error feedback preserves session cleanly
      deleteShouldFail = true;
      form.dispatchEvent(new dom.window.Event('submit', { cancelable: true }));
      await new Promise(r => setTimeout(r, 30));
      assert.equal(deletedCalled, 1);
      assert.equal(errorEl.style.display, 'block');
      assert.match(errorEl.textContent, /Temporary database outage/);
      assert.equal(localStorage.getItem('token'), currentToken, 'Session preserved when delete fails');
      assert.equal(confirmBtn.disabled, false, 'Confirm button re-enabled after failure');

      // Test successful deletion clears token, session, closes modal, navigates home
      deleteShouldFail = false;
      form.dispatchEvent(new dom.window.Event('submit', { cancelable: true }));
      await new Promise(r => setTimeout(r, 30));
      assert.equal(deletedCalled, 2);
      assert.equal(modal.classList.contains('open'), false, 'Modal closes after deletion');
      assert.equal(localStorage.getItem('token'), null, 'JWT cleared from localStorage');
      assert.equal(getCurrentUser(), null, 'Auth currentUser cleared');
      assert.equal(window.location.hash, '#home', 'Navigated to #home after account deletion');
      console.log('FRONT_END_OK');
    `;

    const feOutput = execFileSync(process.execPath, ['--input-type=module', '-e', frontendScript], {
      cwd: rootDir,
      encoding: 'utf8'
    });
    check(feOutput.includes('FRONT_END_OK'), 'Frontend profile, confirmation dialog, error handling, and session cleanup flow verified');

    console.log(`\nAll ${passed} account deletion checks passed!`);
  } finally {
    if (server) {
      await new Promise(resolve => server.close(resolve));
    }
    await closeDatabase().catch(() => {});
  }
}

run().catch((err) => {
  console.error('Account deletion test failed:', err);
  process.exit(1);
});
