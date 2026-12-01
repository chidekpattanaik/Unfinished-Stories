/**
 * Like Notifications Test Suite
 * Tests backend notification creation, deduplication, self-like prevention,
 * continuation author routing, read/unread state, deletion cleanup, and frontend UI/navigation.
 */

const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('node:url');
const { JSDOM } = require('jsdom');

const TEST_DB = path.resolve(__dirname, 'test_like_notifications.sqlite');
if (fs.existsSync(TEST_DB)) fs.unlinkSync(TEST_DB);
process.env.DB_PATH = TEST_DB;
process.env.DB_CLIENT = 'sqlite';
process.env.PORT = '5105';
process.env.JWT_SECRET = 'like_notifications_test_secret_2026';
process.env.NODE_ENV = 'test';

const app = require('../src/app');
const { initializeDatabase, closeDatabase } = require('../src/config/database');

const BASE = 'http://localhost:5105';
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
  console.log('\n╔═══════════════════════════════════════════════════════╗');
  console.log('║   Like Notifications Test Suite                       ║');
  console.log('╚═══════════════════════════════════════════════════════╝');

  await initializeDatabase();
  const server = app.listen(5105);

  try {
    const alice = await registerUser('alice_n', 'alice_n@test.com');
    const bob = await registerUser('bob_n', 'bob_n@test.com');
    const carol = await registerUser('carol_n', 'carol_n@test.com');
    assert(Boolean(alice.token && bob.token && carol.token), 'Registered Alice, Bob, and Carol');

    // Unauthenticated notifications check
    const unauthNotif = await req(`${BASE}/api/notifications`);
    assert(unauthNotif.status === 401, 'GET /api/notifications requires auth (401)');

    // Alice publishes prose, poem, couplet, unfinished story
    const prose = (await req(`${BASE}/api/writings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...auth(alice.token) },
      body: JSON.stringify({ title: 'Autumn Prose', content: 'Leaves fell.', type: 'short_story' })
    })).data.writing;

    const poem = (await req(`${BASE}/api/writings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...auth(alice.token) },
      body: JSON.stringify({ title: 'Night Verse', content: 'Stars gleam.', type: 'poetry' })
    })).data.writing;

    const couplet = (await req(`${BASE}/api/writings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...auth(alice.token) },
      body: JSON.stringify({ title: 'Dawn', line1: 'Gold on the sill,', line2: 'Quiet and still.', type: 'couplet' })
    })).data.writing;

    const story = (await req(`${BASE}/api/stories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...auth(alice.token) },
      body: JSON.stringify({ title: 'The Clocktower', content: 'At twelve it stopped.' })
    })).data.story;

    // Carol writes a continuation on Alice's unfinished story
    const continuation = (await req(`${BASE}/api/stories/${story.id}/endings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...auth(carol.token) },
      body: JSON.stringify({ content: 'Then the pendulum swung backward.' })
    })).data.ending;

    // 1. Self-likes produce zero notifications
    await req(`${BASE}/api/writings/${prose.id}/like`, { method: 'POST', headers: auth(alice.token) });
    await req(`${BASE}/api/writings/${poem.id}/like`, { method: 'POST', headers: auth(alice.token) });
    await req(`${BASE}/api/writings/${couplet.id}/like`, { method: 'POST', headers: auth(alice.token) });
    await req(`${BASE}/api/stories/${story.id}/like`, { method: 'POST', headers: auth(alice.token) });
    await req(`${BASE}/api/endings/${continuation.id}/like`, { method: 'POST', headers: auth(carol.token) });

    assert((await req(`${BASE}/api/notifications`, { headers: auth(alice.token) })).data.notifications.filter(n => n.type === 'like').length === 0,
      'Self-likes on prose/poem/couplet/story create 0 notifications');
    assert((await req(`${BASE}/api/notifications`, { headers: auth(carol.token) })).data.notifications.filter(n => n.type === 'like').length === 0,
      'Self-like on own continuation creates 0 notifications');

    // 2. Failed requests (404 / 401) create 0 notifications
    await req(`${BASE}/api/writings/999999/like`, { method: 'POST', headers: auth(bob.token) });
    await req(`${BASE}/api/writings/${prose.id}/like`, { method: 'POST' });
    assert((await req(`${BASE}/api/notifications`, { headers: auth(alice.token) })).data.notifications.filter(n => n.type === 'like').length === 0,
      'Failed like requests do not create notifications');

    // 3. Bob likes all 4 of Alice's works concurrently (duplicate race check) + unlike/re-like check
    await Promise.all([
      req(`${BASE}/api/writings/${prose.id}/like`, { method: 'POST', headers: auth(bob.token) }),
      req(`${BASE}/api/writings/${prose.id}/like`, { method: 'POST', headers: auth(bob.token) })
    ]);
    await req(`${BASE}/api/writings/${poem.id}/like`, { method: 'POST', headers: auth(bob.token) });
    await req(`${BASE}/api/writings/${couplet.id}/like`, { method: 'POST', headers: auth(bob.token) });
    await req(`${BASE}/api/stories/${story.id}/like`, { method: 'POST', headers: auth(bob.token) });

    // Unlike & re-like prose -> must NOT duplicate notification
    await req(`${BASE}/api/writings/${prose.id}/like`, { method: 'DELETE', headers: auth(bob.token) });
    await req(`${BASE}/api/writings/${prose.id}/like`, { method: 'POST', headers: auth(bob.token) });

    // Bob likes Carol's continuation on Alice's story
    await req(`${BASE}/api/endings/${continuation.id}/like`, { method: 'POST', headers: auth(bob.token) });

    const aliceNotifsRes = await req(`${BASE}/api/notifications`, { headers: auth(alice.token) });
    const carolNotifsRes = await req(`${BASE}/api/notifications`, { headers: auth(carol.token) });
    const bobNotifsRes = await req(`${BASE}/api/notifications`, { headers: auth(bob.token) });

    const aliceLikeNotifs = aliceNotifsRes.data.notifications.filter(n => n.type === 'like');
    assert(aliceNotifsRes.status === 200 && aliceLikeNotifs.filter(n => !n.is_read).length === 4,
      `Alice has 4 unread like notifications (prose, poem, couplet, unfinished story), got ${aliceLikeNotifs.filter(n => !n.is_read).length}`);
    assert(aliceLikeNotifs.length === 4,
      'Concurrent likes and unlike+re-like created zero duplicate notifications');
    assert(bobNotifsRes.data.notifications.length === 0,
      'Liker (Bob) receives 0 notifications');

    const msgs = aliceNotifsRes.data.notifications.map(n => n.message);
    assert(msgs.includes('bob_n liked your story.'), 'Prose notification message matches');
    assert(msgs.includes('bob_n liked your poem.'), 'Poem notification message matches');
    assert(msgs.includes('bob_n liked your couplet.'), 'Couplet notification message matches');
    assert(msgs.includes('bob_n liked your unfinished story.'), 'Unfinished story notification message matches');

    assert(carolNotifsRes.data.unread_count === 1 && carolNotifsRes.data.notifications.length === 1,
      'Continuation author (Carol) receives 1 notification even though Alice owns parent story');
    assert(carolNotifsRes.data.notifications[0].message === 'bob_n liked your continuation.',
      'Continuation notification message matches');
    assert(carolNotifsRes.data.notifications[0].parent_story_id === story.id,
      'Continuation notification includes parent_story_id for deep-linking');

    // 4. Mark single & all notifications as read
    const carolNotifId = carolNotifsRes.data.notifications[0].id;
    const markOne = await req(`${BASE}/api/notifications/${carolNotifId}/read`, {
      method: 'POST',
      headers: auth(carol.token)
    });
    assert(markOne.status === 200 && markOne.data.unread_count === 0, 'Mark single notification read updates unread_count to 0');

    const markAll = await req(`${BASE}/api/notifications/read`, {
      method: 'POST',
      headers: auth(alice.token)
    });
    assert(markAll.status === 200 && markAll.data.unread_count === 0, 'Mark all notifications read updates unread_count to 0');

    // 5. Frontend UI & navigation check in JSDOM
    const origFetch = global.fetch;
    const html = fs.readFileSync(path.resolve(__dirname, '../public/index.html'), 'utf8');
    const dom = new JSDOM(html, { url: 'http://localhost:5105/#home' });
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
            unread_count: 2,
            notifications: [
              { id: 1, actor_username: 'bob_n', content_type: 'writing', content_subtype: 'poetry', content_id: poem.id, parent_story_id: null, content_title: poem.title, message: 'bob_n liked your poem.', is_read: false },
              { id: 2, actor_username: 'bob_n', content_type: 'ending', content_subtype: 'continuation', content_id: continuation.id, parent_story_id: story.id, content_title: story.title, message: 'bob_n liked your continuation.', is_read: false },
              { id: 3, actor_username: 'bob_n', content_type: 'writing', content_subtype: 'couplet', content_id: couplet.id, parent_story_id: null, content_title: couplet.title, message: 'bob_n liked your couplet.', is_read: true }
            ]
          })
        };
      }
      if (u.includes('/api/notifications/')) {
        return { ok: true, status: 200, text: async () => JSON.stringify({ success: true, unread_count: 0 }) };
      }
      return { ok: true, status: 200, text: async () => JSON.stringify({ success: true }) };
    };

    const authMod = await import(pathToFileURL(path.resolve(__dirname, '../public/js/auth.js')).href);
    await authMod.initAuth();
    await new Promise(r => setTimeout(r, 20));

    const badge = document.getElementById('friendRequestsBadge');
    const navBtn = document.getElementById('friendRequestsNavBtn');
    assert(badge.style.display === 'inline-flex' && badge.textContent === '2', 'Navbar badge shows unread like notification count');

    navBtn.click();
    await new Promise(r => setTimeout(r, 30));
    const body = document.getElementById('friendRequestsModalBody');
    const items = body.querySelectorAll('.notification-like-item');
    assert(items.length === 3, 'Modal renders all 3 like notifications');
    assert(items[0].classList.contains('unread') && !items[2].classList.contains('unread'),
      'Unread and read notifications are visually distinguishable');
    assert(items[0].dataset.hash === `#reading/${poem.id}`, 'Poetry notification routes to #reading/:id');
    assert(items[1].dataset.hash === `#story/${story.id}/continuation/${continuation.id}`, 'Continuation notification routes to #story/:storyId/continuation/:endingId');
    assert(items[2].dataset.hash === `#couplet/${couplet.id}`, 'Couplet notification routes to #couplet/:id');

    // Click continuation notification -> closes modal and navigates to continuation hash
    items[1].click();
    assert(!document.getElementById('friendRequestsModal').classList.contains('open'), 'Clicking notification closes modal');
    assert(dom.window.location.hash === `#story/${story.id}/continuation/${continuation.id}`, 'Clicking notification navigates to target hash');

    // Restore real fetch before backend deletion cleanup checks
    global.fetch = origFetch;

    // 6. Deletion cleanup removes associated notifications
    await req(`${BASE}/api/writings/${poem.id}`, { method: 'DELETE', headers: auth(alice.token) });
    await req(`${BASE}/api/stories/${story.id}`, { method: 'DELETE', headers: auth(alice.token) });

    const afterDeleteAlice = await fetch(`${BASE}/api/notifications`, { headers: auth(alice.token) }).then(r => r.json());
    const afterDeleteCarol = await fetch(`${BASE}/api/notifications`, { headers: auth(carol.token) }).then(r => r.json());
    assert(!afterDeleteAlice.notifications.some(n =>
      (n.content_type === 'writing' && n.content_id === poem.id) ||
      (n.content_type === 'story' && n.content_id === story.id)
    ), 'Deleting poem and story cleans up their notifications');
    assert(afterDeleteCarol.notifications.length === 0,
      'Deleting parent unfinished story cleans up child continuation notifications');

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
