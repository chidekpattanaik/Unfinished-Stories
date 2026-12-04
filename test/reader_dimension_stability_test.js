/**
 * Regression Suite: Reading Page Dimension Stability During Page Turns
 * Verifies horizontal (prose/poetry/story) and vertical (ending) readers
 * maintain constant width and height before, during, and after turns.
 */

const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { JSDOM } = require('jsdom');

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

async function runTests() {
  console.log('\n╔═════════════════════════════════════════════════════════════╗');
  console.log('║   Reader Dimension Stability Regression Suite               ║');
  console.log('╚═════════════════════════════════════════════════════════════╝');

  const html = fs.readFileSync(path.resolve(__dirname, '../public/index.html'), 'utf8');
  const dom = new JSDOM(html, {
    url: 'http://localhost:5000/#reading/101',
    pretendToBeVisual: true
  });

  global.window = dom.window;
  global.document = dom.window.document;
  global.localStorage = dom.window.localStorage;
  global.HTMLElement = dom.window.HTMLElement;
  global.CustomEvent = dom.window.CustomEvent;
  global.HashChangeEvent = dom.window.HashChangeEvent;
  global.KeyboardEvent = dom.window.KeyboardEvent;

  dom.window.scrollTo = () => {};
  dom.window.matchMedia = () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} });
  dom.window.requestAnimationFrame = () => 1;
  dom.window.cancelAnimationFrame = () => {};

  // Mock layout dimensions: probe headers/bodies report realistic varying heights per page
  const origAppend = dom.window.HTMLElement.prototype.appendChild;
  Object.defineProperty(dom.window.HTMLElement.prototype, 'clientWidth', {
    configurable: true,
    get() {
      if (this.id === 'bookActivePage' || this.classList?.contains('book-page')) return 760;
      return 700;
    }
  });
  Object.defineProperty(dom.window.HTMLElement.prototype, 'offsetWidth', {
    configurable: true,
    get() {
      if (this.id === 'bookActivePage' || this.id === 'bookReaderStand' || this.classList?.contains('book-page')) return 760;
      return 700;
    }
  });
  Object.defineProperty(dom.window.HTMLElement.prototype, 'offsetHeight', {
    configurable: true,
    get() {
      if (this.id === 'bookActivePage' || this.classList?.contains('book-page')) {
        const stand = document.getElementById('bookReaderStand');
        const locked = parseFloat(this.style?.minHeight || stand?.style?.getPropertyValue('--book-page-height') || '0');
        const contentLen = (this.textContent || '').length;
        const natural = 420 + Math.min(340, Math.round(contentLen / 3));
        return Math.max(locked || 660, natural);
      }
      if (this.tagName === 'HEADER') return 95;
      if (this.tagName === 'MAIN') return Math.max(120, Math.round((this.textContent || '').length / 3));
      return 48;
    }
  });
  dom.window.HTMLElement.prototype.getBoundingClientRect = function () {
    return {
      width: this.offsetWidth || 760,
      height: this.offsetHeight || 680,
      top: 0,
      left: 0,
      right: this.offsetWidth || 760,
      bottom: this.offsetHeight || 680
    };
  };

  const proseStory = Array.from({ length: 18 }, (_, i) =>
    `Paragraph ${i + 1} of the literary prose story explores memory, lantern light, and quiet ink across the pages.`
  ).join('\n\n');

  const longEnding = Array.from({ length: 10 }, (_, i) =>
    `Ending paragraph ${i + 1} continues the unfinished tale with measured cadence and atmospheric stillness.`
  ).join('\n\n');

  global.fetch = async (url) => {
    const u = String(url);
    if (u.includes('/api/writings/101')) {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          success: true,
          writing: { id: 101, type: 'short_story', title: 'Lanterns', content: proseStory, author_username: 'alice_dim', likes_count: 2, liked_by_me: false, created_at: '2026-12-01T00:00:00Z' }
        })
      };
    }
    if (u.includes('/api/stories/202/endings')) {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          success: true,
          endings: [{ id: 303, story_id: 202, author_username: 'bob_dim', content: longEnding, likes_count: 1, liked_by_me: false, created_at: '2026-12-01T00:00:00Z' }]
        })
      };
    }
    if (u.includes('/api/stories/202')) {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          success: true,
          story: { id: 202, title: 'Tie', content: proseStory, author_username: 'alice_dim', likes_count: 1, liked_by_me: false, created_at: '2026-12-01T00:00:00Z' }
        })
      };
    }
    return { ok: true, status: 200, text: async () => JSON.stringify({ success: true }) };
  };

  const routerMod = await import(pathToFileURL(path.resolve(__dirname, '../public/js/router.js')).href);
  const readerMod = await import(pathToFileURL(path.resolve(__dirname, '../public/js/reader.js')).href);

  // 1. Horizontal Reader Dimension Stability (Light & Dark)
  routerMod.switchView('readingView');
  await readerMod.openBookReader(101);

  const stand = document.getElementById('bookReaderStand');
  const page = document.getElementById('bookActivePage');
  const uniformProp = stand.style.getPropertyValue('--book-page-height');
  assert(Boolean(uniformProp) && parseInt(uniformProp, 10) >= 660,
    `Horizontal reader sets uniform --book-page-height (${uniformProp})`);

  // Forward turn: check locked dimensions during turn
  document.getElementById('bookSideNextBtn').click();
  const topLeafNext = stand.querySelector('.book-curl-top-leaf');
  const svgNext = stand.querySelector('.book-curl-svg-overlay');
  assert(Boolean(topLeafNext) && Boolean(svgNext), 'Forward horizontal turn mounts top leaf and SVG overlay');
  assert(
    topLeafNext.style.width === '760px' &&
    svgNext.style.width === '760px' &&
    page.style.width === '760px' &&
    page.style.minHeight === stand.style.minHeight &&
    topLeafNext.style.height === stand.style.minHeight,
    'Forward horizontal turn locks page, stand, top leaf, and SVG to identical dimensions'
  );

  // Backward turn: check locked dimensions + underlay during turn
  document.getElementById('bookSidePrevBtn').click();
  const topLeafPrev = stand.querySelector('.book-curl-top-leaf');
  const underlayPrev = stand.querySelector('.book-underlay-old');
  assert(Boolean(topLeafPrev) && Boolean(underlayPrev), 'Backward horizontal turn mounts top leaf and underlay');
  assert(
    topLeafPrev.style.width === '760px' &&
    underlayPrev.style.width === '760px' &&
    topLeafPrev.style.height === underlayPrev.style.height &&
    page.style.minHeight === stand.style.minHeight,
    'Backward horizontal turn locks page, underlay, and top leaf to identical dimensions'
  );

  // Dark theme preserves identical dimension locking
  readerMod.setReaderTheme('dark');
  document.getElementById('bookSideNextBtn').click();
  const darkTopLeaf = stand.querySelector('.book-curl-top-leaf');
  assert(darkTopLeaf?.style.width === '760px' && page.style.minHeight === stand.style.minHeight,
    'Dark theme forward turn preserves identical locked page dimensions');

  // Wait for cleanup timer to finish and confirm clean release
  await new Promise(r => setTimeout(r, 820));
  assert(
    stand.querySelectorAll('.book-curl-top-leaf, .book-curl-svg-overlay, .book-underlay-old').length === 0 &&
    page.style.width === '' &&
    page.style.minHeight === '',
    'Turn cleanup removes overlays and releases inline lock cleanly'
  );

  // 2. Vertical Ending Reader Dimension Stability
  await readerMod.openUnfinishedStoryReader(202, 303);
  const endingStand = document.getElementById('bookReaderStand');
  const endingPage = document.getElementById('bookActivePage');
  const endingProp = endingStand.style.getPropertyValue('--book-page-height');
  assert(Boolean(endingProp) && parseInt(endingProp, 10) >= 520,
    `Vertical ending reader sets uniform --book-page-height (${endingProp})`);

  document.getElementById('endingNextPageBtn').click();
  const vTopLeaf = endingStand.querySelector('.book-curl-top-leaf');
  const vSvg = endingStand.querySelector('.book-curl-svg-overlay');
  assert(
    Boolean(vTopLeaf) && Boolean(vSvg) &&
    vTopLeaf.style.width === '760px' &&
    vSvg.style.width === '760px' &&
    endingPage.style.minHeight === endingStand.style.minHeight,
    'Vertical ending turn locks page, stand, top leaf, and SVG to identical dimensions'
  );

  await new Promise(r => setTimeout(r, 700));
  assert(
    endingStand.querySelectorAll('.book-curl-top-leaf, .book-curl-svg-overlay').length === 0 &&
    endingPage.style.minHeight === '',
    'Vertical ending turn cleanup removes overlays cleanly'
  );

  console.log('\n╔═════════════════════════════════════════════════════════════╗');
  console.log(`║  Results: ${passed} passed, ${failed} failed / ${passed + failed} total`);
  console.log('╚═════════════════════════════════════════════════════════════╝');
  if (failed > 0) process.exitCode = 1;
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
