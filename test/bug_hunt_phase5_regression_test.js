/**
 * Phase 5 Regression Test Suite for BUG-01 through BUG-05
 * Isolated SQLite + JSDOM. Never touches production Supabase.
 */

const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('node:url');
const { JSDOM } = require('jsdom');

const TEST_DB = path.resolve(__dirname, 'test_phase5_bugs.sqlite');
if (fs.existsSync(TEST_DB)) fs.unlinkSync(TEST_DB);
process.env.DB_PATH = TEST_DB;
process.env.DB_CLIENT = 'sqlite';
process.env.PORT = '5112';
process.env.JWT_SECRET = 'phase5_bugs_test_secret_2026';
process.env.NODE_ENV = 'test';

const app = require('../src/app');
const { initializeDatabase, closeDatabase } = require('../src/config/database');

const BASE = 'http://localhost:5112';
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

async function runTests() {
  console.log('\n╔═════════════════════════════════════════════════════════════╗');
  console.log('║   Phase 5 Bug-Fix Regression Tests (BUG-01 to BUG-05)       ║');
  console.log('╚═════════════════════════════════════════════════════════════╝');

  await initializeDatabase();
  const server = app.listen(5112);

  try {
    const reg = await req(`${BASE}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'alice_p5', email: 'alice_p5@test.com', password: 'Password123!' })
    });
    const aliceToken = reg.data.token;
    const aliceUser = reg.data.user;

    const prose = (await req(`${BASE}/api/writings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...auth(aliceToken) },
      body: JSON.stringify({ title: 'Prose P5', content: 'A prose tale.', type: 'short_story' })
    })).data.writing;

    const couplet = (await req(`${BASE}/api/writings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...auth(aliceToken) },
      body: JSON.stringify({ title: 'Couplet P5', line1: 'Line one,', line2: 'Line two.', type: 'couplet' })
    })).data.writing;

    const story = (await req(`${BASE}/api/stories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...auth(aliceToken) },
      body: JSON.stringify({ title: 'Story P5', content: 'At dusk the clock stopped.' })
    })).data.story;

    const ending = (await req(`${BASE}/api/stories/${story.id}/endings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...auth(aliceToken) },
      body: JSON.stringify({ content: Array.from({ length: 8 }, (_, i) => `Paragraph ${i + 1}: Long continuation sentence for notebook testing.`).join('\n\n') })
    })).data.ending;

    // -------------------------------------------------------------------------
    // BUG-01: Shared couplet links redirect to #couplet/:id (prose/poetry -> #reading/:id)
    // -------------------------------------------------------------------------
    const proseShareHtml = await (await fetch(`${BASE}/share/writing/${prose.id}`)).text();
    const coupletShareHtml = await (await fetch(`${BASE}/share/writing/${couplet.id}`)).text();
    assert(proseShareHtml.includes(`/#reading/${prose.id}`), 'BUG-01: Prose share redirects to #reading/:id');
    assert(coupletShareHtml.includes(`/#couplet/${couplet.id}`) && !coupletShareHtml.includes(`/#reading/${couplet.id}`),
      'BUG-01: Couplet share redirects to #couplet/:id (Couplet Folio)');

    // -------------------------------------------------------------------------
    // BUG-02: Shared continuation links redirect to #story/:id/continuation/:endingId
    // -------------------------------------------------------------------------
    const storyShareHtml = await (await fetch(`${BASE}/share/story/${story.id}`)).text();
    const endingShareHtml = await (await fetch(`${BASE}/share/story/${story.id}/ending/${ending.id}`)).text();
    assert(storyShareHtml.includes(`/#story/${story.id}"`) || storyShareHtml.includes(`/#story/${story.id}\\`),
      'BUG-02: Parent story share redirects to #story/:id');
    assert(endingShareHtml.includes(`/#story/${story.id}/continuation/${ending.id}`),
      'BUG-02: Continuation share redirects to #story/:id/continuation/:endingId');

    // -------------------------------------------------------------------------
    // BUG-03: Express trust proxy = 1 respects X-Forwarded-Proto: https
    // -------------------------------------------------------------------------
    assert(app.get('trust proxy') === 1, 'BUG-03: Express trusts 1 reverse proxy hop');
    const httpsShareHtml = await (await fetch(`${BASE}/share/story/${story.id}`, {
      headers: { 'X-Forwarded-Proto': 'https', 'X-Forwarded-Host': 'unfinished-stories.onrender.com' }
    })).text();
    assert(httpsShareHtml.includes('https://'), 'BUG-03: Share page uses https:// behind reverse proxy');

    // -------------------------------------------------------------------------
    // BUG-04 & BUG-05 in JSDOM
    // -------------------------------------------------------------------------
    const html = fs.readFileSync(path.resolve(__dirname, '../public/index.html'), 'utf8');
    const dom = new JSDOM(html, { url: `http://localhost:5112/#story/${story.id}` });
    global.window = dom.window;
    global.document = dom.window.document;
    global.localStorage = dom.window.localStorage;
    global.CustomEvent = dom.window.CustomEvent;
    global.KeyboardEvent = dom.window.KeyboardEvent;
    Object.defineProperty(global, 'navigator', { value: dom.window.navigator, configurable: true });
    dom.window.scrollTo = () => {};

    let isSignedIn = true;
    localStorage.setItem('token', aliceToken);

    const longStoryContent = Array.from({ length: 18 }, (_, i) =>
      `Story paragraph ${i + 1}: The rain tapped softly against the tall library windows while candles flickered on oak tables.`
    ).join('\n\n');

    global.fetch = async (url) => {
      const u = String(url);
      if (u.endsWith('/api/auth/me')) {
        return { ok: true, status: 200, text: async () => JSON.stringify({ success: true, user: aliceUser }) };
      }
      if (u.endsWith('/api/auth/config')) {
        return { ok: true, status: 200, text: async () => JSON.stringify({ success: true, googleEnabled: false }) };
      }
      if (u.endsWith('/api/friends/requests')) {
        return { ok: true, status: 200, text: async () => JSON.stringify({ success: true, received: [], sent: [] }) };
      }
      if (u.endsWith('/api/notifications')) {
        return { ok: true, status: 200, text: async () => JSON.stringify({ success: true, unread_count: 0, notifications: [] }) };
      }
      if (u.includes(`/api/writings/${prose.id}`)) {
        return {
          ok: true, status: 200,
          text: async () => JSON.stringify({
            success: true,
            writing: { ...prose, user_id: aliceUser.id, author_username: aliceUser.username, likes_count: 1, liked_by_me: isSignedIn }
          })
        };
      }
      if (u.includes(`/api/stories/${story.id}/endings`)) {
        return {
          ok: true, status: 200,
          text: async () => JSON.stringify({
            success: true,
            endings: [{ ...ending, user_id: aliceUser.id, author_username: aliceUser.username, likes_count: 2, liked_by_me: isSignedIn }]
          })
        };
      }
      if (u.includes(`/api/stories/${story.id}`)) {
        return {
          ok: true, status: 200,
          text: async () => JSON.stringify({
            success: true,
            story: { ...story, content: longStoryContent, user_id: aliceUser.id, author_username: aliceUser.username, endings_count: 1, likes_count: 3, liked_by_me: isSignedIn }
          })
        };
      }
      return { ok: true, status: 200, text: async () => JSON.stringify({ success: true }) };
    };

    const authMod = await import(pathToFileURL(path.resolve(__dirname, '../public/js/auth.js')).href);
    const readerMod = await import(pathToFileURL(path.resolve(__dirname, '../public/js/reader.js')).href);
    await authMod.initAuth();

    const readingView = document.getElementById('readingView');
    readingView.classList.add('active');

    // Open unfinished story reader while signed in
    await readerMod.openUnfinishedStoryReader(story.id);
    assert(document.getElementById('readerLikeWorkBtn')?.classList.contains('liked'), 'BUG-04: Initial story heart is liked when signed in');
    assert(document.querySelector('[data-action="like-ending"]')?.classList.contains('liked'), 'BUG-04: Initial ending heart is liked when signed in');
    assert(Boolean(document.getElementById('readerEditManuscriptBtn')), 'BUG-04: Owner Edit button visible when signed in');

    // Simulate Logout while reader is open
    isSignedIn = false;
    authMod.clearAuthenticatedSession();
    await new Promise(r => setTimeout(r, 30));
    assert(!document.getElementById('readerLikeWorkBtn')?.classList.contains('liked'), 'BUG-04: Logout clears story liked heart immediately');
    assert(!document.querySelector('[data-action="like-ending"]')?.classList.contains('liked'), 'BUG-04: Logout clears continuation liked heart immediately');
    assert(!document.getElementById('readerEditManuscriptBtn'), 'BUG-04: Logout hides owner Edit button immediately');

    // Simulate Login while reader is open (restores liked_by_me from API)
    isSignedIn = true;
    localStorage.setItem('token', aliceToken);
    await authMod.initAuth();
    window.dispatchEvent(new CustomEvent('auth:change', { detail: { user: aliceUser } }));
    await new Promise(r => setTimeout(r, 40));
    assert(document.getElementById('readerLikeWorkBtn')?.classList.contains('liked'), 'BUG-04: Login refreshes story liked_by_me from API');
    assert(document.querySelector('[data-action="like-ending"]')?.classList.contains('liked'), 'BUG-04: Login refreshes continuation liked_by_me from API');
    assert(Boolean(document.getElementById('readerEditManuscriptBtn')), 'BUG-04: Login restores owner Edit button');

    // Also verify BUG-04 on regular writing reader
    await readerMod.openBookReader(prose.id);
    assert(document.getElementById('readerLikeWorkBtn')?.classList.contains('liked'), 'BUG-04: Regular writing reader starts liked when signed in');
    isSignedIn = false;
    authMod.clearAuthenticatedSession();
    await new Promise(r => setTimeout(r, 20));
    assert(!document.getElementById('readerLikeWorkBtn')?.classList.contains('liked'), 'BUG-04: Logout clears regular writing reader liked state');

    // BUG-05: Dedicated vertical ending reader PageDown/PageUp navigates ending without turning original story page
    isSignedIn = true;
    localStorage.setItem('token', aliceToken);
    await authMod.initAuth();
    await readerMod.openUnfinishedStoryReader(story.id);

    const pageSummaryBefore = document.getElementById('readerProgressSummary')?.textContent?.trim();
    const openEndingBtn = document.querySelector(`[data-action="open-ending-reader"][data-id="${ending.id}"]`);
    assert(Boolean(openEndingBtn), 'BUG-05: Compact ending preview provides Read Ending trigger');
    openEndingBtn.click();

    const endingPageEl = document.getElementById('bookActivePage');
    assert(endingPageEl?.classList.contains('ending-vertical-book-page') && endingPageEl?.dataset.endingPage === '1',
      'BUG-05: Dedicated vertical ending reader starts on page 1');

    dom.window.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'PageDown', bubbles: true }));
    assert(document.getElementById('bookActivePage')?.dataset.endingPage === '2',
      'BUG-05: PageDown turns dedicated ending reader to page 2');

    dom.window.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'PageUp', bubbles: true }));
    assert(document.getElementById('bookActivePage')?.dataset.endingPage === '1',
      'BUG-05: PageUp turns dedicated ending reader back to page 1');

    document.getElementById('endingReaderBackBtn').click();
    assert(document.getElementById('readerProgressSummary')?.textContent?.trim() === pageSummaryBefore,
      'BUG-05: Returning from ending reader preserves original story page');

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
