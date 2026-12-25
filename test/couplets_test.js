const assert = require('assert');
const { execFileSync } = require('child_process');
const path = require('path');
const fs = require('fs');
const sqlite3 = require('sqlite3').verbose();
const { pathToFileURL } = require('url');

const TEST_DB = path.resolve(__dirname, 'couplets_test.sqlite');
const LEGACY_DB = path.resolve(__dirname, 'couplets_legacy_migration_test.sqlite');

for (const file of [TEST_DB, LEGACY_DB]) {
  if (fs.existsSync(file)) fs.unlinkSync(file);
}

process.env.DB_CLIENT = 'sqlite';
process.env.DB_PATH = TEST_DB;
process.env.PORT = '5057';
process.env.JWT_SECRET = 'couplets_test_secret_12345';
process.env.NODE_ENV = 'test';

const app = require('../src/app');
const { initializeDatabase, closeDatabase } = require('../src/config/database');
const { validateCoupletPayload } = require('../src/utils/validation');

let BASE_URL = 'http://127.0.0.1:5057';

let passed = 0;
function check(condition, label) {
  assert.ok(condition, label);
  console.log(`  ✓ PASS: ${label}`);
  passed += 1;
}

async function testLegacySchemaMigration() {
  console.log('\n--- 1. Testing Legacy SQLite Schema Upgrade ---');
  await new Promise((resolve, reject) => {
    const legacy = new sqlite3.Database(LEGACY_DB, (err) => {
      if (err) return reject(err);
      legacy.serialize(() => {
        legacy.run(`CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT UNIQUE NOT NULL, email TEXT UNIQUE NOT NULL, password TEXT NOT NULL, bio TEXT DEFAULT '', created_at DATETIME DEFAULT CURRENT_TIMESTAMP)`);
        legacy.run(`CREATE TABLE stories (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, content TEXT NOT NULL, user_id INTEGER NOT NULL, created_at DATETIME DEFAULT CURRENT_TIMESTAMP)`);
        legacy.run(`CREATE TABLE endings (id INTEGER PRIMARY KEY AUTOINCREMENT, content TEXT NOT NULL, story_id INTEGER NOT NULL, user_id INTEGER NOT NULL, created_at DATETIME DEFAULT CURRENT_TIMESTAMP)`);
        legacy.run(`CREATE TABLE writings (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, content TEXT NOT NULL, type TEXT CHECK(type IN ('short_story', 'poetry')) NOT NULL, user_id INTEGER NOT NULL, created_at DATETIME DEFAULT CURRENT_TIMESTAMP)`);
        legacy.run(`INSERT INTO users (id, username, email, password) VALUES (1, 'legacyuser', 'legacy@example.com', 'hash')`);
        legacy.run(`INSERT INTO writings (id, title, content, type, user_id) VALUES (10, 'Old Tale', 'Once upon a midnight...', 'short_story', 1)`, (insertErr) => {
          legacy.close((closeErr) => {
            if (insertErr || closeErr) return reject(insertErr || closeErr);
            resolve();
          });
        });
      });
    });
  });

  // Upgrade LEGACY_DB via initializeDatabase() in an isolated child process and verify row preservation + couplet insert
  execFileSync(
    process.execPath,
    [
      '-e',
      `const { initializeDatabase, runQuery, getRow, closeDatabase } = require('./src/config/database');
       (async () => {
         await initializeDatabase();
         const legacyRow = await getRow('SELECT id, title, type FROM writings WHERE id = 10');
         if (!legacyRow || legacyRow.title !== 'Old Tale') throw new Error('Legacy row lost during migration');
         await runQuery("INSERT INTO writings (title, content, type, user_id) VALUES ('', 'First line.\\nSecond line.', 'couplet', 1)");
         const coupletRow = await getRow("SELECT type FROM writings WHERE type = 'couplet'");
         if (!coupletRow) throw new Error('Couplet insert failed after migration');
         await closeDatabase();
       })().catch((e) => { console.error(e); process.exit(1); });`
    ],
    {
      cwd: path.resolve(__dirname, '..'),
      env: { ...process.env, NODE_ENV: 'test', DB_CLIENT: 'sqlite', DB_PATH: LEGACY_DB }
    }
  );
  check(true, 'Existing SQLite DB with legacy CHECK constraint upgrades safely, preserving legacy rows and accepting couplets');

  // Verify database.js validation helper independently first
  const validWithPunct = validateCoupletPayload({
    line1: 'Half-lit lanterns sway—',
    line2: 'while tide-lines murmur, “stay.”'
  });
  check(!validWithPunct.error && validWithPunct.lines.length === 2, 'validateCoupletPayload accepts 2 lines and preserves punctuation');
  check(validWithPunct.content === 'Half-lit lanterns sway—\nwhile tide-lines murmur, “stay.”', 'Normalized content joins 2 lines verbatim');

  const validThreeLines = validateCoupletPayload({ content: 'Line 1\nLine 2\nLine 3' });
  check(!validThreeLines.error && validThreeLines.lines.length === 3, 'validateCoupletPayload accepts 3 lines without truncation');

  const validOneLine = validateCoupletPayload({ content: 'A single quiet line' });
  check(!validOneLine.error && validOneLine.lines.length === 1, 'validateCoupletPayload accepts 1 line');

  const invalidEmpty = validateCoupletPayload({ content: '   \n   ' });
  check(Boolean(invalidEmpty.error), 'validateCoupletPayload rejects empty/whitespace-only couplet');
}

async function runTests() {
  await testLegacySchemaMigration();

  // Upgrade LEGACY_DB in an isolated child process check via fresh DB require or verify main TEST_DB initializeDatabase
  console.log('\n--- 2. Initializing Isolated Couplets Test DB ---');
  await initializeDatabase();
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  BASE_URL = `http://127.0.0.1:${server.address().port}`;

  try {
    // Register Alice & Bob
    const regAlice = await fetch(`${BASE_URL}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'alicepoet', email: 'alicepoet@example.com', password: 'password123' })
    }).then(r => r.json());
    check(regAlice.success && regAlice.token, 'Alice registered');

    const regBob = await fetch(`${BASE_URL}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'bobreader', email: 'bobreader@example.com', password: 'password123' })
    }).then(r => r.json());
    check(regBob.success && regBob.token, 'Bob registered');

    // Also create 1 Prose and 1 Poem for contrast & category isolation
    const proseRes = await fetch(`${BASE_URL}/api/writings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${regAlice.token}` },
      body: JSON.stringify({ title: 'Winter Harbour', content: 'The harbour slept beneath frost.', type: 'short_story' })
    });
    check(proseRes.status === 201, 'Prose still creates cleanly');

    const poemRes = await fetch(`${BASE_URL}/api/writings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${regAlice.token}` },
      body: JSON.stringify({ title: 'Rain Stanza', content: 'Silver threads\nacross the slate roof', type: 'poetry' })
    });
    check(poemRes.status === 201, 'Poetry still creates cleanly');

    const emptyProseTitle = await fetch(`${BASE_URL}/api/writings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${regAlice.token}` },
      body: JSON.stringify({ title: '', content: 'Missing title prose.', type: 'short_story' })
    });
    check(emptyProseTitle.status === 400, 'Prose still requires a non-empty title (400)');

    console.log('\n--- 3. Testing Couplet Creation, Optional Title & Strict 2-Line Validation ---');
    // Untitled couplet with explicit line1/line2 & punctuation
    const untitledCoupletRes = await fetch(`${BASE_URL}/api/writings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${regAlice.token}` },
      body: JSON.stringify({
        type: 'couplet',
        title: '',
        line1: 'Salt on the windowsill, dusk on the floor—',
        line2: 'every wave remembers what it left at the door…'
      })
    });
    const untitledData = await untitledCoupletRes.json();
    check(untitledCoupletRes.status === 201 && untitledData.writing?.type === 'couplet', 'Untitled couplet created (201)');
    check(untitledData.writing.title === '', 'Untitled couplet preserves empty optional title');
    check(
      untitledData.writing.content === 'Salt on the windowsill, dusk on the floor—\nevery wave remembers what it left at the door…',
      'Couplet lines & intentional punctuation stored verbatim'
    );

    // Titled couplet
    const titledCoupletRes = await fetch(`${BASE_URL}/api/writings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${regAlice.token}` },
      body: JSON.stringify({
        type: 'couplet',
        title: 'Midnight Ledger',
        line1: 'Ink dries slowest on the heaviest page;',
        line2: 'silence finishes what the margins gauge.'
      })
    });
    const titledData = await titledCoupletRes.json();
    check(titledCoupletRes.status === 201 && titledData.writing?.title === 'Midnight Ledger', 'Titled couplet created (201)');

    // Empty/whitespace-only couplets rejected
    for (const [label, payload] of [
      ['empty content', { type: 'couplet', content: '   ' }],
      ['missing content', { type: 'couplet' }],
      ['blank line1 and line2', { type: 'couplet', line1: '  ', line2: '   ' }]
    ]) {
      const badRes = await fetch(`${BASE_URL}/api/writings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${regAlice.token}` },
        body: JSON.stringify(payload)
      });
      check(badRes.status === 400, `Rejects invalid couplet (${label})`);
    }

    console.log('\n--- 4. Testing Discovery, Category Isolation & Profile Integration ---');
    const writingsCouplets = await fetch(`${BASE_URL}/api/writings?type=couplet`).then(r => r.json());
    check(writingsCouplets.count === 2 && writingsCouplets.writings.every(w => w.type === 'couplet'), 'GET /api/writings?type=couplet returns only couplets');

    const recentCouplets = await fetch(`${BASE_URL}/api/writings/recent/couplets`).then(r => r.json());
    check(recentCouplets.count === 2 && recentCouplets.couplets.length === 2, 'GET /api/writings/recent/couplets returns couplets');

    const discoverOverview = await fetch(`${BASE_URL}/api/discover`).then(r => r.json());
    check(
      Array.isArray(discoverOverview.discover?.recent_couplets) &&
      discoverOverview.discover.recent_couplets.length === 2 &&
      discoverOverview.discover.recent_poetry.every(p => p.type === 'poetry') &&
      discoverOverview.discover.recent_short_stories.every(s => s.type === 'short_story'),
      'GET /api/discover separates recent_couplets cleanly from prose and poetry'
    );

    const discoverCouplets = await fetch(`${BASE_URL}/api/discover/couplets`).then(r => r.json());
    check(discoverCouplets.success && discoverCouplets.count === 2, 'GET /api/discover/couplets returns couplets');

    const discoverWriters = await fetch(`${BASE_URL}/api/discover/writers`).then(r => r.json());
    const aliceWriter = discoverWriters.writers.find(w => w.username === 'alicepoet');
    check(aliceWriter && aliceWriter.couplets_count === 2, 'Discover writers includes accurate couplets_count');

    const aliceProfile = await fetch(`${BASE_URL}/api/users/alicepoet`).then(r => r.json());
    check(
      Array.isArray(aliceProfile.profile?.couplets) && aliceProfile.profile.couplets.length === 2,
      'GET /api/users/:username includes couplets array'
    );

    const bobFeed = await fetch(`${BASE_URL}/api/feed`, {
      headers: { Authorization: `Bearer ${regBob.token}` }
    }).then(r => r.json());
    check(Array.isArray(bobFeed.fallback?.recent_couplets) && bobFeed.fallback.recent_couplets.length === 2, 'Feed fallback includes recent_couplets');

    console.log('\n--- 5. Testing Ownership Authorization, Edit & Delete ---');
    const coupletId = titledData.writing.id;

    const bobEdit = await fetch(`${BASE_URL}/api/writings/${coupletId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${regBob.token}` },
      body: JSON.stringify({ title: 'Hijack', line1: 'No', line2: 'Access' })
    });
    check(bobEdit.status === 403, 'Non-owner edit rejected with 403 Forbidden');

    const bobDelete = await fetch(`${BASE_URL}/api/writings/${coupletId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${regBob.token}` }
    });
    check(bobDelete.status === 403, 'Non-owner delete rejected with 403 Forbidden');

    const aliceOneLineEdit = await fetch(`${BASE_URL}/api/writings/${coupletId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${regAlice.token}` },
      body: JSON.stringify({ content: 'Reduced to one line' })
    });
    const oneLineEditData = await aliceOneLineEdit.json();
    check(aliceOneLineEdit.status === 200 && oneLineEditData.writing?.content === 'Reduced to one line', 'Owner can edit couplet to 1 line (200)');

    const aliceThreeLineEdit = await fetch(`${BASE_URL}/api/writings/${coupletId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${regAlice.token}` },
      body: JSON.stringify({ content: 'Line one\nLine two\nLine three' })
    });
    const threeLineEditData = await aliceThreeLineEdit.json();
    check(aliceThreeLineEdit.status === 200 && threeLineEditData.writing?.content === 'Line one\nLine two\nLine three', 'Owner can edit couplet to 3 lines without truncation (200)');

    const aliceEmptyEdit = await fetch(`${BASE_URL}/api/writings/${coupletId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${regAlice.token}` },
      body: JSON.stringify({ content: '   ' })
    });
    check(aliceEmptyEdit.status === 400, 'Owner edit to empty couplet rejected with 400');

    const aliceEdit = await fetch(`${BASE_URL}/api/writings/${coupletId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${regAlice.token}` },
      body: JSON.stringify({
        title: '',
        line1: 'Candlelight narrows around the brass key;',
        line2: 'dawn unlocks what the night kept for me.'
      })
    });
    const aliceEditData = await aliceEdit.json();
    check(aliceEdit.status === 200 && aliceEditData.writing.title === '', 'Owner edit clears title & updates couplet cleanly (200)');

    const aliceDelete = await fetch(`${BASE_URL}/api/writings/${coupletId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${regAlice.token}` }
    });
    check(aliceDelete.status === 200, 'Owner delete succeeds (200)');

    const deletedGet = await fetch(`${BASE_URL}/api/writings/${coupletId}`);
    check(deletedGet.status === 404, 'Deleted couplet returns 404');

    console.log('\n--- 6. Verifying Frontend Components & DOM Markup ---');
    const html = fs.readFileSync(path.resolve(__dirname, '../public/index.html'), 'utf8');
    for (const requiredId of [
      'id="coupletsSection"',
      'id="coupletsList"',
      'id="coupletsView"',
      'id="allCoupletsGrid"',
      'id="pillCouplet"',
      'id="writeContent"'
    ]) {
      check(html.includes(requiredId), `public/index.html includes ${requiredId}`);
    }
    check(!html.includes('id="coupletLine1"') && !html.includes('id="coupletLine2"'), 'Forced 2-line couplet inputs removed from public/index.html');

    global.window = global.window || {};
    global.document = global.document || { getElementById: () => null };
    const comp = await import(pathToFileURL(path.resolve(__dirname, '../public/js/components.js')).href);
    const parsed = comp.parseCoupletLines('First <script> line;\nSecond line.');
    check(parsed[0] === 'First <script> line;' && parsed[1] === 'Second line.', 'parseCoupletLines splits both lines cleanly');

    const renderedCard = comp.renderCoupletCard({
      id: 99,
      title: '',
      content: 'Rain taps once,\nwind answers twice.',
      author_username: 'alicepoet',
      created_at: new Date().toISOString()
    });
    check(
      renderedCard.includes('couplet-line-first') &&
      renderedCard.includes('couplet-line-second') &&
      renderedCard.includes('data-action="open-couplet"') &&
      !renderedCard.includes('read-writing') &&
      !renderedCard.includes('couplet-title-optional'),
      'renderCoupletCard pairs both lines via open-couplet action and omits title header when untitled'
    );

    const renderedWithXss = comp.renderDedicatedCoupletCard({
      id: 100,
      title: '<b>Title</b>',
      content: '<img src=x>Line 1\nLine 2',
      author_username: 'alicepoet',
      created_at: new Date().toISOString()
    });
    check(
      renderedWithXss.includes('&lt;b&gt;Title&lt;/b&gt;') &&
      renderedWithXss.includes('&lt;img src=x&gt;Line 1'),
      'renderDedicatedCoupletCard renders optional title and escapes HTML safely'
    );

    console.log(`\nAll ${passed} couplets checks passed!`);
  } finally {
    server.close();
    await closeDatabase();
    for (const file of [TEST_DB, LEGACY_DB]) {
      if (fs.existsSync(file)) fs.unlinkSync(file);
    }
  }
}

runTests().catch((err) => {
  console.error('\nCouplets test failed:', err);
  process.exit(1);
});
