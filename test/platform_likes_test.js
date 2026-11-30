/**
 * Platform-Wide Likes Test Suite (All 5 Literary Content Types)
 * 1. Prose / Short Story
 * 2. Poetry
 * 3. Couplet
 * 4. Original Unfinished Story
 * 5. Individual Continuation / Ending
 *
 * Isolated SQLite database. Never touches production Supabase.
 */

const path = require('path');
const fs = require('fs');

const TEST_DB = path.resolve(__dirname, 'test_platform_likes.sqlite');
if (fs.existsSync(TEST_DB)) fs.unlinkSync(TEST_DB);
process.env.DB_PATH = TEST_DB;
process.env.DB_CLIENT = 'sqlite';
process.env.PORT = '5102';
process.env.JWT_SECRET = 'platform_likes_test_secret_2026';
process.env.NODE_ENV = 'test';

const app = require('../src/app');
const { initializeDatabase, closeDatabase } = require('../src/config/database');

const BASE = 'http://localhost:5102';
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
  return r.data?.token;
}

async function verifyItemLifecycle({
  label,
  getUrl,
  extractItem,
  likeUrl,
  aliceToken,
  bobToken
}) {
  console.log(`\n--- Testing ${label} ---`);

  // 1. Guest fetch -> likes_count=0, liked_by_me=false, no liker list
  const guestRes = await req(getUrl);
  const guestItem = extractItem(guestRes);
  assert(guestRes.status === 200, `${label}: Guest GET returns 200`);
  assert(guestItem?.likes_count === 0, `${label}: Initial likes_count is 0`);
  assert(guestItem?.liked_by_me === false, `${label}: Guest liked_by_me is false`);
  assert(!('likes' in guestItem) && !('likers' in guestItem), `${label}: Does not expose liker list`);

  // 2. Unauthenticated like/unlike -> 401
  const unauthLike = await req(likeUrl, { method: 'POST' });
  const unauthUnlike = await req(likeUrl, { method: 'DELETE' });
  assert(unauthLike.status === 401, `${label}: Unauthenticated POST like returns 401`);
  assert(unauthUnlike.status === 401, `${label}: Unauthenticated DELETE like returns 401`);

  // 3. Alice concurrent duplicate likes -> strictly count 1
  const concurrent = await Promise.all([
    req(likeUrl, { method: 'POST', headers: auth(aliceToken) }),
    req(likeUrl, { method: 'POST', headers: auth(aliceToken) }),
    req(likeUrl, { method: 'POST', headers: auth(aliceToken) })
  ]);
  assert(concurrent.every(r => r.status === 200 && r.data?.likes_count === 1 && r.data?.liked_by_me === true),
    `${label}: Concurrent duplicate likes from Alice enforce 1 like`);

  // 4. Bob also likes -> count becomes 2
  const bobLike = await req(likeUrl, { method: 'POST', headers: auth(bobToken) });
  assert(bobLike.status === 200 && bobLike.data?.likes_count === 2 && bobLike.data?.liked_by_me === true,
    `${label}: Bob like increments count to 2`);

  // 5. Persistence check via fresh GET (Alice, Bob, Guest)
  const aliceGet = await req(getUrl, { headers: auth(aliceToken) });
  const aliceItem = extractItem(aliceGet);
  assert(aliceItem?.likes_count === 2 && aliceItem?.liked_by_me === true,
    `${label}: Fresh GET as Alice persists likes_count=2 and liked_by_me=true`);

  const guestGet2 = await req(getUrl);
  const guestItem2 = extractItem(guestGet2);
  assert(guestItem2?.likes_count === 2 && guestItem2?.liked_by_me === false,
    `${label}: Fresh GET as guest shows likes_count=2 and liked_by_me=false`);

  // 6. Alice unlikes -> count decrements to 1, Bob stays liked
  const aliceUnlike = await req(likeUrl, { method: 'DELETE', headers: auth(aliceToken) });
  assert(aliceUnlike.status === 200 && aliceUnlike.data?.likes_count === 1 && aliceUnlike.data?.liked_by_me === false,
    `${label}: Alice unlike decrements count to 1 and sets liked_by_me=false`);

  const aliceGetAfter = await req(getUrl, { headers: auth(aliceToken) });
  const bobGetAfter = await req(getUrl, { headers: auth(bobToken) });
  assert(extractItem(aliceGetAfter)?.liked_by_me === false && extractItem(aliceGetAfter)?.likes_count === 1,
    `${label}: Alice persistence shows liked_by_me=false, count=1`);
  assert(extractItem(bobGetAfter)?.liked_by_me === true && extractItem(bobGetAfter)?.likes_count === 1,
    `${label}: Bob persistence still shows liked_by_me=true, count=1`);
}

async function runTests() {
  console.log('\n╔═══════════════════════════════════════════════════════╗');
  console.log('║   Platform-Wide Likes Test Suite (All 5 Types)       ║');
  console.log('╚═══════════════════════════════════════════════════════╝');

  await initializeDatabase();
  const server = app.listen(5102);

  try {
    const aliceToken = await registerUser('alice_all', 'alice_all@test.com');
    const bobToken = await registerUser('bob_all', 'bob_all@test.com');
    assert(Boolean(aliceToken && bobToken), 'Registered Alice & Bob');

    // Create all 5 content types (notice ID=1 collisions across tables intentionally tested!)
    const proseRes = await req(`${BASE}/api/writings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...auth(aliceToken) },
      body: JSON.stringify({ title: 'Rain on Brass', content: 'The afternoon arrived in silver.', type: 'short_story' })
    });
    const proseId = proseRes.data?.writing?.id;

    const poemRes = await req(`${BASE}/api/writings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...auth(aliceToken) },
      body: JSON.stringify({ title: 'Lanterns', content: 'Gold threads upon dark water.', type: 'poetry' })
    });
    const poemId = poemRes.data?.writing?.id;

    const coupletRes = await req(`${BASE}/api/writings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...auth(aliceToken) },
      body: JSON.stringify({ title: 'Dusk', line1: 'Two embers drift above the eaves,', line2: 'Remembering the autumn leaves.', type: 'couplet' })
    });
    const coupletId = coupletRes.data?.writing?.id;

    const storyRes = await req(`${BASE}/api/stories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...auth(aliceToken) },
      body: JSON.stringify({ title: 'The Locked Conservatory', content: 'At midnight the glasshouse breathed.' })
    });
    const storyId = storyRes.data?.story?.id;

    const ending1Res = await req(`${BASE}/api/stories/${storyId}/endings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...auth(bobToken) },
      body: JSON.stringify({ content: 'Inside, winter roses bloomed around a brass key.' })
    });
    const ending1Id = ending1Res.data?.ending?.id;

    const ending2Res = await req(`${BASE}/api/stories/${storyId}/endings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...auth(aliceToken) },
      body: JSON.stringify({ content: 'Nobody held the key, yet the door swung wide.' })
    });
    const ending2Id = ending2Res.data?.ending?.id;

    assert(Boolean(proseId && poemId && coupletId && storyId && ending1Id && ending2Id), 'Created all 5 content types');

    // Run full independent lifecycle on each of the 5 types
    await verifyItemLifecycle({
      label: '1. Prose (Short Story)',
      getUrl: `${BASE}/api/writings/${proseId}`,
      extractItem: (r) => r.data?.writing,
      likeUrl: `${BASE}/api/writings/${proseId}/like`,
      aliceToken,
      bobToken
    });

    await verifyItemLifecycle({
      label: '2. Poetry',
      getUrl: `${BASE}/api/writings/${poemId}`,
      extractItem: (r) => r.data?.writing,
      likeUrl: `${BASE}/api/writings/${poemId}/like`,
      aliceToken,
      bobToken
    });

    await verifyItemLifecycle({
      label: '3. Couplet',
      getUrl: `${BASE}/api/writings/${coupletId}`,
      extractItem: (r) => r.data?.writing,
      likeUrl: `${BASE}/api/writings/${coupletId}/like`,
      aliceToken,
      bobToken
    });

    await verifyItemLifecycle({
      label: '4. Original Unfinished Story',
      getUrl: `${BASE}/api/stories/${storyId}`,
      extractItem: (r) => r.data?.story,
      likeUrl: `${BASE}/api/stories/${storyId}/like`,
      aliceToken,
      bobToken
    });

    await verifyItemLifecycle({
      label: '5. Individual Continuation (Ending 1)',
      getUrl: `${BASE}/api/stories/${storyId}/endings`,
      extractItem: (r) => r.data?.endings?.find(e => e.id === ending1Id),
      likeUrl: `${BASE}/api/endings/${ending1Id}/like`,
      aliceToken,
      bobToken
    });

    // Independence checks: Ending 2 untouched (0 likes) while Story & Ending 1 have 1 like each
    console.log('\n--- Cross-Type & Sibling Independence ---');
    const storyFull = await req(`${BASE}/api/stories/${storyId}`, { headers: auth(aliceToken) });
    const s = storyFull.data?.story;
    const e1 = s?.endings?.find(e => e.id === ending1Id);
    const e2 = s?.endings?.find(e => e.id === ending2Id);
    assert(s?.likes_count === 1 && s?.liked_by_me === false, 'Original story retains its own independent like state');
    assert(e1?.likes_count === 1 && e1?.liked_by_me === false, 'Ending 1 retains its own independent like state');
    assert(e2?.likes_count === 0 && e2?.liked_by_me === false, 'Ending 2 remains completely unaffected (0 likes)');

    // 404 & 400 validation across endpoints
    console.log('\n--- 404 & 400 Validation ---');
    assert((await req(`${BASE}/api/writings/999999/like`, { method: 'POST', headers: auth(aliceToken) })).status === 404, 'Writing 404');
    assert((await req(`${BASE}/api/stories/999999/like`, { method: 'POST', headers: auth(aliceToken) })).status === 404, 'Story 404');
    assert((await req(`${BASE}/api/endings/999999/like`, { method: 'POST', headers: auth(aliceToken) })).status === 404, 'Ending 404');
    assert((await req(`${BASE}/api/writings/abc/like`, { method: 'POST', headers: auth(aliceToken) })).status === 400, 'Writing 400');
    assert((await req(`${BASE}/api/stories/abc/like`, { method: 'POST', headers: auth(aliceToken) })).status === 400, 'Story 400');

    // Frontend UI integration checks
    console.log('\n--- Frontend UI & CSS Integration Checks ---');
    const likesJs = fs.readFileSync(path.resolve(__dirname, '../public/js/likes.js'), 'utf8');
    const readerJs = fs.readFileSync(path.resolve(__dirname, '../public/js/reader.js'), 'utf8');
    const appJs = fs.readFileSync(path.resolve(__dirname, '../public/js/app.js'), 'utf8');
    const apiJs = fs.readFileSync(path.resolve(__dirname, '../public/js/api.js'), 'utf8');
    const readerCss = fs.readFileSync(path.resolve(__dirname, '../public/css/reader.css'), 'utf8');

    assert(likesJs.includes('handleLikeToggle') && likesJs.includes("openAuthModal('login')"), 'likes.js handles auth prompt & shared toggle');
    assert(readerJs.includes('id="readerLikeWorkBtn"') && readerJs.includes('data-content-type="${workContentType}"'), 'reader.js renders like button for prose, poetry, and unfinished stories');
    assert(readerJs.includes('data-action="like-ending"') && readerJs.includes('data-content-type="ending"'), 'reader.js renders like button for individual continuations');
    assert(appJs.includes('id="coupletFolioLikeBtn"') && appJs.includes('data-content-type="writing"'), 'app.js renders like button in Couplet Folio');
    assert(apiJs.includes('likeContent(') && apiJs.includes('unlikeContent('), 'api.js exposes unified likeContent/unlikeContent');
    assert(readerCss.includes('.btn-like-continuation.liked') && readerCss.includes('@keyframes heartPop'), 'reader.css styles light/dark themes & heartPop animation');

    console.log('\n╔═══════════════════════════════════════════╗');
    console.log(`║  Results: ${passed} passed, ${failed} failed / ${total} total`);
    console.log('╚═══════════════════════════════════════════╝');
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
