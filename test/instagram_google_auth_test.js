const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { pathToFileURL } = require('url');
const jwt = require('jsonwebtoken');
const sqlite3 = require('sqlite3').verbose();

const TEST_DB = path.resolve(__dirname, 'ig_google_auth_test.sqlite');
const LEGACY_USER_DB = path.resolve(__dirname, 'ig_google_legacy_users.sqlite');

for (const file of [TEST_DB, LEGACY_USER_DB]) {
  if (fs.existsSync(file)) fs.unlinkSync(file);
}

process.env.DB_CLIENT = 'sqlite';
process.env.DB_PATH = TEST_DB;
process.env.JWT_SECRET = 'ig_google_test_jwt_secret_2026';
process.env.NODE_ENV = 'test';
process.env.GOOGLE_CLIENT_ID = 'test-client-id-12345.apps.googleusercontent.com';

const app = require('../src/app');
const { initializeDatabase, closeDatabase } = require('../src/config/database');
const { verifyGoogleIdToken, resetGoogleJwksCache } = require('../src/services/googleAuthService');
const {
  validateInstagramUsername,
  buildInstagramProfileUrl,
  validateUsername
} = require('../src/utils/validation');

let passed = 0;
function check(condition, label) {
  assert.ok(condition, label);
  console.log(`  ✓ PASS: ${label}`);
  passed += 1;
}

function makeTestRsaPair(kid = 'test-kid-1') {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048
  });
  const jwk = publicKey.export({ format: 'jwk' });
  jwk.kid = kid;
  jwk.alg = 'RS256';
  jwk.use = 'sig';
  return { publicKey, privateKey, jwk };
}

function createMockJwksFetch(jwksKeys) {
  return async () => ({
    ok: true,
    status: 200,
    headers: { get: () => 'public, max-age=300' },
    json: async () => ({ keys: jwksKeys })
  });
}

async function testValidationHelpers() {
  console.log('\n--- 1. Testing Instagram & Username Validation Helpers ---');
  check(validateInstagramUsername(null).value === null && !validateInstagramUsername(null).error, 'Allows null Instagram username');
  check(validateInstagramUsername('   ').value === null && !validateInstagramUsername('   ').error, 'Empty string clears Instagram username to null');
  check(validateInstagramUsername('@jane.writes_01').value === 'jane.writes_01', 'Strips optional leading @ from valid Instagram username');
  check(buildInstagramProfileUrl('@jane.writes_01') === 'https://www.instagram.com/jane.writes_01/', 'Constructs safe canonical Instagram URL');

  for (const bad of [
    'https://instagram.com/jane',
    'http://evil.example/jane',
    'javascript:alert(1)',
    'jane/profile',
    'jane writes',
    '.leadingdot',
    'trailing.',
    'two..dots',
    'a'.repeat(31)
  ]) {
    check(Boolean(validateInstagramUsername(bad).error), `Rejects unsafe/invalid Instagram input: "${bad}"`);
    check(buildInstagramProfileUrl(bad) === null, `buildInstagramProfileUrl returns null for invalid input: "${bad}"`);
  }

  check(validateUsername('Alice_Poet').value === 'Alice_Poet', 'Validates clean username');
  check(Boolean(validateUsername('ab').error), 'Rejects username shorter than 3 chars');
  check(Boolean(validateUsername('bad@user').error), 'Rejects @ inside username');
  check(Boolean(validateUsername('<script>').error), 'Rejects HTML characters inside username');
}

async function testLegacyUsersUpgrade() {
  console.log('\n--- 2. Testing Additive SQLite Users Table Upgrade ---');
  await new Promise((resolve, reject) => {
    const db = new sqlite3.Database(LEGACY_USER_DB, (err) => {
      if (err) return reject(err);
      db.serialize(() => {
        db.run(`CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT UNIQUE NOT NULL, email TEXT UNIQUE NOT NULL, password TEXT NOT NULL, bio TEXT DEFAULT '', created_at DATETIME DEFAULT CURRENT_TIMESTAMP)`);
        db.run(`INSERT INTO users (id, username, email, password, bio) VALUES (1, 'oldwriter', 'old@example.com', '$2b$10$hash', 'Legacy bio')`, (insertErr) => {
          db.close((closeErr) => (insertErr || closeErr ? reject(insertErr || closeErr) : resolve()));
        });
      });
    });
  });

  execFileSync(
    process.execPath,
    [
      '-e',
      `const { initializeDatabase, getRow, runQuery, closeDatabase } = require('./src/config/database');
       (async () => {
         await initializeDatabase();
         const row = await getRow('SELECT id, username, bio, instagram_username, auth_provider FROM users WHERE id = 1');
         if (!row || row.username !== 'oldwriter' || row.bio !== 'Legacy bio') throw new Error('Legacy user data altered');
         if (row.instagram_username !== null || row.auth_provider !== 'local') throw new Error('Default additive columns unexpected');
         await runQuery("UPDATE users SET instagram_username = 'old.ig' WHERE id = 1");
         const updated = await getRow('SELECT instagram_username FROM users WHERE id = 1');
         if (updated.instagram_username !== 'old.ig') throw new Error('Failed updating instagram_username on migrated DB');
         await closeDatabase();
       })().catch(e => { console.error(e); process.exit(1); });`
    ],
    {
      cwd: path.resolve(__dirname, '..'),
      env: { ...process.env, NODE_ENV: 'test', DB_CLIENT: 'sqlite', DB_PATH: LEGACY_USER_DB }
    }
  );
  check(true, 'Existing SQLite users table upgrades additively preserving existing user & bio');
}

async function testGoogleVerifierCryptographicChecks(keyA, keyB) {
  console.log('\n--- 3. Testing Cryptographic Google ID Token Verifier ---');
  resetGoogleJwksCache();
  const mockFetch = createMockJwksFetch([keyA.jwk]);
  const clientId = process.env.GOOGLE_CLIENT_ID;

  const validToken = jwt.sign(
    {
      sub: 'google-sub-verify-1',
      email: 'verified@example.com',
      email_verified: true,
      name: 'Maya Poet',
      given_name: 'Maya'
    },
    keyA.privateKey,
    {
      algorithm: 'RS256',
      keyid: 'test-kid-1',
      audience: clientId,
      issuer: 'https://accounts.google.com',
      expiresIn: '10m'
    }
  );

  const claims = await verifyGoogleIdToken(validToken, { clientId, fetchImpl: mockFetch });
  check(claims.sub === 'google-sub-1'.replace('1', 'google') || claims.sub === 'google-sub-verify-1', 'Valid RS256 Google token verified');
  check(claims.email === 'verified@example.com' && claims.emailVerified === true, 'Verified email & sub extracted cleanly');

  // Expired token
  const expiredToken = jwt.sign(
    { sub: 's1', email: 'e@example.com', email_verified: true },
    keyA.privateKey,
    { algorithm: 'RS256', keyid: 'test-kid-1', audience: clientId, issuer: 'https://accounts.google.com', expiresIn: -120 }
  );
  await assert.rejects(
    () => verifyGoogleIdToken(expiredToken, { clientId, fetchImpl: mockFetch, clockTolerance: 0 }),
    (err) => err.code === 'GOOGLE_TOKEN_EXPIRED'
  );
  check(true, 'Rejects expired Google ID token');

  // Wrong audience
  const wrongAudToken = jwt.sign(
    { sub: 's1', email: 'e@example.com', email_verified: true },
    keyA.privateKey,
    { algorithm: 'RS256', keyid: 'test-kid-1', audience: 'wrong-client-id', issuer: 'https://accounts.google.com', expiresIn: '5m' }
  );
  await assert.rejects(
    () => verifyGoogleIdToken(wrongAudToken, { clientId, fetchImpl: mockFetch }),
    (err) => err.code === 'GOOGLE_TOKEN_INVALID'
  );
  check(true, 'Rejects incorrect audience (aud)');

  // Wrong issuer
  const wrongIssToken = jwt.sign(
    { sub: 's1', email: 'e@example.com', email_verified: true },
    keyA.privateKey,
    { algorithm: 'RS256', keyid: 'test-kid-1', audience: clientId, issuer: 'https://evil-issuer.example.com', expiresIn: '5m' }
  );
  await assert.rejects(
    () => verifyGoogleIdToken(wrongIssToken, { clientId, fetchImpl: mockFetch }),
    (err) => err.code === 'GOOGLE_TOKEN_INVALID'
  );
  check(true, 'Rejects incorrect issuer (iss)');

  // Tampered signature (signed by untrusted keyB claiming keyA's kid)
  const forgedToken = jwt.sign(
    { sub: 's1', email: 'e@example.com', email_verified: true },
    keyB.privateKey,
    { algorithm: 'RS256', keyid: 'test-kid-1', audience: clientId, issuer: 'https://accounts.google.com', expiresIn: '5m' }
  );
  await assert.rejects(
    () => verifyGoogleIdToken(forgedToken, { clientId, fetchImpl: mockFetch }),
    (err) => err.code === 'GOOGLE_TOKEN_INVALID'
  );
  check(true, 'Rejects forged/tampered RSA signature');

  // Unverified email claim
  const unverifiedEmailToken = jwt.sign(
    { sub: 's1', email: 'unverified@example.com', email_verified: false },
    keyA.privateKey,
    { algorithm: 'RS256', keyid: 'test-kid-1', audience: clientId, issuer: 'https://accounts.google.com', expiresIn: '5m' }
  );
  await assert.rejects(
    () => verifyGoogleIdToken(unverifiedEmailToken, { clientId, fetchImpl: mockFetch }),
    (err) => err.code === 'GOOGLE_EMAIL_UNVERIFIED'
  );
  check(true, 'Rejects unverified Google email claim');

  // Algorithm confusion / HS256 attack
  const hsToken = jwt.sign(
    { sub: 's1', email: 'hs@example.com', email_verified: true },
    'some-secret',
    { algorithm: 'HS256', header: { alg: 'HS256', kid: 'test-kid-1' }, audience: clientId, issuer: 'https://accounts.google.com' }
  );
  await assert.rejects(
    () => verifyGoogleIdToken(hsToken, { clientId, fetchImpl: mockFetch }),
    (err) => err.code === 'GOOGLE_TOKEN_INVALID'
  );
  check(true, 'Rejects HS256 algorithm confusion token');
}

async function runTests() {
  const keyA = makeTestRsaPair('test-kid-1');
  const keyB = makeTestRsaPair('test-kid-2');

  await testValidationHelpers();
  await testLegacyUsersUpgrade();
  await testGoogleVerifierCryptographicChecks(keyA, keyB);

  console.log('\n--- 4. Testing Live Server Endpoints (Instagram + Google Auth) ---');
  await initializeDatabase();

  // Wire Google verifier to use our test JWKS (cryptographically verifies RS256 test tokens)
  const mockJwksFetch = createMockJwksFetch([keyA.jwk]);
  app.set('googleTokenVerifier', (credential) => verifyGoogleIdToken(credential, {
    clientId: process.env.GOOGLE_CLIENT_ID,
    fetchImpl: mockJwksFetch,
    clockTolerance: 0
  }));

  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const BASE = `http://127.0.0.1:${server.address().port}`;

  const signGoogleJwt = (payload, overrides = {}) => jwt.sign(
    payload,
    keyA.privateKey,
    {
      algorithm: 'RS256',
      keyid: 'test-kid-1',
      audience: process.env.GOOGLE_CLIENT_ID,
      issuer: 'https://accounts.google.com',
      expiresIn: '10m',
      ...overrides
    }
  );

  try {
    // A. Auth Config
    const cfg = await fetch(`${BASE}/api/auth/config`).then(r => r.json());
    check(cfg.success && cfg.googleEnabled === true && cfg.googleClientId === process.env.GOOGLE_CLIENT_ID, 'GET /api/auth/config exposes public googleClientId safely');

    // B. Local registration + Instagram CRUD + Ownership
    const regCharlie = await fetch(`${BASE}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'charlie', email: 'charlie@example.com', password: 'password123' })
    }).then(r => r.json());
    check(regCharlie.success && regCharlie.token, 'Local user Charlie registered');

    const charlieProfile0 = await fetch(`${BASE}/api/users/charlie`).then(r => r.json());
    check(charlieProfile0.profile.instagram_username === null, 'New profile without Instagram omits/nulls instagram_username');

    // Unauthenticated profile edit rejected
    const unauthUpdate = await fetch(`${BASE}/api/users/profile`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ instagram_username: 'hacker' })
    });
    check(unauthUpdate.status === 401, 'Unauthenticated profile update rejected (401)');

    // Add Instagram handle with leading @
    const addIg = await fetch(`${BASE}/api/users/profile`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${regCharlie.token}` },
      body: JSON.stringify({ bio: 'Quiet ink.', instagram_username: '@charlie.writes' })
    }).then(r => r.json());
    check(addIg.success && addIg.user.instagram_username === 'charlie.writes' && addIg.user.bio === 'Quiet ink.', 'Adds normalized Instagram username and bio');

    // Reject unsafe URL in Instagram update without corrupting existing value
    const badIgRes = await fetch(`${BASE}/api/users/profile`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${regCharlie.token}` },
      body: JSON.stringify({ instagram_username: 'https://instagram.com/charlie.writes' })
    });
    check(badIgRes.status === 400, 'Rejects arbitrary URL in instagram_username (400)');

    // Update & then remove Instagram username
    const updateIg = await fetch(`${BASE}/api/users/profile`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${regCharlie.token}` },
      body: JSON.stringify({ instagram_username: 'charlie_v2' })
    }).then(r => r.json());
    check(updateIg.success && updateIg.user.instagram_username === 'charlie_v2', 'Updates Instagram username without clearing bio');

    const pubCharlie = await fetch(`${BASE}/api/users/charlie`).then(r => r.json());
    check(pubCharlie.profile.instagram_username === 'charlie_v2' && pubCharlie.profile.bio === 'Quiet ink.', 'Public profile persists Instagram handle & bio');

    const removeIg = await fetch(`${BASE}/api/users/profile`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${regCharlie.token}` },
      body: JSON.stringify({ instagram_username: '' })
    }).then(r => r.json());
    check(removeIg.success && removeIg.user.instagram_username === null, 'Blank input removes optional Instagram username cleanly');

    // C. Google Sign-Up (new user Maya)
    const mayaToken = signGoogleJwt({
      sub: 'sub_maya_001',
      email: 'maya.google@example.com',
      email_verified: true,
      name: 'Maya Reader',
      given_name: 'Maya'
    });
    const mayaRes = await fetch(`${BASE}/api/auth/google`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ credential: mayaToken })
    });
    const mayaData = await mayaRes.json();
    check(mayaRes.status === 201 && mayaData.isNewUser === true && mayaData.token && mayaData.user.username === 'maya', 'New Google user created cleanly (201) with site JWT');
    check(mayaData.user.password === undefined && mayaData.user.google_sub === undefined && mayaData.user.google_linked === true, 'Sensitive auth fields excluded from sanitized Google user response');

    // D. Username conflict for second Google user sharing same given name
    const maya2Token = signGoogleJwt({
      sub: 'sub_maya_002',
      email: 'maya.second@example.com',
      email_verified: true,
      name: 'Maya Two',
      given_name: 'Maya'
    });
    const maya2Res = await fetch(`${BASE}/api/auth/google`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ credential: maya2Token })
    });
    const maya2Data = await maya2Res.json();
    check(maya2Res.status === 201 && maya2Data.user.username !== 'maya' && maya2Data.user.username.startsWith('maya'), 'Resolves username conflict safely for second Google user');

    // E. Google-only user cannot log in via local password login
    const googlePwLogin = await fetch(`${BASE}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'maya.google@example.com', password: 'password123' })
    });
    check(googlePwLogin.status === 401, 'Password login cleanly rejected for Google-only account (401)');

    // F. Google user works with middleware, writing creation, ownership, & updating username + Instagram
    const mayaStory = await fetch(`${BASE}/api/stories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${mayaData.token}` },
      body: JSON.stringify({ title: 'Google Dawn', content: 'At first light the harbor stirred...' })
    }).then(r => r.json());
    check(mayaStory.success && mayaStory.story?.id, 'Google user creates unfinished story via authenticated route');

    const mayaProfileUpdate = await fetch(`${BASE}/api/users/profile`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${mayaData.token}` },
      body: JSON.stringify({ username: 'maya_renamed', instagram_username: 'maya.atelier', bio: 'Stories in mist.' })
    }).then(r => r.json());
    check(mayaProfileUpdate.success && mayaProfileUpdate.user.username === 'maya_renamed' && mayaProfileUpdate.token, 'Google user can update username & Instagram and receives refreshed JWT');

    // Re-login with same Google `sub` preserves updated username & works
    const mayaRelogin = await fetch(`${BASE}/api/auth/google`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ credential: mayaToken })
    });
    const mayaReloginData = await mayaRelogin.json();
    check(
      mayaRelogin.status === 200 &&
      mayaReloginData.isNewUser === false &&
      mayaReloginData.user.username === 'maya_renamed' &&
      mayaReloginData.user.instagram_username === 'maya.atelier',
      'Existing Google login matches stable sub and preserves updated username, bio, and Instagram'
    );

    // Ownership protection: Maya2 cannot delete Maya's story
    const maya2DeleteMaya = await fetch(`${BASE}/api/stories/${mayaStory.story.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${maya2Data.token}` }
    });
    check(maya2DeleteMaya.status === 403, 'Ownership enforced across Google-authenticated accounts (403)');

    // G. Duplicate email with existing local password account -> refuses silent linking, enforces password verification
    const charlieStory = await fetch(`${BASE}/api/stories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${regCharlie.token}` },
      body: JSON.stringify({ title: 'Charlie Original', content: 'Unchanged prose opening.' })
    }).then(r => r.json());
    check(charlieStory.success, 'Charlie created pre-existing work before Google link');

    const charlieGoogleCred = signGoogleJwt({
      sub: 'sub_charlie_google',
      email: 'charlie@example.com',
      email_verified: true,
      name: 'Charlie Override Attempt'
    });

    const dupEmailRes = await fetch(`${BASE}/api/auth/google`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ credential: charlieGoogleCred })
    });
    const dupEmailData = await dupEmailRes.json();
    check(
      dupEmailRes.status === 409 &&
      dupEmailData.requiresLinking === true &&
      Boolean(dupEmailData.linkToken),
      'Duplicate email with existing password account refuses silent linking and returns 409 ACCOUNT_LINK_REQUIRED'
    );

    // Wrong password rejected during linking
    const badLinkRes = await fetch(`${BASE}/api/auth/google/link`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ linkToken: dupEmailData.linkToken, password: 'wrongpassword' })
    });
    check(badLinkRes.status === 401, 'Account linking rejects incorrect password (401)');

    // Correct password links Google while preserving username, password hash, bio, and stories
    const goodLinkRes = await fetch(`${BASE}/api/auth/google/link`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ linkToken: dupEmailData.linkToken, password: 'password123' })
    });
    const goodLinkData = await goodLinkRes.json();
    check(
      goodLinkRes.status === 200 &&
      goodLinkData.success &&
      goodLinkData.user.username === 'charlie' &&
      goodLinkData.user.bio === 'Quiet ink.' &&
      goodLinkData.user.google_linked === true &&
      Boolean(goodLinkData.token),
      'Valid password links Google identity while preserving username, bio, and issuing JWT'
    );

    // Password login still works after linking
    const charliePwStillWorks = await fetch(`${BASE}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'charlie@example.com', password: 'password123' })
    });
    check(charliePwStillWorks.status === 200, 'Original password login still works after Google linking');

    // Subsequent Google login succeeds directly for linked Charlie
    const charlieGoogleLogin = await fetch(`${BASE}/api/auth/google`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ credential: charlieGoogleCred })
    });
    check(charlieGoogleLogin.status === 200, 'Linked Google login succeeds directly afterwards');

    // Different Google sub for Charlie's email rejected
    const otherSubSameEmail = signGoogleJwt({
      sub: 'sub_other_attacker',
      email: 'charlie@example.com',
      email_verified: true
    });
    const mismatchRes = await fetch(`${BASE}/api/auth/google`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ credential: otherSubSameEmail })
    });
    check(mismatchRes.status === 409, 'Rejects mismatched Google sub on already-linked email (409)');

    // H. Frontend component rendering checks
    console.log('\n--- 5. Testing Frontend Instagram & Auth UI Helpers ---');
    global.window = global.window || {};
    global.document = global.document || { getElementById: () => null };
    const comp = await import(pathToFileURL(path.resolve(__dirname, '../public/js/components.js')).href);
    const linkHtml = comp.renderInstagramProfileLink('charlie.writes');
    check(
      linkHtml.includes('href="https://www.instagram.com/charlie.writes/"') &&
      linkHtml.includes('target="_blank"') &&
      linkHtml.includes('rel="noopener noreferrer nofollow"'),
      'renderInstagramProfileLink outputs safe external tab link with rel protections'
    );
    check(comp.renderInstagramProfileLink(null) === '', 'renderInstagramProfileLink returns empty string when omitted');
    check(comp.renderInstagramProfileLink('https://evil.com') === '', 'renderInstagramProfileLink suppresses invalid URLs');

    const authModalHtml = fs.readFileSync(path.resolve(__dirname, '../public/index.html'), 'utf8');
    check(
      authModalHtml.includes('id="googleAuthFallbackBtn"') &&
      authModalHtml.includes('id="authLinkForm"') &&
      authModalHtml.includes('or continue with'),
      'index.html authModal contains Google Sign-In controls, divider, and linking form'
    );

    const modalsCss = fs.readFileSync(path.resolve(__dirname, '../public/css/modals.css'), 'utf8');
    check(
      modalsCss.includes('.google-gsi-host') &&
      modalsCss.includes('color-scheme: light') &&
      modalsCss.includes('background: transparent') &&
      modalsCss.includes('max-width: none'),
      'modals.css prevents white iframe canvas around GIS button and avoids clipping GIS iframe margin'
    );

    const authHtmlPath = path.resolve(__dirname, '../public/index.html');
    const authJsUrl = pathToFileURL(path.resolve(__dirname, '../public/js/auth.js')).href;
    const themeJsUrl = pathToFileURL(path.resolve(__dirname, '../public/js/theme.js')).href;
    const gsiThemeScript = `
      import assert from 'node:assert/strict';
      import fs from 'node:fs';
      import { JSDOM } from 'jsdom';

      const html = fs.readFileSync(${JSON.stringify(authHtmlPath)}, 'utf8');
      const dom = new JSDOM(html, { url: 'http://localhost:5000/' });
      globalThis.window = dom.window;
      globalThis.document = dom.window.document;
      globalThis.localStorage = dom.window.localStorage;
      globalThis.CustomEvent = dom.window.CustomEvent;
      globalThis.HTMLElement = dom.window.HTMLElement;

      const renderCalls = [];
      let initializeCount = 0;

      globalThis.fetch = async (url) => {
        if (String(url).endsWith('/api/auth/config')) {
          return {
            ok: true,
            status: 200,
            text: async () => JSON.stringify({ success: true, googleEnabled: true, googleClientId: 'test-client-id.apps.googleusercontent.com' })
          };
        }
        return { ok: false, status: 404, text: async () => '{}' };
      };

      dom.window.google = {
        accounts: {
          id: {
            initialize() { initializeCount++; },
            renderButton(host, opts) {
              renderCalls.push(opts);
              host.innerHTML = '';
              const iframe = dom.window.document.createElement('iframe');
              iframe.setAttribute('data-theme-opt', opts.theme);
              host.appendChild(iframe);
            },
            prompt() {}
          }
        }
      };

      const { applyTheme } = await import(${JSON.stringify(themeJsUrl)});
      const { initAuth, openAuthModal } = await import(${JSON.stringify(authJsUrl)});

      applyTheme('light');
      await initAuth();
      openAuthModal('login');
      await new Promise(r => setTimeout(r, 20));

      const host = dom.window.document.getElementById('googleGsiButtonHost');
      const fallback = dom.window.document.getElementById('googleAuthFallbackBtn');
      assert.equal(renderCalls.length, 1);
      assert.equal(renderCalls[0].theme, 'outline');
      assert.equal(renderCalls[0].shape, 'pill');
      assert.equal(host.querySelectorAll('iframe').length, 1);
      assert.equal(fallback.style.display, 'none');

      // Switch to dark theme live without reload -> re-renders single filled_black button
      applyTheme('dark');
      await new Promise(r => setTimeout(r, 20));
      assert.equal(renderCalls.length, 2);
      assert.equal(renderCalls[1].theme, 'filled_black');
      assert.equal(renderCalls[1].shape, 'pill');
      assert.equal(host.querySelectorAll('iframe').length, 1, 'No duplicate GIS buttons on theme change');
      assert.equal(initializeCount, 1, 'GIS initialize called only once across theme changes');

      // Switch to register mode in dark theme -> retains filled_black with signup_with
      openAuthModal('register');
      await new Promise(r => setTimeout(r, 20));
      assert.equal(renderCalls.length, 3);
      assert.equal(renderCalls[2].theme, 'filled_black');
      assert.equal(renderCalls[2].text, 'signup_with');
      assert.equal(host.querySelectorAll('iframe').length, 1);

      // Switch back to light theme -> re-renders single outline button
      applyTheme('light');
      await new Promise(r => setTimeout(r, 20));
      assert.equal(renderCalls.length, 4);
      assert.equal(renderCalls[3].theme, 'outline');
      assert.equal(renderCalls[3].text, 'signup_with');
      assert.equal(host.querySelectorAll('iframe').length, 1);
      assert.equal(initializeCount, 1);
      console.log('GSI_THEME_OK');
    `;
    const gsiThemeOutput = execFileSync(process.execPath, ['--input-type=module', '-e', gsiThemeScript], {
      cwd: path.resolve(__dirname, '..'),
      encoding: 'utf8'
    });
    check(gsiThemeOutput.includes('GSI_THEME_OK'), 'GIS button uses outline/filled_black, pill shape, no duplicates, and live theme switching');

    console.log(`\nAll ${passed} Instagram & Google Auth tests passed!`);
  } finally {
    server.close();
    await closeDatabase();
    resetGoogleJwksCache();
    for (const file of [TEST_DB, LEGACY_USER_DB]) {
      if (fs.existsSync(file)) fs.unlinkSync(file);
    }
  }
}

runTests().catch((err) => {
  console.error('Instagram/Google Auth test failed:', err);
  process.exit(1);
});
