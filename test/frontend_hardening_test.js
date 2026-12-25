import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import * as csstree from 'css-tree';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

function loadHtmlAndSetupDom() {
  const html = fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8');
  const dom = new JSDOM(html, {
    url: 'http://localhost:5000/#home',
    pretendToBeVisual: true,
    beforeParse(win) {
      win.scrollTo = () => {};
      win.requestAnimationFrame = (cb) => setTimeout(cb, 0);
      win.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {} });
    }
  });

  const { window } = dom;
  globalThis.window = window;
  globalThis.document = window.document;
  globalThis.localStorage = window.localStorage;
  globalThis.HTMLElement = window.HTMLElement;
  globalThis.Event = window.Event;
  globalThis.CustomEvent = window.CustomEvent;
  globalThis.HashChangeEvent = window.HashChangeEvent;
  Object.defineProperty(globalThis, 'navigator', {
    value: window.navigator,
    configurable: true,
    writable: true
  });

  if (!window.Element.prototype.animate) {
    window.Element.prototype.animate = () => ({ finished: Promise.resolve(), cancel() {} });
  }

  return dom;
}

function makeJsonResponse(status, data) {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: String(status),
    headers: { get: (name) => (name.toLowerCase() === 'content-type' ? 'application/json' : '') },
    async text() {
      return JSON.stringify(data);
    },
    async json() {
      return data;
    }
  };
}

function makeTextResponse(status, text, contentType = 'text/html') {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: String(status),
    headers: { get: (name) => (name.toLowerCase() === 'content-type' ? contentType : '') },
    async text() {
      return text;
    },
    async json() {
      throw new SyntaxError('Unexpected token < in JSON');
    }
  };
}

async function run() {
  let passed = 0;
  let failed = 0;

  async function check(name, fn) {
    try {
      await fn();
      console.log(`  PASS: ${name}`);
      passed++;
    } catch (err) {
      console.error(`  FAIL: ${name}\n   -> ${err.stack || err.message}`);
      failed++;
    }
  }

  console.log('=== Unfinished Stories Frontend Hardening & Mobile CSS Tests ===\n');

  const dom = loadHtmlAndSetupDom();

  const defaultFetchHandler = async (url) => {
    const u = String(url);
    if (u.endsWith('/auth/me')) {
      return makeJsonResponse(200, {
        success: true,
        user: { id: 1, username: 'jane doe', email: 'jane@example.com', bio: 'Author' }
      });
    }
    if (u.includes('/discover')) {
      return makeJsonResponse(200, {
        recentWritings: [
          {
            id: 10,
            title: 'Glass Harbor',
            content: 'Paragraph one.\n\nParagraph two.',
            writing_type: 'story',
            is_unfinished: 0,
            author_username: 'jane doe',
            created_at: '2026-01-01T00:00:00Z'
          }
        ],
        popularPoems: [],
        unfinishedStories: [
          {
            id: 20,
            title: 'The Halted Clock',
            content: 'Ticking stopped at midnight.\n\nOnly the pendulum remembered.',
            writing_type: 'unfinished',
            is_unfinished: 1,
            author_username: 'clockmaker',
            endings_count: 0,
            created_at: '2026-01-02T00:00:00Z'
          }
        ],
        writers: [
          { id: 1, username: 'jane doe', bio: 'Author', writing_count: 2 }
        ]
      });
    }
    return makeJsonResponse(200, { success: true, stories: [], writings: [] });
  };

  let fetchHandler = defaultFetchHandler;
  globalThis.fetch = (url, options) => fetchHandler(url, options);
  dom.window.fetch = globalThis.fetch;

  async function withFetch(mockFn, fn) {
    const prev = fetchHandler;
    fetchHandler = mockFn;
    try {
      return await fn();
    } finally {
      fetchHandler = prev;
    }
  }

  const { API } = await import('../public/js/api.js');
  const { openUnfinishedStoryReader } = await import('../public/js/reader.js');
  await import('../public/js/app.js');

  // ---------------------------------------------------------------------------
  // 1. HTML & Phase 3 Static Fixes
  // ---------------------------------------------------------------------------
  await check('HTML has no badge-poem, components use badge-poetry, accessible menu button, and no inline openWriteModal onclicks', async () => {
    const html = fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8');
    const componentsJs = fs.readFileSync(path.join(ROOT, 'public', 'js', 'components.js'), 'utf8');
    assert.ok(!html.includes('badge-poem'), 'badge-poem class should not remain');
    assert.ok(componentsJs.includes('badge-poetry'), 'badge-poetry class should exist in components.js');
    assert.ok(!html.includes('onclick="window.openWriteModal'), 'inline onclick openWriteModal should be removed');

    const menuBtn = document.getElementById('mobileMenuBtn');
    assert.equal(menuBtn.getAttribute('aria-expanded'), 'false');
    assert.equal(menuBtn.getAttribute('aria-controls'), 'navLinks');
  });

  // ---------------------------------------------------------------------------
  // 2. API Error Handling & 401 Token Cleanup
  // ---------------------------------------------------------------------------
  await check('API.getDiscover throws meaningful error on HTTP 500 JSON failure instead of returning empty arrays', async () => {
    await withFetch(
      async () => makeJsonResponse(500, { success: false, message: 'Database connection lost' }),
      async () => {
        await assert.rejects(() => API.getDiscover(), /Database connection lost/);
      }
    );
  });

  await check('API.getStories handles HTML 502 error body cleanly without SyntaxError', async () => {
    await withFetch(
      async () => makeTextResponse(502, '<html><body>Bad Gateway</body></html>', 'text/html'),
      async () => {
        await assert.rejects(
          () => API.getStories(),
          (err) => !(err instanceof SyntaxError) && /502|unexpected/i.test(err.message)
        );
      }
    );
  });

  await check('API.getUserProfile returns null on 404 but throws on 500', async () => {
    await withFetch(
      async () => makeJsonResponse(404, { success: false, message: 'Not found' }),
      async () => {
        const notFound = await API.getUserProfile('missing_user');
        assert.equal(notFound, null);
      }
    );

    await withFetch(
      async () => makeJsonResponse(500, { success: false, message: 'Server crashed' }),
      async () => {
        await assert.rejects(() => API.getUserProfile('someone'), /Server crashed/);
      }
    );
  });

  await check('API.login handles malformed non-JSON response safely', async () => {
    await withFetch(
      async () => makeTextResponse(503, 'Service Unavailable', 'text/plain'),
      async () => {
        const res = await API.login('a@b.com', 'pass');
        assert.equal(res.success, false);
        assert.equal(res.status, 503);
        assert.ok(res.message.length > 0);
      }
    );
  });

  await check('API.getMe clears invalid/expired token from localStorage on 401', async () => {
    localStorage.setItem('token', 'expired.jwt.token');
    await withFetch(
      async () => makeJsonResponse(401, { success: false, message: 'Token expired' }),
      async () => {
        const me = await API.getMe();
        assert.equal(me, null);
        assert.equal(localStorage.getItem('token'), null);
      }
    );
  });

  await check('API.getFriendshipStatus clears token on 401 and does not crash on 500 HTML', async () => {
    localStorage.setItem('token', 'bad.token');
    await withFetch(
      async () => makeJsonResponse(401, { success: false, message: 'Unauthorized' }),
      async () => {
        const status401 = await API.getFriendshipStatus(5);
        assert.equal(status401.status, 'none');
        assert.equal(localStorage.getItem('token'), null);
      }
    );

    localStorage.setItem('token', 'valid.token');
    await withFetch(
      async () => makeTextResponse(500, '<html>Error</html>'),
      async () => {
        const status500 = await API.getFriendshipStatus(5);
        assert.equal(status500.status, 'none');
      }
    );
  });

  // ---------------------------------------------------------------------------
  // 3. Boot SPA, Auth URL Encoding, Error States & Listener Deduplication
  // ---------------------------------------------------------------------------
  localStorage.setItem('token', 'valid.test.token');
  document.dispatchEvent(new dom.window.Event('DOMContentLoaded'));
  await new Promise((r) => setTimeout(r, 100));

  await check('Navbar encodes special characters in logged-in username profile hash', async () => {
    const userBtn = document.getElementById('userMenuBtn');
    assert.ok(userBtn, 'Expected #userMenuBtn in navbar');
    userBtn.click();
    assert.equal(window.location.hash, '#writer/jane%20doe');
  });

  await check('Home shelves show error state and retry action across all 4 shelves when discover fails', async () => {
    await withFetch(
      async (u) => {
        if (String(u).includes('/discover')) {
          return makeJsonResponse(500, { success: false, message: 'Catalog outage' });
        }
        return makeJsonResponse(200, { success: true });
      },
      async () => {
        const retryHomeBtn = document.createElement('button');
        retryHomeBtn.setAttribute('data-action', 'retry-home');
        document.getElementById('shortStoriesList').appendChild(retryHomeBtn);
        retryHomeBtn.click();
        await new Promise((r) => setTimeout(r, 60));

        for (const gridId of ['shortStoriesList', 'poetryList', 'unfinishedStoriesList', 'writersList']) {
          const grid = document.getElementById(gridId);
          assert.ok(grid.querySelector('.error-state'), `${gridId} should display .error-state on discover error`);
          assert.ok(grid.querySelector('[data-action="retry-home"]'), `${gridId} should include retry button`);
        }
      }
    );
  });

  await check('Repeated visits to Prose/Poetry/Unfinished do not duplicate write button modal triggers', async () => {
    const writeModal = document.getElementById('writeModal');
    let openAdds = 0;
    const origAdd = writeModal.classList.add.bind(writeModal.classList);
    writeModal.classList.add = (...tokens) => {
      if (tokens.includes('open')) openAdds++;
      return origAdd(...tokens);
    };

    try {
      await withFetch(
        async () => makeJsonResponse(200, { success: true, writings: [], stories: [] }),
        async () => {
          for (const hash of ['#prose', '#home', '#prose', '#poetry', '#home', '#poetry', '#unfinished', '#home', '#unfinished']) {
            window.location.hash = hash;
            await new Promise((r) => setTimeout(r, 25));
          }

          openAdds = 0;
          const closeWriteBtn = writeModal.querySelector('.modal-close-btn');
          for (const btnId of ['storiesWriteBtn', 'poetryWriteBtn', 'unfinishedWriteBtn', 'newUnfinishedQuickBtn']) {
            document.getElementById(btnId).click();
            closeWriteBtn.click();
          }

          assert.equal(openAdds, 4, `Expected exactly 4 modal opens across 4 button clicks, got ${openAdds}`);
        }
      );
    } finally {
      writeModal.classList.add = origAdd;
    }
  });

  // ---------------------------------------------------------------------------
  // 4. Reader: Immediate Continuation Count Refresh & Clipboard Rejection Safety
  // ---------------------------------------------------------------------------
  await check('Reader updates continuation count immediately on Page 1 after submitting ending, and handles clipboard errors', async () => {
    const endingsStore = [];
    await withFetch(
      async (url, options = {}) => {
        const u = String(url);
        if (u.endsWith('/stories/20/endings') && options.method === 'POST') {
          const created = {
            id: 501,
            content: 'Then the hands spun backward into morning.',
            author_username: 'jane doe',
            created_at: '2026-01-03T00:00:00Z'
          };
          endingsStore.push(created);
          return makeJsonResponse(201, { success: true, ending: created });
        }
        if (u.endsWith('/stories/20/endings')) {
          return makeJsonResponse(200, { success: true, endings: endingsStore });
        }
        if (u.endsWith('/stories/20')) {
          return makeJsonResponse(200, {
            story: {
              id: 20,
              title: 'The Halted Clock',
              content: 'Ticking stopped at midnight.\n\nOnly the pendulum remembered.',
              writing_type: 'unfinished',
              is_unfinished: true,
              author_id: 2,
              author_username: 'clockmaker',
              endings_count: endingsStore.length
            },
            endings: endingsStore
          });
        }
        return makeJsonResponse(200, { success: true });
      },
      async () => {
        await openUnfinishedStoryReader(20);
        await new Promise((r) => setTimeout(r, 40));

        let countEl = document.querySelector('#bookActivePage .book-continuation-count');
        assert.ok(countEl && countEl.textContent.includes('0 continuations'), `Expected "0 continuations", got "${countEl?.textContent}"`);

        const backLink = document.getElementById('readerBackLink');
        assert.equal(backLink.getAttribute('href'), '#unfinished');

        Object.defineProperty(window.navigator, 'clipboard', {
          value: { writeText: () => Promise.reject(new Error('Clipboard denied')) },
          configurable: true
        });
        document.getElementById('readerShareWorkBtn').click();
        await new Promise((r) => setTimeout(r, 30));
        const toastsText = document.getElementById('toastContainer').textContent;
        assert.ok(/could not copy/i.test(toastsText), `Expected clipboard failure toast, got: ${toastsText}`);

        const textarea = document.getElementById('continuationTextInput');
        assert.ok(textarea, 'Expected #continuationTextInput');
        textarea.value = 'Then the hands spun backward into morning.';
        const form = document.getElementById('continuationForm');
        form.dispatchEvent(new dom.window.Event('submit', { cancelable: true, bubbles: true }));
        await new Promise((r) => setTimeout(r, 50));

        countEl = document.querySelector('#bookActivePage .book-continuation-count');
        assert.ok(countEl && countEl.textContent.includes('1 continuation'), `Expected updated "1 continuation", got "${countEl?.textContent}"`);
      }
    );
  });

  // ---------------------------------------------------------------------------
  // 5. Profile Page: updateFriendshipBar preserves listeners & shows retry on 500
  // ---------------------------------------------------------------------------
  await check('Profile distinguishes 500 error from 404 and updateFriendshipBar does not duplicate tab listeners', async () => {
    await withFetch(
      async (url) => {
        if (String(url).includes('/users/alice')) {
          return makeJsonResponse(500, { success: false, message: 'Profile DB error' });
        }
        return makeJsonResponse(200, { success: true });
      },
      async () => {
        window.location.hash = '#writer/alice';
        await new Promise((r) => setTimeout(r, 60));
        assert.ok(document.querySelector('#profilePageContent .error-state'), '500 profile error should show error state');
        assert.ok(/could not open writer's study/i.test(document.getElementById('profilePageContent').textContent), 'Should not falsely claim writer does not exist on 500');
      }
    );

    await withFetch(
      async (url, options = {}) => {
        const u = String(url);
        if (u.includes('/users/alice')) {
          return makeJsonResponse(200, {
            profile: {
              id: 9,
              username: 'alice',
              bio: 'Novelist',
              created_at: '2026-01-01T00:00:00Z',
              stories: [],
              poems: [],
              unfinishedStories: [],
              endings: [],
              friends_count: 1
            }
          });
        }
        if (u.includes('/friends/status/9')) {
          return makeJsonResponse(200, { status: 'none', is_friend: false });
        }
        if (u.includes('/friends/request/9') && options.method === 'POST') {
          return makeJsonResponse(200, { success: true, message: 'Friend request sent!' });
        }
        return makeJsonResponse(200, { success: true });
      },
      async () => {
        window.location.hash = '#home';
        await new Promise((r) => setTimeout(r, 30));
        window.location.hash = '#writer/alice';
        await new Promise((r) => setTimeout(r, 60));

        const addBtn = document.getElementById('sendFriendRequestBtn');
        assert.ok(addBtn, 'Expected #sendFriendRequestBtn on profile');
        addBtn.click();
        await new Promise((r) => setTimeout(r, 60));

        const allTab = document.querySelector('.profile-tab-btn[data-tab="all"]');
        assert.ok(allTab, 'Expected All Works tab button');
        let activeCalls = 0;
        const origTabAdd = allTab.classList.add.bind(allTab.classList);
        allTab.classList.add = (...tokens) => {
          if (tokens.includes('active')) activeCalls++;
          return origTabAdd(...tokens);
        };
        allTab.click();
        assert.equal(activeCalls, 1, `Expected 1 tab listener firing after updateFriendshipBar, got ${activeCalls}`);
      }
    );
  });

  // ---------------------------------------------------------------------------
  // 6. CSS Parsing & Mobile Responsiveness Coverage Verification
  // ---------------------------------------------------------------------------
  await check('All stylesheets parse cleanly and define responsive rules for 320px-768px viewports & reduced motion', async () => {
    const cssDir = path.join(ROOT, 'public', 'css');
    const cssFiles = fs.readdirSync(cssDir).filter((f) => f.endsWith('.css'));
    const combined = {};

    for (const file of cssFiles) {
      const content = fs.readFileSync(path.join(cssDir, file), 'utf8');
      const errors = [];
      csstree.parse(content, {
        onParseError(err) {
          errors.push(`${file}:${err.line}:${err.column} ${err.formattedMessage}`);
        }
      });
      assert.equal(errors.length, 0, `CSS parse errors: ${errors.join('; ')}`);
      combined[file] = content;
    }

    assert.ok(!combined['base.css'].includes('@import url'), 'Redundant Google Fonts @import should be removed from base.css');
    assert.ok(combined['reader.css'].includes('prefers-reduced-motion'), 'prefers-reduced-motion support must be preserved');
    assert.ok(combined['navbar.css'].includes('@media (max-width: 640px)') && combined['navbar.css'].includes('@media (max-width: 430px)'), 'navbar.css must handle compact mobile breakpoints');
    assert.ok(combined['navbar.css'].includes('.brand-tag') && combined['navbar.css'].includes('text-overflow: ellipsis'), 'navbar.css must prevent 320px header overflow');
    assert.ok(combined['views.css'].includes('@media (max-width: 768px)') && combined['views.css'].includes('grid-template-columns: 1fr'), 'views.css must collapse 340px grids to 1fr on mobile');
    assert.ok(combined['profile.css'].includes('@media (max-width: 768px)') && combined['profile.css'].includes('.friends-grid'), 'profile.css must collapse profile/friends grids to 1fr on mobile');
    assert.ok(combined['modals.css'].includes('94dvh') && combined['modals.css'].includes('96dvh'), 'modals.css must constrain dialogs with dvh on short/mobile screens');
    assert.ok(combined['reader.css'].includes('@media (max-width: 560px)') && combined['reader.css'].includes('white-space: normal'), 'reader.css must allow stopping-text wrapping and responsive nav on narrow screens');
    assert.ok(combined['hero.css'].includes('@media (max-width: 640px)') && combined['hero.css'].includes('flex-wrap: wrap'), 'hero.css must adapt padding and wrap community pulse & actions on phones');
  });

  console.log(`\nSummary: ${passed} passed, ${failed} failed.`);
  if (failed > 0) process.exit(1);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
