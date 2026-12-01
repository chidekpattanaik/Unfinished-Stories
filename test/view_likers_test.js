/**
 * View-Likers Test Suite
 * Tests retrieving likers across all 5 content types, public-field filtering,
 * pagination, validation, deletion cleanup, and frontend modal/click isolation.
 */

const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('node:url');
const { JSDOM } = require('jsdom');

const TEST_DB = path.resolve(__dirname, 'test_view_likers.sqlite');
if (fs.existsSync(TEST_DB)) fs.unlinkSync(TEST_DB);
process.env.DB_PATH = TEST_DB;
process.env.DB_CLIENT = 'sqlite';
process.env.PORT = '5115';
process.env.JWT_SECRET = 'view_likers_test_secret_2026';
process.env.NODE_ENV = 'test';

const app = require('../src/app');
const { initializeDatabase, closeDatabase } = require('../src/config/database');

const BASE = 'http://localhost:5115';
let passed = 0, failed = 0, total = 0;

function assert(condition, name) {
  total++;
  if (condition) {
    console.log(`  ✓ PASS: ${name}`);
    passed++;
  } else {
    console.error(`  ✗ FAIL: ${name}`);
    failed++;
  }
}

async function req(url, opts = {}) {
  const r = await fetch(url, opts);
  let data = null;
  try { data = await r.json(); } catch {}
  return { status: r.status, data };
}

function auth(token) {
  return { Authorization: `Bearer ${token}` };
}

async function registerUser(username, email) {
  const r = await req(`${BASE}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, email, password: 'Password123!' })
  });
  return { token: r.data?.token, user: r.data?.user };
}

async function runTests() {
  console.log('\n╔═════════════════════════════════════════════════════════════╗');
  console.log('║   View-Likers Test Suite (All 5 Content Types + UI)         ║');
  console.log('╚═════════════════════════════════════════════════════════════╝');

  await initializeDatabase();
  const server = app.listen(5115);

  try {
    const alice = await registerUser('alice_vl', 'alice_vl@test.com');
    const bob = await registerUser('bob_vl', 'bob_vl@test.com');
    const carol = await registerUser('carol_vl', 'carol_vl@test.com');
    await req(`${BASE}/api/users/profile`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...auth(bob.token) },
      body: JSON.stringify({ bio: 'Loves midnight verses' })
    });

    const prose = (await req(`${BASE}/api/writings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...auth(alice.token) },
      body: JSON.stringify({ title: 'Prose VL', content: 'A prose story.', type: 'short_story' })
    })).data.writing;

    const poem = (await req(`${BASE}/api/writings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...auth(alice.token) },
      body: JSON.stringify({ title: 'Poem VL', content: 'Silver lines.', type: 'poetry' })
    })).data.writing;

    const couplet = (await req(`${BASE}/api/writings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...auth(alice.token) },
      body: JSON.stringify({ title: 'Couplet VL', line1: 'One spark,', line2: 'In the dark.', type: 'couplet' })
    })).data.writing;

    const story = (await req(`${BASE}/api/stories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...auth(alice.token) },
      body: JSON.stringify({ title: 'Story VL', content: 'At six the bell rang.' })
    })).data.story;

    const ending1 = (await req(`${BASE}/api/stories/${story.id}/endings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...auth(bob.token) },
      body: JSON.stringify({ content: 'Ending one text.' })
    })).data.ending;

    const ending2 = (await req(`${BASE}/api/stories/${story.id}/endings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...auth(carol.token) },
      body: JSON.stringify({ content: 'Ending two text.' })
    })).data.ending;

    // 7. Empty likes list (guest access allowed)
    const emptyRes = await req(`${BASE}/api/writings/${prose.id}/likes`);
    assert(emptyRes.status === 200 && emptyRes.data.total === 0 && emptyRes.data.likers.length === 0,
      'Empty likes list returns 200 with empty array for guests');

    // Like each content type with specific users
    await req(`${BASE}/api/writings/${prose.id}/like`, { method: 'POST', headers: auth(bob.token) });
    await req(`${BASE}/api/writings/${prose.id}/like`, { method: 'POST', headers: auth(carol.token) });
    await req(`${BASE}/api/writings/${poem.id}/like`, { method: 'POST', headers: auth(bob.token) });
    await req(`${BASE}/api/writings/${couplet.id}/like`, { method: 'POST', headers: auth(carol.token) });
    await req(`${BASE}/api/stories/${story.id}/like`, { method: 'POST', headers: auth(bob.token) });
    await req(`${BASE}/api/endings/${ending1.id}/like`, { method: 'POST', headers: auth(alice.token) });

    // 1-6. Retrieve likers for all 5 content types & verify strict association
    const proseLikers = await req(`${BASE}/api/writings/${prose.id}/likes`);
    const poemLikers = await req(`${BASE}/api/writings/${poem.id}/likes`);
    const coupletLikers = await req(`${BASE}/api/writings/${couplet.id}/likes`);
    const storyLikers = await req(`${BASE}/api/stories/${story.id}/likes`);
    const ending1Likers = await req(`${BASE}/api/endings/${ending1.id}/likes`);
    const ending2Likers = await req(`${BASE}/api/endings/${ending2.id}/likes`);

    assert(proseLikers.status === 200 && proseLikers.data.total === 2 &&
      proseLikers.data.likers.some(l => l.username === 'bob_vl') && proseLikers.data.likers.some(l => l.username === 'carol_vl'),
      '1. Prose likers returns bob_vl and carol_vl');
    assert(poemLikers.status === 200 && poemLikers.data.total === 1 && poemLikers.data.likers[0].username === 'bob_vl',
      '2. Poetry likers returns only bob_vl');
    assert(coupletLikers.status === 200 && coupletLikers.data.total === 1 && coupletLikers.data.likers[0].username === 'carol_vl',
      '3. Couplet likers returns only carol_vl');
    assert(storyLikers.status === 200 && storyLikers.data.total === 1 && storyLikers.data.likers[0].username === 'bob_vl',
      '4. Unfinished story likers returns only bob_vl');
    assert(ending1Likers.status === 200 && ending1Likers.data.total === 1 && ending1Likers.data.likers[0].username === 'alice_vl',
      '5. Continuation 1 likers returns only alice_vl');
    assert(ending2Likers.status === 200 && ending2Likers.data.total === 0,
      '6. Continuation 2 remains independent with 0 likers');

    // 10. Public profile fields ONLY (no email, password, id, google_sub)
    const sampleLiker = proseLikers.data.likers.find(l => l.username === 'bob_vl');
    assert(sampleLiker && sampleLiker.bio === 'Loves midnight verses' && Boolean(sampleLiker.liked_at),
      '10. Public liker includes username, bio, and liked_at');
    assert(!('email' in sampleLiker) && !('password' in sampleLiker) && !('id' in sampleLiker) && !('google_sub' in sampleLiker),
      '10. No email, password, or internal ID exposed in likers list');

    // 12. Pagination
    const page1 = await req(`${BASE}/api/likes/writing/${prose.id}?limit=1&offset=0`);
    const page2 = await req(`${BASE}/api/likes/writing/${prose.id}?limit=1&offset=1`);
    assert(page1.status === 200 && page1.data.likers.length === 1 && page1.data.total === 2 && page1.data.has_more === true,
      '12. Pagination page 1 returns 1 item with has_more=true');
    assert(page2.status === 200 && page2.data.likers.length === 1 && page2.data.has_more === false &&
      page2.data.likers[0].username !== page1.data.likers[0].username,
      '12. Pagination page 2 returns remaining distinct liker with has_more=false');

    // 8 & 9. Validation: invalid IDs, nonexistent IDs, unsupported content types
    assert((await req(`${BASE}/api/writings/abc/likes`)).status === 400, '8. Invalid ID returns 400');
    assert((await req(`${BASE}/api/stories/0/likes`)).status === 400, '8. Zero ID returns 400');
    assert((await req(`${BASE}/api/writings/999999/likes`)).status === 404, '8. Nonexistent writing returns 404');
    assert((await req(`${BASE}/api/likes/comment/1`)).status === 400, '9. Unsupported content type returns 400');
    assert((await req(`${BASE}/api/likes/writing/${prose.id}?limit=-1`)).status === 400, '12. Invalid pagination returns 400');

    // 11. Deleted user cleanup & deleted content handling
    await req(`${BASE}/api/users/profile`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json', ...auth(carol.token) },
      body: JSON.stringify({ confirmation: 'DELETE' })
    });
    const afterCarolDelete = await req(`${BASE}/api/writings/${prose.id}/likes`);
    assert(afterCarolDelete.status === 200 && afterCarolDelete.data.total === 1 && afterCarolDelete.data.likers[0].username === 'bob_vl',
      '11. Deleted user is removed cleanly from likers list');

    await req(`${BASE}/api/writings/${poem.id}`, { method: 'DELETE', headers: auth(alice.token) });
    assert((await req(`${BASE}/api/writings/${poem.id}/likes`)).status === 404,
      '11. Deleted content returns 404 on likes list');

    // 13-16. Frontend Modal, Error State, and Click Isolation in JSDOM
    const html = fs.readFileSync(path.resolve(__dirname, '../public/index.html'), 'utf8');
    const dom = new JSDOM(html, { url: `http://localhost:5115/#story/${story.id}` });
    global.window = dom.window;
    global.document = dom.window.document;
    global.localStorage = dom.window.localStorage;
    global.CustomEvent = dom.window.CustomEvent;
    Object.defineProperty(global, 'navigator', { value: dom.window.navigator, configurable: true });
    dom.window.scrollTo = () => {};

    localStorage.setItem('token', alice.token);
    let likePostCalls = 0;
    let forceLikersError = false;

    global.fetch = async (url, opts = {}) => {
      const u = String(url);
      if (u.endsWith('/api/auth/me')) return { ok: true, status: 200, text: async () => JSON.stringify({ success: true, user: alice.user }) };
      if (u.endsWith('/api/auth/config')) return { ok: true, status: 200, text: async () => JSON.stringify({ success: true, googleEnabled: false }) };
      if (u.endsWith('/api/friends/requests')) return { ok: true, status: 200, text: async () => JSON.stringify({ success: true, received: [], sent: [] }) };
      if (u.endsWith('/api/notifications')) return { ok: true, status: 200, text: async () => JSON.stringify({ success: true, unread_count: 0, notifications: [] }) };
      if (u.includes('/like') && (opts.method === 'POST' || opts.method === 'DELETE')) {
        likePostCalls++;
        return { ok: true, status: 200, text: async () => JSON.stringify({ success: true, likes_count: 2, liked_by_me: opts.method === 'POST' }) };
      }
      if (u.includes(`/api/likes/story/${story.id}`)) {
        if (forceLikersError) return { ok: false, status: 500, text: async () => JSON.stringify({ success: false, message: 'Server error' }) };
        return { ok: true, status: 200, text: async () => JSON.stringify({ success: true, total: 1, has_more: false, likers: [{ username: 'bob_vl', bio: 'Loves midnight verses' }] }) };
      }
      if (u.includes(`/api/likes/writing/${couplet.id}`)) {
        return { ok: true, status: 200, text: async () => JSON.stringify({ success: true, total: 0, has_more: false, likers: [] }) };
      }
      if (u.includes(`/api/writings/${couplet.id}`)) {
        return { ok: true, status: 200, text: async () => JSON.stringify({ success: true, writing: { ...couplet, author_username: alice.user.username, likes_count: 0, liked_by_me: false } }) };
      }
      if (u.includes(`/api/stories/${story.id}/endings`)) {
        return { ok: true, status: 200, text: async () => JSON.stringify({ success: true, endings: [{ ...ending1, author_username: 'bob_vl', likes_count: 1, liked_by_me: true }] }) };
      }
      if (u.includes(`/api/stories/${story.id}`)) {
        return { ok: true, status: 200, text: async () => JSON.stringify({ success: true, story: { ...story, author_username: alice.user.username, endings_count: 1, likes_count: 1, liked_by_me: false } }) };
      }
      return { ok: true, status: 200, text: async () => JSON.stringify({ success: true }) };
    };

    const authMod = await import(pathToFileURL(path.resolve(__dirname, '../public/js/auth.js')).href);
    const readerMod = await import(pathToFileURL(path.resolve(__dirname, '../public/js/reader.js')).href);
    const appMod = await import(pathToFileURL(path.resolve(__dirname, '../public/js/app.js')).href);
    await authMod.initAuth();

    // Open unfinished story reader
    await readerMod.openUnfinishedStoryReader(story.id);
    const storyLikeBtn = document.getElementById('readerLikeWorkBtn');
    const storyCountEl = document.getElementById('readerLikeCount');
    assert(Boolean(storyCountEl) && storyCountEl.dataset.action === 'view-likers',
      '13. Story like count exposes view-likers trigger');

    // Clicking count opens likers modal and does NOT trigger POST /like
    storyCountEl.click();
    const modal = document.getElementById('likersModal');
    assert(modal.classList.contains('open'), '13. Clicking count opens #likersModal');
    assert(document.getElementById('likersModalBody').textContent.includes('Gathering appreciations'),
      '14. Modal displays loading state while fetching');
    await new Promise(r => setTimeout(r, 30));
    assert(likePostCalls === 0, '16. Clicking count does NOT trigger like/unlike API call');
    assert(document.getElementById('likersModalBody').textContent.includes('@bob_vl'),
      '13. Modal displays @bob_vl for story');

    // Clicking liker navigates to profile and closes modal
    document.querySelector('[data-action="open-liker-profile"]').click();
    assert(!modal.classList.contains('open') && dom.window.location.hash === '#writer/bob_vl',
      '13. Clicking liker closes modal and navigates to #writer/:username');

    // Clicking the like button itself still toggles like
    storyLikeBtn.click();
    await new Promise(r => setTimeout(r, 20));
    assert(likePostCalls === 1, '15. Clicking like button itself still toggles like');

    // Error state check
    forceLikersError = true;
    storyCountEl.click();
    await new Promise(r => setTimeout(r, 30));
    assert(document.getElementById('likersModalBody').textContent.includes('Could not load likes') &&
      Boolean(document.getElementById('retryLikersModalBtn')),
      '14. API error renders graceful error state with retry button');
    document.getElementById('closeLikersModalBtn').click();
    assert(!modal.classList.contains('open'), '13. Close button closes #likersModal');

    // Empty state on Couplet Folio
    await appMod.openCoupletFolio(couplet.id);
    const coupletCount = document.querySelector('#coupletFolioLikeBtn [data-action="view-likers"]');
    coupletCount.click();
    await new Promise(r => setTimeout(r, 30));
    assert(modal.classList.contains('open') && document.getElementById('likersModalBody').textContent.includes('No likes yet.'),
      '13. Couplet Folio count click opens empty likers state ("No likes yet.")');

    console.log('\n╔═════════════════════════════════════════════════════════════╗');
    console.log(`║  Results: ${passed} passed, ${failed} failed / ${total} total`);
    console.log('╚═════════════════════════════════════════════════════════════╝');
    if (failed > 0) process.exitCode = 1;
  } catch (err) {
    console.error('\nTest suite error:', err);
    process.exitCode = 1;
  } finally {
    server.close();
    await closeDatabase().catch(() => {});
    if (fs.existsSync(TEST_DB)) fs.unlinkSync(TEST_DB);
  }
}

runTests();
