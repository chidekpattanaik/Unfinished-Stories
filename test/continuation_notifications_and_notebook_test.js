/**
 * Continuation Submission Notifications + Vertical Notebook Pagination Test Suite
 * Runs on isolated SQLite DB + JSDOM. Never touches production Supabase.
 */

const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('node:url');
const { JSDOM } = require('jsdom');

const TEST_DB = path.resolve(__dirname, 'test_continuation_notif_notebook.sqlite');
if (fs.existsSync(TEST_DB)) fs.unlinkSync(TEST_DB);
process.env.DB_PATH = TEST_DB;
process.env.DB_CLIENT = 'sqlite';
process.env.PORT = '5108';
process.env.JWT_SECRET = 'continuation_notif_notebook_secret_2026';
process.env.NODE_ENV = 'test';

const app = require('../src/app');
const Notification = require('../src/models/Notification');
const { initializeDatabase, closeDatabase } = require('../src/config/database');

const BASE = 'http://localhost:5108';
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
  console.log('║   Continuation Notifications & Vertical Notebook Tests      ║');
  console.log('╚═════════════════════════════════════════════════════════════╝');

  await initializeDatabase();
  const server = app.listen(5108);

  try {
    // =========================================================================
    // PART 1: CONTINUATION SUBMISSION NOTIFICATIONS
    // =========================================================================
    console.log('\n--- Part 1: Continuation Submission Notifications ---');
    const alice = await registerUser('alice_cn', 'alice_cn@test.com');
    const bob = await registerUser('bob_cn', 'bob_cn@test.com');
    assert(Boolean(alice.token && bob.token), 'Registered Alice and Bob');

    const story = (await req(`${BASE}/api/stories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...auth(alice.token) },
      body: JSON.stringify({ title: 'Tie', content: 'At the station, the clock stopped at six.' })
    })).data.story;
    assert(Boolean(story?.id), 'Alice created unfinished story "Tie"');

    // 1. Self-continuation creates 0 notifications
    const selfEnding = (await req(`${BASE}/api/stories/${story.id}/endings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...auth(alice.token) },
      body: JSON.stringify({ content: 'Alice continued her own story.' })
    })).data.ending;
    assert(Boolean(selfEnding?.id), 'Alice submitted self-continuation');
    const aliceAfterSelf = await req(`${BASE}/api/notifications`, { headers: auth(alice.token) });
    assert(aliceAfterSelf.data.notifications.length === 0, 'Self-continuation generates 0 notifications');

    // 2. Failed request does not create notification
    await req(`${BASE}/api/stories/999999/endings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...auth(bob.token) },
      body: JSON.stringify({ content: 'Ghost ending' })
    });
    assert((await req(`${BASE}/api/notifications`, { headers: auth(alice.token) })).data.notifications.length === 0,
      'Failed continuation submission generates 0 notifications');

    // 3. Bob submits continuation to Alice's story "Tie"
    const bobEnding = (await req(`${BASE}/api/stories/${story.id}/endings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...auth(bob.token) },
      body: JSON.stringify({ content: 'Bob stepped off the train and tightened his tie.' })
    })).data.ending;
    assert(Boolean(bobEnding?.id), 'Bob submitted continuation');

    // Duplicate notification guard for same continuation ID
    await Notification.createContinuationNotification({
      recipientId: alice.user.id,
      actorId: bob.user.id,
      endingId: bobEnding.id,
      storyId: story.id
    });

    const aliceNotifs = await req(`${BASE}/api/notifications`, { headers: auth(alice.token) });
    const bobNotifs = await req(`${BASE}/api/notifications`, { headers: auth(bob.token) });
    assert(aliceNotifs.data.notifications.length === 1 && aliceNotifs.data.unread_count === 1,
      'Alice has 1 unread continuation notification (no duplicates)');
    assert(bobNotifs.data.notifications.length === 0, 'Continuation author Bob receives 0 notifications');

    const cn = aliceNotifs.data.notifications[0];
    assert(cn.type === 'continuation', 'Notification type is continuation');
    assert(cn.actor_username === 'bob_cn', 'Notification actor_username is bob_cn');
    assert(cn.content_title === 'Tie', 'Notification includes story title "Tie"');
    assert(cn.message === "bob_cn continued your unfinished story 'Tie'.",
      `Exact notification message matches: ${cn.message}`);
    assert(cn.parent_story_id === story.id && cn.content_id === bobEnding.id,
      'Notification stores parent_story_id and ending content_id');

    // Read status & persistence
    const markRes = await req(`${BASE}/api/notifications/${cn.id}/read`, {
      method: 'POST',
      headers: auth(alice.token)
    });
    assert(markRes.status === 200 && markRes.data.unread_count === 0, 'Marking continuation notification read updates unread_count to 0');

    // =========================================================================
    // PART 2: VERTICAL NOTEBOOK PAGINATION (CONTINUATIONS ONLY)
    // =========================================================================
    console.log('\n--- Part 2: Vertical Notebook Pagination ---');
    const notebookMod = await import(pathToFileURL(path.resolve(__dirname, '../public/js/continuationNotebook.js')).href);

    const shortText = 'A brief two-line ending at dusk.';
    const mediumText = Array.from({ length: 10 }, (_, i) => `Paragraph ${i + 1}: The lantern swung gently over the wet cobblestones as midnight settled across the quiet harbor.`).join('\n\n');
    const longSinglePara = Array.from({ length: 240 }, (_, i) => `word${i + 1}`).join(' ');

    const shortPages = notebookMod.paginateContinuation(shortText, { isMobile: false });
    const medPages = notebookMod.paginateContinuation(mediumText, { isMobile: false });
    const medPagesMobile = notebookMod.paginateContinuation(mediumText, { isMobile: true });
    const longPages = notebookMod.paginateContinuation(longSinglePara, { isMobile: false });

    assert(shortPages.length === 1, 'Short continuation stays on 1 page without unnecessary pagination');
    assert(medPages.length >= 2, `Medium continuation paginates into multiple pages (${medPages.length})`);
    assert(medPagesMobile.length >= medPages.length, 'Mobile viewport adapts pagination with smaller capacity');
    assert(longPages.length >= 2, `Long single-paragraph continuation splits cleanly (${longPages.length} pages)`);

    // Exact word order & zero lost/duplicated words
    const rejoinedLong = longPages.flat().join(' ').split(/\s+/).filter(Boolean);
    const origLongWords = longSinglePara.split(/\s+/).filter(Boolean);
    assert(rejoinedLong.length === origLongWords.length && rejoinedLong.every((w, idx) => w === origLongWords[idx]),
      'Long continuation preserves 100% of words in exact order with no broken words');

    // Full JSDOM UI check: Original story horizontal reader untouched + Continuations vertical notebook interactive
    const origFetch = global.fetch;
    const html = fs.readFileSync(path.resolve(__dirname, '../public/index.html'), 'utf8');
    const dom = new JSDOM(html, { url: `http://localhost:5108/#story/${story.id}` });
    global.window = dom.window;
    global.document = dom.window.document;
    global.localStorage = dom.window.localStorage;
    global.CustomEvent = dom.window.CustomEvent;
    global.HashChangeEvent = dom.window.HashChangeEvent;
    Object.defineProperty(global, 'navigator', { value: dom.window.navigator, configurable: true });
    dom.window.scrollTo = () => {};

    localStorage.setItem('token', alice.token);
    global.fetch = async (url, opts = {}) => {
      const u = String(url);
      if (u.endsWith('/api/auth/me')) {
        return { ok: true, status: 200, text: async () => JSON.stringify({ success: true, user: alice.user }) };
      }
      if (u.endsWith('/api/auth/config')) {
        return { ok: true, status: 200, text: async () => JSON.stringify({ success: true, googleEnabled: false }) };
      }
      if (u.endsWith('/api/friends/requests')) {
        return { ok: true, status: 200, text: async () => JSON.stringify({ success: true, received: [], sent: [] }) };
      }
      if (u.endsWith('/api/notifications')) {
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({
            success: true,
            unread_count: 1,
            notifications: [{ ...cn, is_read: false }]
          })
        };
      }
      if (u.includes(`/api/stories/${story.id}/endings`)) {
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({
            success: true,
            endings: [
              { id: 501, story_id: story.id, user_id: bob.user.id, author_username: 'bob_cn', content: mediumText, created_at: new Date().toISOString(), likes_count: 2, liked_by_me: false },
              { id: 502, story_id: story.id, user_id: bob.user.id, author_username: 'bob_cn', content: shortText, created_at: new Date().toISOString(), likes_count: 0, liked_by_me: false }
            ]
          })
        };
      }
      if (u.includes(`/api/stories/${story.id}`)) {
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({
            success: true,
            story: { ...story, author_username: 'alice_cn', endings_count: 2, likes_count: 1, liked_by_me: false }
          })
        };
      }
      if (u.includes('/api/endings/501/like') && opts.method === 'POST') {
        return { ok: true, status: 200, text: async () => JSON.stringify({ success: true, likes_count: 3, liked_by_me: true }) };
      }
      return { ok: true, status: 200, text: async () => JSON.stringify({ success: true }) };
    };

    const authMod = await import(pathToFileURL(path.resolve(__dirname, '../public/js/auth.js')).href);
    const readerMod = await import(pathToFileURL(path.resolve(__dirname, '../public/js/reader.js')).href);
    await authMod.initAuth();
    await new Promise(r => setTimeout(r, 20));

    // Clicking continuation notification in modal navigates to #story/:id/continuation/:endingId
    document.getElementById('friendRequestsNavBtn').click();
    await new Promise(r => setTimeout(r, 25));
    const notifBtn = document.querySelector('[data-action="open-like-notification"]');
    assert(notifBtn?.textContent.includes("bob_cn continued your unfinished story 'Tie'."),
      'Notification modal renders continuation notification message');
    notifBtn.click();
    assert(dom.window.location.hash === `#story/${story.id}/continuation/${bobEnding.id}`,
      'Clicking continuation notification navigates directly to continuation route');

    // Open Unfinished Story Reader and verify compact previews + dedicated vertical ending reader
    document.getElementById('readingView')?.classList.add('active');
    await readerMod.openUnfinishedStoryReader(story.id);

    // Original story reader keeps horizontal Left/Right navigation intact
    assert(Boolean(document.getElementById('bookSidePrevBtn')) && Boolean(document.getElementById('bookSideNextBtn')),
      'Original unfinished story reader preserves Left/Right arrow navigation');
    assert(document.querySelector('#bookActivePage .continuation-notebook') === null,
      'Original story reader does NOT use vertical continuation notebook');

    // Endings render as compact preview cards first
    const card501 = document.querySelector('.continuation-preview-card[data-ending-id="501"]');
    const card502 = document.querySelector('.continuation-preview-card[data-ending-id="502"]');
    assert(Boolean(card501) && Boolean(card501.querySelector('.continuation-preview-excerpt')),
      'Continuation 501 renders compact preview card');
    assert(Boolean(card502) && Boolean(card502.querySelector('.continuation-preview-excerpt')),
      'Continuation 502 renders compact preview card');

    // Likes & Share buttons remain functional on preview cards
    const like501 = document.querySelector('[data-action="like-ending"][data-id="501"]');
    const share501 = document.querySelector('[data-action="share-ending"][data-id="501"]');
    assert(Boolean(like501) && Boolean(share501), 'Likes and Share controls remain present on continuation card');
    like501.click();
    await new Promise(r => setTimeout(r, 20));
    assert(like501.classList.contains('liked') && like501.querySelector('.like-count')?.textContent === '3',
      'Like toggle still works properly on ending preview card');

    // Clicking preview opens dedicated vertical ending reader for 501
    card501.querySelector('[data-action="open-ending-reader"]').click();
    const activePage501 = document.getElementById('bookActivePage');
    const prevBtn = document.getElementById('endingPrevPageBtn');
    const nextBtn = document.getElementById('endingNextPageBtn');
    assert(Boolean(activePage501?.classList.contains('ending-vertical-book-page')) && Number(activePage501?.dataset.endingTotal) >= 2,
      'Continuation 501 opens in multi-page dedicated vertical ending reader');
    assert(prevBtn.disabled === true && nextBtn.disabled === false, 'Prev disabled on page 1, Next enabled');

    nextBtn.click();
    assert(document.getElementById('bookActivePage')?.dataset.endingPage === '2' && prevBtn.disabled === false,
      'Next click advances dedicated ending reader to page 2');

    dom.window.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    assert(document.getElementById('bookActivePage')?.dataset.endingPage === '1',
      'ArrowUp turns dedicated ending reader back to page 1');

    // Returning to endings list and opening short continuation 502
    document.getElementById('endingReaderBackBtn').click();
    const card502After = document.querySelector('.continuation-preview-card[data-ending-id="502"]');
    card502After.querySelector('[data-action="open-ending-reader"]').click();
    assert(document.getElementById('bookActivePage')?.dataset.endingTotal === '1',
      'Short continuation 502 renders cleanly on 1 page in dedicated reader');

    // CSS theme compatibility check
    const readerCss = fs.readFileSync(path.resolve(__dirname, '../public/css/reader.css'), 'utf8');
    assert(readerCss.includes('.continuation-notebook') && readerCss.includes('.book-theme-dark .continuation-notebook'),
      'reader.css defines Light and Dark themes for continuation notebook');

    // Restore fetch & test deletion cleanup for continuation notification
    global.fetch = origFetch;
    await req(`${BASE}/api/stories/${story.id}/endings/${bobEnding.id}`, { method: 'DELETE', headers: auth(bob.token) });
    const afterEndingDelete = await req(`${BASE}/api/notifications`, { headers: auth(alice.token) });
    assert(afterEndingDelete.data.notifications.length === 0, 'Deleting continuation cleans up its notification');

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
