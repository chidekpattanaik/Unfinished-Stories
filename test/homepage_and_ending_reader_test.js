/**
 * Regression Suite:
 * 1. Homepage "Explore Stories & Verse" smooth scroll & category shortcuts
 * 2. Compact ending previews, dedicated vertical ending reader, rapid input & reduced motion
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
  console.log('║   Homepage Explore & Ending Vertical Reader Regression      ║');
  console.log('╚═════════════════════════════════════════════════════════════╝');

  const html = fs.readFileSync(path.resolve(__dirname, '../public/index.html'), 'utf8');
  const dom = new JSDOM(html, {
    url: 'http://localhost:5000/#home',
    pretendToBeVisual: true
  });

  global.window = dom.window;
  global.document = dom.window.document;
  global.localStorage = dom.window.localStorage;
  global.HTMLElement = dom.window.HTMLElement;
  global.CustomEvent = dom.window.CustomEvent;
  global.HashChangeEvent = dom.window.HashChangeEvent;
  global.KeyboardEvent = dom.window.KeyboardEvent;

  let scrolledToTop = null;
  let lastScrollIntoViewId = null;
  dom.window.scrollTo = (opts) => {
    scrolledToTop = typeof opts === 'object' ? opts.top : opts;
  };
  dom.window.HTMLElement.prototype.scrollIntoView = function () {
    lastScrollIntoViewId = this.id || this.className;
  };

  let reducedMotion = false;
  dom.window.matchMedia = (q) => ({
    matches: q.includes('prefers-reduced-motion') ? reducedMotion : false,
    addEventListener: () => {},
    removeEventListener: () => {}
  });

  // Give target homepage sections distinct top offsets so scrollTo targetTop can be asserted
  const sectionTops = {
    writingAreasIntro: 520,
    storiesSection: 980,
    poetrySection: 1420,
    coupletsSection: 1860,
    unfinishedSection: 2300,
    writersSection: 2740
  };
  for (const [id, top] of Object.entries(sectionTops)) {
    const el = document.getElementById(id);
    if (el) {
      el.getBoundingClientRect = () => ({ top, bottom: top + 200, left: 0, right: 360, width: 360, height: 200 });
    }
  }

  const longStory = Array.from({ length: 12 }, (_, i) =>
    `Original story paragraph ${i + 1} sets the atmospheric midnight scene in the quiet library.`
  ).join('\n\n');
  const longEnding = Array.from({ length: 10 }, (_, i) =>
    `Ending paragraph ${i + 1} continues the narrative with vivid detail, turning the lantern light across the rain-slicked cobblestones.`
  ).join('\n\n');

  global.fetch = async (url) => {
    const u = String(url);
    if (u.endsWith('/api/discover')) {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          success: true,
          recent_short_stories: [],
          recent_poetry: [],
          recent_couplets: [],
          unfinished_stories: [],
          writers: []
        })
      };
    }
    if (u.includes('/api/writings?type=')) {
      return { ok: true, status: 200, text: async () => JSON.stringify({ success: true, writings: [] }) };
    }
    if (u.includes('/api/stories/901/endings')) {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          success: true,
          endings: [
            { id: 91, story_id: 901, author_username: 'bob_ed', content: longEnding, likes_count: 1, liked_by_me: false, created_at: '2026-12-01T00:00:00Z' }
          ]
        })
      };
    }
    if (u.includes('/api/stories/901')) {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          success: true,
          story: { id: 901, title: 'Tie', content: longStory, author_username: 'alice_ed', likes_count: 0, liked_by_me: false, created_at: '2026-12-01T00:00:00Z' }
        })
      };
    }
    return { ok: true, status: 200, text: async () => JSON.stringify({ success: true }) };
  };

  await import(pathToFileURL(path.resolve(__dirname, '../public/js/app.js')).href);
  const readerMod = await import(pathToFileURL(path.resolve(__dirname, '../public/js/reader.js')).href);
  const routerMod = await import(pathToFileURL(path.resolve(__dirname, '../public/js/router.js')).href);

  // Trigger DOMContentLoaded
  document.dispatchEvent(new dom.window.Event('DOMContentLoaded'));
  await new Promise(r => setTimeout(r, 40));

  // --- Issue 1: Homepage Explore & Category Shortcuts ---
  scrolledToTop = null;
  document.getElementById('exploreHeroBtn').click();
  assert(document.getElementById('homeView').classList.contains('active') && !document.getElementById('storiesView').classList.contains('active'),
    '1. Explore Stories & Verse stays on homepage instead of opening Prose Library');
  assert(scrolledToTop > 0, '1. Explore Stories & Verse scrolls down to #writingAreasIntro');

  const shortcuts = [
    ['storiesSection', 'Prose / Completed Stories'],
    ['poetrySection', 'Poetry'],
    ['coupletsSection', 'Couplets'],
    ['unfinishedSection', 'Unfinished Stories'],
    ['writersSection', 'Writers']
  ];
  for (const [sectionId, label] of shortcuts) {
    scrolledToTop = null;
    const link = document.querySelector(`[data-scroll-section="${sectionId}"]`);
    assert(Boolean(link), `1. Shortcut exists for ${label} -> #${sectionId}`);
    link.click();
    assert(scrolledToTop !== null && scrolledToTop > 0, `1. Clicking ${label} scrolls to #${sectionId}`);
  }

  // Top navbar prose link still opens dedicated Prose Library
  const navProseLink = document.querySelector('.nav-item[data-route="prose"] a');
  navProseLink.click();
  await new Promise(r => setTimeout(r, 30));
  assert(document.getElementById('storiesView').classList.contains('active'),
    '1. Top navbar Prose link still opens dedicated Prose Library');

  // --- Issue 2: Compact Ending Preview & Dedicated Vertical Reader ---
  routerMod.switchView('readingView');
  await readerMod.openUnfinishedStoryReader(901);

  const previewCard = document.querySelector('.continuation-preview-card[data-ending-id="91"]');
  const previewExcerpt = previewCard?.querySelector('.continuation-preview-excerpt');
  assert(Boolean(previewCard) && Boolean(previewExcerpt),
    '2. Initial unfinished story view renders compact ending preview card');
  assert(document.querySelector('#continuationsSectionContainer .continuation-notebook') === null,
    '2. Initial view does NOT render expanded inline notebooks');

  // Horizontal reader still turns Left/Right
  assert(document.getElementById('bookActivePage')?.textContent.includes('Tie'),
    '2. Original story reader displays Tie');

  // Click preview card to open dedicated vertical ending reader
  previewCard.querySelector('[data-action="open-ending-reader"]').click();
  const endingPage = document.getElementById('bookActivePage');
  assert(Boolean(endingPage?.classList.contains('ending-vertical-book-page')),
    '2. Clicking preview opens dedicated vertical ending reader');
  assert(Number(endingPage.dataset.endingTotal) >= 3 && endingPage.dataset.endingPage === '1',
    '2. Full ending paginates across multiple vertical pages starting at Page 1');

  // Rapid repeated Next clicks settle cleanly without desync or leftover overlays
  const nextBtn = document.getElementById('endingNextPageBtn');
  const prevBtn = document.getElementById('endingPrevPageBtn');
  nextBtn.click();
  nextBtn.click();
  assert(document.getElementById('bookActivePage')?.dataset.endingPage === '3',
    '2. Rapid Next clicks advance cleanly to page 3 without desynchronizing');
  prevBtn.click();
  assert(document.getElementById('bookActivePage')?.dataset.endingPage === '2',
    '2. Prev click turns cleanly back to page 2');

  // Reduced-motion turns cleanly without creating curl overlays
  reducedMotion = true;
  dom.window.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
  assert(document.getElementById('bookActivePage')?.dataset.endingPage === '1' &&
    document.querySelectorAll('.book-curl-top-leaf, .book-curl-svg-overlay').length === 0,
    '2. Reduced-motion mode turns page cleanly without curl overlay');

  // Back button returns to parent story endings list
  document.getElementById('endingReaderBackBtn').click();
  await new Promise(r => setTimeout(r, 60));
  assert(Boolean(document.querySelector('.continuation-preview-card[data-ending-id="91"]')) &&
    lastScrollIntoViewId === 'continuationsSection',
    '2. Back to Endings returns to parent story and scrolls to #continuationsSection');

  console.log('\n╔═════════════════════════════════════════════════════════════╗');
  console.log(`║  Results: ${passed} passed, ${failed} failed / ${passed + failed} total`);
  console.log('╚═════════════════════════════════════════════════════════════╝');
  if (failed > 0) process.exitCode = 1;
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
