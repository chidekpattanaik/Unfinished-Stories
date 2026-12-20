/**
 * Regression Suite:
 * 1. Posting Modal (#writeModal) does not close on accidental taps, backdrop clicks, or Escape
 * 2. Writers Section displays total registered writers count & Meet the Writers directory (no 6-writer limit)
 */

const fs = require('fs');
const path = require('path');
const http = require('http');
const { pathToFileURL } = require('url');
const { JSDOM } = require('jsdom');

const TEST_DB = path.resolve(__dirname, 'test_modal_writers.sqlite');
if (fs.existsSync(TEST_DB)) fs.unlinkSync(TEST_DB);

process.env.DB_CLIENT = 'sqlite';
process.env.DB_PATH = TEST_DB;
process.env.JWT_SECRET = 'modal_writers_test_secret_123';

const app = require('../src/app');
const { initializeDatabase, closeDatabase } = require('../src/config/database');

let passed = 0;
let failed = 0;

function assert(cond, msg) {
  if (cond) {
    passed++;
    console.log(`  ✓ PASS: ${msg}`);
  } else {
    failed++;
    console.error(`  ✗ FAIL: ${msg}`);
  }
}

async function req(url, opts = {}) {
  const res = await fetch(url, opts);
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch {}
  return { status: res.status, data };
}

async function runTests() {
  console.log('\n╔═════════════════════════════════════════════════════════════╗');
  console.log('║   Posting Modal & Writers Directory Regression Suite        ║');
  console.log('╚═════════════════════════════════════════════════════════════╝');

  await initializeDatabase();
  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const BASE = `http://127.0.0.1:${port}`;

  try {
    // Register 8 distinct writers (exceeding the previous 6-writer limit)
    let firstWriter = null;
    for (let i = 1; i <= 8; i++) {
      const reg = await req(`${BASE}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: `writer_${i}`,
          email: `writer_${i}@example.com`,
          password: 'Password123!'
        })
      });
      if (i === 1) firstWriter = reg.data;
    }

    // Backend check 1: /api/discover includes accurate total_writers_count
    const disc = await req(`${BASE}/api/discover`);
    assert(disc.status === 200 && disc.data?.discover?.total_writers_count === 8,
      `GET /api/discover reports total_writers_count = 8 (got ${disc.data?.discover?.total_writers_count})`);

    // Backend check 2: /api/discover/writers?all=true returns all 8 writers & zero private fields
    const allWritersRes = await req(`${BASE}/api/discover/writers?all=true`);
    const allWriters = allWritersRes.data?.writers || [];
    assert(allWritersRes.status === 200 && allWriters.length === 8 && allWritersRes.data?.total_count === 8,
      `GET /api/discover/writers?all=true returns all 8 registered writers (got ${allWriters.length})`);
    const leaksPrivate = allWriters.some(w => 'email' in w || 'password' in w || 'google_sub' in w);
    assert(!leaksPrivate, 'Writers endpoint exposes zero private fields (email, password, google_sub)');

    // Frontend JSDOM verification
    const html = fs.readFileSync(path.resolve(__dirname, '../public/index.html'), 'utf8');
    const dom = new JSDOM(html, { url: `${BASE}/#home`, pretendToBeVisual: true });

    global.window = dom.window;
    global.document = dom.window.document;
    global.localStorage = dom.window.localStorage;
    global.HTMLElement = dom.window.HTMLElement;
    global.CustomEvent = dom.window.CustomEvent;
    global.HashChangeEvent = dom.window.HashChangeEvent;
    global.KeyboardEvent = dom.window.KeyboardEvent;
    dom.window.scrollTo = () => {};

    const nativeFetch = global.fetch;
    localStorage.setItem('token', firstWriter.token);
    global.fetch = (url, opts) => {
      const target = String(url).startsWith('/') ? `${BASE}${url}` : String(url);
      return nativeFetch(target, opts);
    };

    const authMod = await import(pathToFileURL(path.resolve(__dirname, '../public/js/auth.js')).href);
    const appMod = await import(pathToFileURL(path.resolve(__dirname, '../public/js/app.js')).href);

    document.dispatchEvent(new dom.window.Event('DOMContentLoaded'));
    for (let i = 0; i < 20 && !document.getElementById('writersJoinedCountLabel'); i++) {
      await new Promise(r => setTimeout(r, 50));
    }

    // --- 1. Posting Modal Stability Checks ---
    appMod.openWriteModal('short_story');
    const writeModal = document.getElementById('writeModal');
    const titleInput = document.getElementById('writeTitle');
    const contentInput = document.getElementById('writeContent');
    assert(writeModal.classList.contains('open'), '1. Posting modal opens cleanly');

    titleInput.value = 'Draft Title';
    contentInput.value = 'Unsaved manuscript paragraph that must not be lost.';

    // Tap inside dialog
    writeModal.querySelector('.modal-dialog').click();
    assert(writeModal.classList.contains('open'), '1. Clicking inside posting modal dialog keeps modal open');

    // Accidental tap on backdrop
    writeModal.click();
    assert(writeModal.classList.contains('open') && contentInput.value.includes('must not be lost'),
      '1. Tapping/clicking backdrop does NOT close posting modal or lose written content');

    // Accidental Escape key
    dom.window.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    assert(writeModal.classList.contains('open'), '1. Escape key does NOT accidentally close posting modal');

    // Explicit Close button closes modal
    document.getElementById('closeWriteModalBtn').click();
    assert(!writeModal.classList.contains('open'), '1. Explicit Close button closes posting modal');

    // Reopen and test explicit Cancel button
    appMod.openWriteModal('short_story');
    document.getElementById('studioCancelBtn').click();
    assert(!writeModal.classList.contains('open'), '1. Explicit Cancel button closes posting modal');

    // Other modals still close on backdrop click
    const profileModal = document.getElementById('profileModal');
    profileModal.classList.add('open');
    profileModal.click();
    assert(!profileModal.classList.contains('open'), '1. Non-protected modals still close on backdrop click');

    // --- 2. Writers Section & Directory Checks ---
    const writersJoinedLabel = document.getElementById('writersJoinedCountLabel');
    const meetWritersBtn = document.getElementById('meetWritersBtn');
    assert(writersJoinedLabel?.textContent.trim() === '8 Writers Joined',
      `2. Homepage writers section displays "8 Writers Joined" (got "${writersJoinedLabel?.textContent.trim()}")`);
    assert(Boolean(meetWritersBtn), '2. Homepage writers section displays Meet the Writers button');

    meetWritersBtn.click();
    for (let i = 0; i < 20 && document.getElementById('allWritersGrid').querySelectorAll('.writer-card').length === 0; i++) {
      await new Promise(r => setTimeout(r, 50));
    }

    const writersView = document.getElementById('writersView');
    const allWritersGrid = document.getElementById('allWritersGrid');
    const renderedCards = allWritersGrid.querySelectorAll('.writer-card');
    assert(writersView.classList.contains('active') && renderedCards.length === 8,
      `2. Clicking Meet the Writers opens #writersView with all 8 writer cards (got ${renderedCards.length})`);

    // Search filter inside Writers Directory
    const searchInput = document.getElementById('writerSearchInput');
    searchInput.value = 'writer_8';
    searchInput.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    assert(allWritersGrid.querySelectorAll('.writer-card').length === 1,
      '2. Writers directory search filters down to matching writer');

    console.log('\n╔═════════════════════════════════════════════════════════════╗');
    console.log(`║  Results: ${passed} passed, ${failed} failed / ${passed + failed} total`);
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

function httpFetch(u, opts) {
  return global.fetch(u, opts);
}

runTests();
