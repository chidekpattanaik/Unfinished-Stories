const assert = require('assert');
const fs = require('fs');
const path = require('path');
const http = require('http');
const { execFileSync } = require('child_process');
const { pathToFileURL } = require('url');
const csstree = require('css-tree');

const TEST_DB = path.resolve(__dirname, 'friend_requests_notification_test.sqlite');
if (fs.existsSync(TEST_DB)) {
  fs.unlinkSync(TEST_DB);
}

process.env.DB_PATH = TEST_DB;
process.env.DB_CLIENT = 'sqlite';
process.env.JWT_SECRET = 'friend_notif_test_secret_2026';
process.env.NODE_ENV = 'test';

const app = require('../src/app');
const { initializeDatabase, closeDatabase } = require('../src/config/database');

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
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;
    const baseUrl = `http://127.0.0.1:${port}/api`;

    console.log('\n--- 1. Testing Backend Authorization & Incoming Requests State ---');
    const alice = await apiJson(baseUrl, '/auth/register', {
      method: 'POST',
      body: { username: 'alice_notif', email: 'alice_notif@example.com', password: 'Password123!' }
    });
    const bob = await apiJson(baseUrl, '/auth/register', {
      method: 'POST',
      body: { username: 'bob_notif', email: 'bob_notif@example.com', password: 'Password123!' }
    });
    const clara = await apiJson(baseUrl, '/auth/register', {
      method: 'POST',
      body: { username: 'clara_notif', email: 'clara_notif@example.com', password: 'Password123!' }
    });

    check(alice.status === 201 && bob.status === 201 && clara.status === 201, 'Registered Alice, Bob, and Clara');

    // Unauthenticated request check
    const unauthReq = await apiJson(baseUrl, '/friends/requests');
    check(unauthReq.status === 401, 'Unauthenticated GET /api/friends/requests rejected (401)');

    // Alice & Clara send friend requests to Bob
    const sendAB = await apiJson(baseUrl, `/friends/request/${bob.data.user.id}`, {
      method: 'POST',
      token: alice.data.token
    });
    const sendCB = await apiJson(baseUrl, `/friends/request/${bob.data.user.id}`, {
      method: 'POST',
      token: clara.data.token
    });
    check(sendAB.status === 201 && sendCB.status === 201, 'Incoming friend requests created for Bob');

    // Sender (Alice) & unrelated user cannot view Bob's incoming requests as theirs
    const aliceReqs = await apiJson(baseUrl, '/friends/requests', { token: alice.data.token });
    check(
      aliceReqs.status === 200 && aliceReqs.data.received_count === 0 && aliceReqs.data.sent_count === 1,
      'Alice sees only her sent request, not Bob incoming list'
    );

    // Non-recipient cannot accept or reject Bob's incoming request
    const forbiddenAccept = await apiJson(baseUrl, `/friends/requests/${sendAB.data.friendship.id}/accept`, {
      method: 'POST',
      token: clara.data.token
    });
    const forbiddenReject = await apiJson(baseUrl, `/friends/requests/${sendAB.data.friendship.id}/reject`, {
      method: 'POST',
      token: alice.data.token
    });
    check(forbiddenAccept.status === 403 && forbiddenReject.status === 403, 'Only addressee can accept or decline incoming requests (403)');

    // Bob sees 2 pending requests cleanly
    const bobReqsBefore = await apiJson(baseUrl, '/friends/requests', { token: bob.data.token });
    check(
      bobReqsBefore.status === 200 &&
      bobReqsBefore.data.received_count === 2 &&
      bobReqsBefore.data.received.some(r => r.requester_username === 'alice_notif') &&
      bobReqsBefore.data.received.some(r => r.requester_username === 'clara_notif'),
      'Bob receives accurate incoming count (2) with sender usernames'
    );

    // Bob accepts Alice & rejects Clara -> count drops to 0
    const accAB = await apiJson(baseUrl, `/friends/requests/${sendAB.data.friendship.id}/accept`, {
      method: 'POST',
      token: bob.data.token
    });
    const rejCB = await apiJson(baseUrl, `/friends/requests/${sendCB.data.friendship.id}/reject`, {
      method: 'POST',
      token: bob.data.token
    });
    const bobReqsAfter = await apiJson(baseUrl, '/friends/requests', { token: bob.data.token });
    const bobFriends = await apiJson(baseUrl, '/friends', { token: bob.data.token });
    check(
      accAB.status === 200 &&
      rejCB.status === 200 &&
      bobReqsAfter.data.received_count === 0 &&
      bobFriends.data.friends.length === 1 &&
      bobFriends.data.friends[0].username === 'alice_notif',
      'Accept/Decline updates pending count to 0 and creates only accepted friendship'
    );

    console.log('\n--- 2. Testing CSS Themes & Mobile Layout Rules ---');
    const rootDir = path.resolve(__dirname, '..');
    for (const cssFile of ['public/css/navbar.css', 'public/css/modals.css']) {
      const cssText = fs.readFileSync(path.join(rootDir, cssFile), 'utf8');
      csstree.parse(cssText);
    }
    const navbarCss = fs.readFileSync(path.join(rootDir, 'public/css/navbar.css'), 'utf8');
    const modalsCss = fs.readFileSync(path.join(rootDir, 'public/css/modals.css'), 'utf8');
    check(
      navbarCss.includes('.nav-requests-btn') &&
      navbarCss.includes('.nav-requests-badge') &&
      navbarCss.includes('@media (max-width: 640px)') &&
      navbarCss.includes('@media (max-width: 430px)'),
      'navbar.css styles notification indicator, badge, and responsive mobile rules cleanly'
    );
    check(
      modalsCss.includes('.friend-request-modal-item') &&
      modalsCss.includes('.friend-requests-empty') &&
      modalsCss.includes('flex-direction: column'),
      'modals.css styles incoming requests list, empty state, and mobile stacking cleanly'
    );

    console.log('\n--- 3. Testing Frontend Notification Badge, Requests Modal & Empty State ---');
    const indexPath = path.join(rootDir, 'public/index.html');
    const authUrl = pathToFileURL(path.join(rootDir, 'public/js/auth.js')).href;
    const themeUrl = pathToFileURL(path.join(rootDir, 'public/js/theme.js')).href;

    const uiScript = `
      import assert from 'node:assert/strict';
      import fs from 'node:fs';
      import { JSDOM } from 'jsdom';

      const html = fs.readFileSync(${JSON.stringify(indexPath)}, 'utf8');
      const dom = new JSDOM(html, { url: 'http://localhost:5000/#home' });
      globalThis.window = dom.window;
      globalThis.document = dom.window.document;
      globalThis.localStorage = dom.window.localStorage;
      globalThis.CustomEvent = dom.window.CustomEvent;
      globalThis.HTMLElement = dom.window.HTMLElement;

      let serverRequests = [
        { request_id: 101, requester_id: 2, requester_username: 'alice_pen', requester_bio: 'Writes twilight tales.' },
        { request_id: 102, requester_id: 3, requester_username: 'clara_ink', requester_bio: '' }
      ];
      const apiCalls = { accept: 0, reject: 0 };
      let currentToken = 'bob_jwt';
      localStorage.setItem('token', currentToken);

      globalThis.fetch = async (url, options = {}) => {
        const u = String(url);
        if (u.endsWith('/api/auth/me')) {
          return { ok: true, status: 200, text: async () => JSON.stringify({ success: true, user: { id: 1, username: 'bob_reader', email: 'bob@example.com' } }) };
        }
        if (u.endsWith('/api/auth/config')) {
          return { ok: true, status: 200, text: async () => JSON.stringify({ success: true, googleEnabled: false, googleClientId: null }) };
        }
        if (u.endsWith('/api/friends/requests')) {
          return {
            ok: true, status: 200,
            text: async () => JSON.stringify({ success: true, received_count: serverRequests.length, sent_count: 0, received: serverRequests, sent: [] })
          };
        }
        const accMatch = u.match(/\\/api\\/friends\\/requests\\/(\\d+)\\/accept$/);
        if (accMatch && options.method === 'POST') {
          apiCalls.accept++;
          const id = Number(accMatch[1]);
          serverRequests = serverRequests.filter(r => r.request_id !== id);
          return { ok: true, status: 200, text: async () => JSON.stringify({ success: true }) };
        }
        const rejMatch = u.match(/\\/api\\/friends\\/requests\\/(\\d+)\\/reject$/);
        if (rejMatch && options.method === 'POST') {
          apiCalls.reject++;
          const id = Number(rejMatch[1]);
          serverRequests = serverRequests.filter(r => r.request_id !== id);
          return { ok: true, status: 200, text: async () => JSON.stringify({ success: true }) };
        }
        return { ok: false, status: 404, text: async () => '{}' };
      };

      const { applyTheme } = await import(${JSON.stringify(themeUrl)});
      const { initAuth, clearAuthenticatedSession } = await import(${JSON.stringify(authUrl)});

      applyTheme('dark');
      await initAuth();
      await new Promise(r => setTimeout(r, 30));

      const navBtn = document.getElementById('friendRequestsNavBtn');
      const badge = document.getElementById('friendRequestsBadge');
      assert.ok(navBtn, 'Expected notification button in authenticated navbar');
      assert.equal(badge.style.display, 'inline-flex', 'Badge visible when requests > 0');
      assert.equal(badge.textContent, '2', 'Badge displays exact pending count 2');
      assert.ok(navBtn.classList.contains('has-pending'));

      // Click indicator -> opens Friend Requests modal with senders and actions
      navBtn.click();
      await new Promise(r => setTimeout(r, 30));
      const modal = document.getElementById('friendRequestsModal');
      const body = document.getElementById('friendRequestsModalBody');
      assert.ok(modal.classList.contains('open'), 'Clicking notification opens requests modal');
      assert.match(body.textContent, /@alice_pen/);
      assert.match(body.textContent, /Writes twilight tales/);
      assert.match(body.textContent, /@clara_ink/);

      // Accept Alice -> badge updates immediately from 2 to 1 without page reload
      const acceptAliceBtn = body.querySelector('[data-action="nav-accept-request"][data-id="101"]');
      acceptAliceBtn.click();
      // Rapid second click should not duplicate API call
      acceptAliceBtn.click();
      await new Promise(r => setTimeout(r, 30));
      assert.equal(apiCalls.accept, 1, 'Double click prevented');
      assert.equal(badge.textContent, '1', 'Badge decrements immediately to 1');
      assert.equal(body.querySelectorAll('.friend-request-modal-item').length, 1);

      // Decline Clara -> badge hides and empty state displays immediately
      const rejectClaraBtn = body.querySelector('[data-action="nav-reject-request"][data-id="102"]');
      rejectClaraBtn.click();
      await new Promise(r => setTimeout(r, 30));
      assert.equal(apiCalls.reject, 1);
      assert.equal(badge.style.display, 'none', 'Badge hides when 0 pending requests remain');
      assert.equal(navBtn.classList.contains('has-pending'), false);
      assert.match(body.textContent, /No pending friend requests/);

      // Switch to light theme cleanly & sign out removes notification indicator
      applyTheme('light');
      assert.equal(document.documentElement.getAttribute('data-theme'), 'light');
      clearAuthenticatedSession();
      assert.equal(document.getElementById('friendRequestsNavBtn'), null, 'Notification button hidden when signed out');
      assert.equal(modal.classList.contains('open'), false, 'Requests modal closes on sign out');
      console.log('FRONTEND_FRIEND_NOTIF_OK');
    `;

    const uiOut = execFileSync(process.execPath, ['--input-type=module', '-e', uiScript], {
      cwd: rootDir,
      encoding: 'utf8'
    });
    check(uiOut.includes('FRONTEND_FRIEND_NOTIF_OK'), 'Notification indicator, badge counts, accept/decline live updates, empty state, and theme integration verified');

    console.log(`\nAll ${passed} friend-request notification tests passed!`);
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    await closeDatabase().catch(() => {});
    if (fs.existsSync(TEST_DB)) fs.unlinkSync(TEST_DB);
  }
}

run().catch((err) => {
  console.error('Friend request notification test failed:', err);
  process.exit(1);
});
