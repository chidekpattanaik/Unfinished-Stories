/**
 * Comprehensive test suite for:
 *   Phase 1 — Likes on Story Continuations (ending_likes table, API endpoints)
 *   Phase 2 — Share functionality (share routes, OG meta, clipboard/native share)
 *
 * Runs against an isolated SQLite test database. Never touches Supabase/production.
 */

const path = require('path');
const fs = require('fs');

// Isolated test environment
const TEST_DB = path.resolve(__dirname, 'test_likes_share.sqlite');
if (fs.existsSync(TEST_DB)) fs.unlinkSync(TEST_DB);
process.env.DB_PATH = TEST_DB;
process.env.DB_CLIENT = 'sqlite';
process.env.PORT = '5099';
process.env.JWT_SECRET = 'likes_share_test_secret_2026';
process.env.NODE_ENV = 'test';

const app = require('../src/app');
const { initializeDatabase, closeDatabase } = require('../src/config/database');

const BASE = 'http://localhost:5099';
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
  let data;
  try { data = await r.json(); } catch { data = null; }
  return { status: r.status, data };
}

async function register(port, username, email, password = 'Password123!') {
  const r = await req(`${BASE}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, email, password })
  });
  return r.data?.token;
}

function auth(token) {
  return { Authorization: `Bearer ${token}` };
}

async function runTests() {
  console.log('\n╔═══════════════════════════════════════════════════════╗');
  console.log('║   Continuation Likes & Share Route Test Suite        ║');
  console.log('╚═══════════════════════════════════════════════════════╝');

  await initializeDatabase();
  const server = app.listen(5099);
  console.log(`\nTest server started at ${BASE}`);

  try {
    // ─────────────────────────────────────────────────────
    // 0. Health
    // ─────────────────────────────────────────────────────
    console.log('\n--- 0. Health Check ---');
    const health = await req(`${BASE}/api/health`);
    assert(health.status === 200, 'Health endpoint returns 200');
    assert(health.data?.database === 'sqlite', 'Using SQLite (isolated test DB)');

    // ─────────────────────────────────────────────────────
    // 1. Setup users, story, and endings
    // ─────────────────────────────────────────────────────
    console.log('\n--- 1. Setup users, story, and endings ---');
    const aliceToken = await register(5099, 'alice_ls', 'alice_ls@test.com');
    const bobToken   = await register(5099, 'bob_ls',   'bob_ls@test.com');
    const carolToken = await register(5099, 'carol_ls', 'carol_ls@test.com');
    assert(aliceToken, 'Alice registered');
    assert(bobToken, 'Bob registered');
    assert(carolToken, 'Carol registered');

    // Alice creates a story
    const storyRes = await req(`${BASE}/api/stories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...auth(aliceToken) },
      body: JSON.stringify({ title: 'The Wandering Lamp', content: 'A lamp that walked through the fog...' })
    });
    assert(storyRes.status === 201, 'Alice created story (201)');
    const storyId = storyRes.data?.story?.id;
    assert(typeof storyId === 'number', `Story ID assigned (${storyId})`);

    // Bob submits continuation
    const ending1Res = await req(`${BASE}/api/stories/${storyId}/endings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...auth(bobToken) },
      body: JSON.stringify({ content: 'The lamp found a lighthouse at the end of the fog.' })
    });
    assert(ending1Res.status === 201, 'Bob submitted ending (201)');
    const ending1Id = ending1Res.data?.ending?.id;
    assert(typeof ending1Id === 'number', `Ending ID assigned (${ending1Id})`);

    // Carol submits a second continuation
    const ending2Res = await req(`${BASE}/api/stories/${storyId}/endings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...auth(carolToken) },
      body: JSON.stringify({ content: 'The lamp dissolved into morning light.' })
    });
    const ending2Id = ending2Res.data?.ending?.id;
    assert(ending2Res.status === 201, 'Carol submitted second ending (201)');

    // ─────────────────────────────────────────────────────
    // 2. GET endings returns likes_count=0 and liked_by_me=false for guest
    // ─────────────────────────────────────────────────────
    console.log('\n--- 2. GET endings (guest) includes likes_count and liked_by_me ---');
    const guestEndings = await req(`${BASE}/api/stories/${storyId}/endings`);
    assert(guestEndings.status === 200, 'GET endings returns 200 for guest');
    const e1guest = guestEndings.data?.endings?.find(e => e.id === ending1Id);
    assert(e1guest !== undefined, 'Ending 1 present in response');
    assert(typeof e1guest?.likes_count === 'number', 'likes_count is numeric');
    assert(e1guest?.likes_count === 0, 'likes_count is 0 for new ending');
    assert(e1guest?.liked_by_me === false, 'liked_by_me is false for guest');

    // ─────────────────────────────────────────────────────
    // 3. POST /api/endings/:id/like — 401 for unauthenticated
    // ─────────────────────────────────────────────────────
    console.log('\n--- 3. Like endpoint: 401 for unauthenticated ---');
    const unauthedLike = await req(`${BASE}/api/endings/${ending1Id}/like`, { method: 'POST' });
    assert(unauthedLike.status === 401, '401 for unauthenticated like attempt');

    // ─────────────────────────────────────────────────────
    // 4. POST /api/endings/:id/like — Alice likes ending1
    // ─────────────────────────────────────────────────────
    console.log('\n--- 4. Alice likes ending 1 ---');
    const aliceLike1 = await req(`${BASE}/api/endings/${ending1Id}/like`, {
      method: 'POST',
      headers: auth(aliceToken)
    });
    assert(aliceLike1.status === 200, 'Alice likes ending1 (200)');
    assert(aliceLike1.data?.success === true, 'like response has success:true');
    assert(aliceLike1.data?.liked_by_me === true, 'liked_by_me is true after like');
    assert(aliceLike1.data?.likes_count === 1, 'likes_count is 1 after first like');
    assert(aliceLike1.data?.ending_id === ending1Id, 'ending_id matches');

    // ─────────────────────────────────────────────────────
    // 5. GET endings with Alice's auth — liked_by_me true
    // ─────────────────────────────────────────────────────
    console.log('\n--- 5. GET endings with auth shows liked_by_me=true ---');
    const aliceEndings = await req(`${BASE}/api/stories/${storyId}/endings`, {
      headers: auth(aliceToken)
    });
    assert(aliceEndings.status === 200, 'GET endings returns 200 for Alice');
    const e1alice = aliceEndings.data?.endings?.find(e => e.id === ending1Id);
    assert(e1alice?.liked_by_me === true, 'liked_by_me=true for Alice after liking');
    assert(e1alice?.likes_count === 1, 'likes_count=1 for ending1 after Alice likes');

    // Bob hasn't liked, check his view
    const bobEndings = await req(`${BASE}/api/stories/${storyId}/endings`, {
      headers: auth(bobToken)
    });
    const e1bob = bobEndings.data?.endings?.find(e => e.id === ending1Id);
    assert(e1bob?.liked_by_me === false, 'liked_by_me=false for Bob who has not liked');
    assert(e1bob?.likes_count === 1, 'likes_count still 1 from Bob\'s view');

    // ─────────────────────────────────────────────────────
    // 6. Duplicate like — idempotent, still 1
    // ─────────────────────────────────────────────────────
    console.log('\n--- 6. Duplicate like is idempotent ---');
    const aliceLike2 = await req(`${BASE}/api/endings/${ending1Id}/like`, {
      method: 'POST',
      headers: auth(aliceToken)
    });
    assert(aliceLike2.status === 200, 'Second like returns 200 (idempotent)');
    assert(aliceLike2.data?.likes_count === 1, 'likes_count still 1 (no duplicate)');
    assert(aliceLike2.data?.liked_by_me === true, 'liked_by_me still true');

    // ─────────────────────────────────────────────────────
    // 7. Bob also likes — count becomes 2
    // ─────────────────────────────────────────────────────
    console.log('\n--- 7. Bob likes ending 1 — count becomes 2 ---');
    const bobLike1 = await req(`${BASE}/api/endings/${ending1Id}/like`, {
      method: 'POST',
      headers: auth(bobToken)
    });
    assert(bobLike1.status === 200, 'Bob likes ending1 (200)');
    assert(bobLike1.data?.likes_count === 2, 'likes_count is 2 after two users like');

    // ─────────────────────────────────────────────────────
    // 8. DELETE /api/endings/:id/like — Alice unlikes
    // ─────────────────────────────────────────────────────
    console.log('\n--- 8. Alice unlikes ending 1 ---');
    const aliceUnlike = await req(`${BASE}/api/endings/${ending1Id}/like`, {
      method: 'DELETE',
      headers: auth(aliceToken)
    });
    assert(aliceUnlike.status === 200, 'Alice unlike returns 200');
    assert(aliceUnlike.data?.liked_by_me === false, 'liked_by_me=false after unlike');
    assert(aliceUnlike.data?.likes_count === 1, 'likes_count back to 1 after Alice unlikes');

    // Idempotent unlike
    const aliceUnlike2 = await req(`${BASE}/api/endings/${ending1Id}/like`, {
      method: 'DELETE',
      headers: auth(aliceToken)
    });
    assert(aliceUnlike2.status === 200, 'Second unlike is idempotent (200)');
    assert(aliceUnlike2.data?.likes_count === 1, 'likes_count unchanged after double-unlike');

    // ─────────────────────────────────────────────────────
    // 9. 404 for nonexistent ending
    // ─────────────────────────────────────────────────────
    console.log('\n--- 9. 404 for nonexistent ending ---');
    const notFound = await req(`${BASE}/api/endings/999999/like`, {
      method: 'POST',
      headers: auth(aliceToken)
    });
    assert(notFound.status === 404, 'Like on nonexistent ending returns 404');

    // ─────────────────────────────────────────────────────
    // 10. Ending 2 (Carol's) starts at 0 — independent counters
    // ─────────────────────────────────────────────────────
    console.log('\n--- 10. Independent like counters per ending ---');
    const afterE2 = aliceEndings.data?.endings?.find(e => e.id === ending2Id);
    assert(afterE2?.likes_count === 0, 'Ending 2 likes_count=0 independently');
    assert(afterE2?.liked_by_me === false, 'Ending 2 liked_by_me=false for Alice');

    // ─────────────────────────────────────────────────────
    // 11. Share routes — OG HTML pages
    // ─────────────────────────────────────────────────────
    console.log('\n--- 11. Share routes return HTML with OG meta tags ---');
    const storyShareRes = await fetch(`${BASE}/share/story/${storyId}`);
    assert(storyShareRes.status === 200, `GET /share/story/${storyId} returns 200`);
    const storyShareHtml = await storyShareRes.text();
    assert(storyShareHtml.includes('<meta property="og:title"'), 'Story share page has og:title');
    assert(storyShareHtml.includes('<meta property="og:description"'), 'Story share page has og:description');
    assert(storyShareHtml.includes('The Wandering Lamp'), 'Story share page contains story title');
    assert(storyShareHtml.includes('meta http-equiv="refresh"'), 'Story share page has redirect meta');
    assert(storyShareHtml.includes(`/#story/${storyId}`), 'Story share page redirects to correct hash');

    const endingShareRes = await fetch(`${BASE}/share/story/${storyId}/ending/${ending1Id}`);
    assert(endingShareRes.status === 200, `GET /share/story/${storyId}/ending/${ending1Id} returns 200`);
    const endingShareHtml = await endingShareRes.text();
    assert(endingShareHtml.includes('<meta property="og:title"'), 'Ending share page has og:title');
    assert(endingShareHtml.includes('bob_ls'), 'Ending share page includes author username');
    assert(endingShareHtml.includes('The Wandering Lamp'), 'Ending share page includes story title');

    // Writing share route
    const writingRes = await req(`${BASE}/api/writings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...auth(aliceToken) },
      body: JSON.stringify({ title: 'The Morning', content: 'Light crept through the curtains.', type: 'short_story' })
    });
    const writingId = writingRes.data?.writing?.id;
    if (writingId) {
      const writingShareRes = await fetch(`${BASE}/share/writing/${writingId}`);
      assert(writingShareRes.status === 200, `GET /share/writing/${writingId} returns 200`);
      const writingShareHtml = await writingShareRes.text();
      assert(writingShareHtml.includes('The Morning'), 'Writing share page contains writing title');
      assert(writingShareHtml.includes(`/#reading/${writingId}`), 'Writing share redirects to correct reading hash');
    }

    // Share route graceful 404 — should redirect not 500
    const badShareRes = await fetch(`${BASE}/share/story/999999`, { redirect: 'manual' });
    assert(badShareRes.status === 302 || badShareRes.status === 301, 'Unknown share ID redirects (not 500)');

    // ─────────────────────────────────────────────────────
    // 12. Persistence across reload — re-fetch endings
    // ─────────────────────────────────────────────────────
    console.log('\n--- 12. Like state persists across re-fetch ---');
    const refreshedEndings = await req(`${BASE}/api/stories/${storyId}/endings`, {
      headers: auth(bobToken)
    });
    const e1refreshed = refreshedEndings.data?.endings?.find(e => e.id === ending1Id);
    assert(e1refreshed?.likes_count === 1, 'likes_count=1 persists after re-fetch (Bob still likes)');
    assert(e1refreshed?.liked_by_me === true, 'Bob\'s liked_by_me=true persists');

    // ─────────────────────────────────────────────────────
    // 13. optionalAuthenticate: endpoints pass for guest
    // ─────────────────────────────────────────────────────
    console.log('\n--- 13. Optional auth: public endpoints work for guests ---');
    const guestEndingsAgain = await req(`${BASE}/api/stories/${storyId}/endings`);
    assert(guestEndingsAgain.status === 200, 'GET endings works without auth header');
    assert(Array.isArray(guestEndingsAgain.data?.endings), 'Response includes endings array');

    // ─────────────────────────────────────────────────────
    // 14. deleteAccount removes ending_likes cleanly
    // ─────────────────────────────────────────────────────
    console.log('\n--- 14. Account deletion cascade removes ending_likes ---');
    // Carol likes ending1
    await req(`${BASE}/api/endings/${ending1Id}/like`, {
      method: 'POST',
      headers: auth(carolToken)
    });
    const beforeDelete = await req(`${BASE}/api/endings/${ending1Id}/like`, {
      method: 'POST', headers: auth(carolToken)
    });
    // Now delete Carol's account
    const carolDelete = await req(`${BASE}/api/users/profile`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json', ...auth(carolToken) },
      body: JSON.stringify({ confirmation: 'DELETE' })
    });
    assert(carolDelete.status === 200, 'Carol account deleted (200)');
    // After Carol's deletion, her like on ending1 should be gone; Bob's still there
    const afterDeletion = await req(`${BASE}/api/stories/${storyId}/endings`, {
      headers: auth(bobToken)
    });
    const e1afterDel = afterDeletion.data?.endings?.find(e => e.id === ending1Id);
    // Bob's like remains; Carol's gone
    assert(e1afterDel?.likes_count === 1, `likes_count=1 after Carol deleted (Bob's like remains)`);

    // ─────────────────────────────────────────────────────
    // Summary
    // ─────────────────────────────────────────────────────
    console.log('\n╔═══════════════════════════════════════════╗');
    console.log(`║  Results: ${passed} passed, ${failed} failed / ${total} total`);
    console.log('╚═══════════════════════════════════════════╝');

    if (failed > 0) {
      process.exitCode = 1;
    }

  } catch (err) {
    console.error('\n💥 Test suite error:', err);
    process.exitCode = 1;
  } finally {
    server.close();
    await closeDatabase().catch(() => {});
    if (fs.existsSync(TEST_DB)) fs.unlinkSync(TEST_DB);
    console.log('Test database cleaned up.\n');
  }
}

runTests();
