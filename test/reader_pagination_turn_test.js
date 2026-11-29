import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import * as csstree from 'css-tree';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

function setupDom(width = 1280, height = 820, reducedMotion = false) {
  const html = fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8');
  const dom = new JSDOM(html, {
    url: 'http://localhost:5000/#prose',
    pretendToBeVisual: true,
    beforeParse(win) {
      win.innerWidth = width;
      win.innerHeight = height;
      win.scrollTo = () => {};
      win.requestAnimationFrame = (cb) => setTimeout(cb, 0);
      win.matchMedia = (q) => ({
        matches: q.includes('prefers-reduced-motion') ? reducedMotion : false,
        media: q,
        addListener() {},
        removeListener() {}
      });
    }
  });

  const { window } = dom;
  globalThis.window = window;
  globalThis.document = window.document;
  globalThis.localStorage = window.localStorage;
  globalThis.HTMLElement = window.HTMLElement;
  globalThis.Event = window.Event;
  globalThis.CustomEvent = window.CustomEvent;
  globalThis.KeyboardEvent = window.KeyboardEvent;
  Object.defineProperty(globalThis, 'navigator', {
    value: window.navigator,
    configurable: true,
    writable: true
  });

  // Activate reading view so reader resize and keyboard listeners treat reader as open
  document.getElementById('readingView')?.classList.add('active');

  return dom;
}

function makeJsonResponse(status, data) {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: String(status),
    headers: { get: (n) => (n.toLowerCase() === 'content-type' ? 'application/json' : '') },
    async text() {
      return JSON.stringify(data);
    },
    async json() {
      return data;
    }
  };
}

function makeParagraphs(count, wordsPerPara = 65) {
  const list = [];
  for (let i = 0; i < count; i++) {
    const tokens = [`[P${i + 1}]`];
    for (let w = 1; w < wordsPerPara; w++) {
      tokens.push(`word${w}`);
    }
    tokens[tokens.length - 1] += '.';
    list.push(tokens.join(' '));
  }
  return list;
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

  console.log('=== Reader Page-Turning & Balanced Pagination Tests ===\n');

  const dom = setupDom(1280, 820, false);

  const sampleStories = {
    101: {
      id: 101,
      title: 'The Cartographer’s Lantern',
      type: 'short_story',
      author_username: 'elena',
      created_at: '2026-02-01T00:00:00Z',
      content: makeParagraphs(11, 70).join('\n\n')
    },
    102: {
      id: 102,
      title: 'The Lonely Footnote Tail',
      type: 'short_story',
      author_username: 'elena',
      created_at: '2026-02-02T00:00:00Z',
      // Designed to have several medium paragraphs followed by a tiny 6-word final sentence
      content: [
        ...makeParagraphs(5, 72),
        'The candle finally went out quietly.'
      ].join('\n\n')
    },
    103: {
      id: 103,
      title: 'Single Continuous Draft',
      type: 'short_story',
      author_username: 'elena',
      created_at: '2026-02-03T00:00:00Z',
      // 1 unbroken paragraph with 30 clear sentences (~450+ words)
      content: Array.from({ length: 30 }, (_, idx) =>
        `Sentence number ${idx + 1} drifts quietly down the stone corridor toward the lantern.`
      ).join(' ')
    },
    104: {
      id: 104,
      title: 'Headings & Single Newlines',
      type: 'short_story',
      author_username: 'elena',
      created_at: '2026-02-03T12:00:00Z',
      content: [
        'Prologue',
        ...makeParagraphs(3, 65),
        'Part One',
        ...makeParagraphs(4, 72),
        'Epilogue',
        ...makeParagraphs(2, 60),
        '~Elena Vance'
      ].join('\n')
    },
    201: {
      id: 201,
      title: 'Winter Almanac in Nine Stanzas',
      type: 'poetry',
      author_username: 'clara',
      created_at: '2026-02-04T00:00:00Z',
      content: Array.from({ length: 9 }, (_, s) =>
        `Stanza ${s + 1} line one over frosted slate,\nStanza ${s + 1} line two where rivers wait,\nStanza ${s + 1} line three before dusk falls.`
      ).join('\n\n')
    },
    301: {
      id: 301,
      title: 'Station Seven at Midnight',
      content: makeParagraphs(8, 68).join('\n\n'),
      author_id: 2,
      author_username: 'arthur',
      created_at: '2026-02-05T00:00:00Z'
    }
  };

  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.endsWith('/auth/me')) {
      return makeJsonResponse(401, { success: false });
    }
    const wMatch = u.match(/\/writings\/(\d+)/);
    if (wMatch) {
      const id = Number(wMatch[1]);
      return makeJsonResponse(200, { writing: sampleStories[id] });
    }
    const eMatch = u.match(/\/stories\/(\d+)\/endings/);
    if (eMatch) {
      return makeJsonResponse(200, { endings: [] });
    }
    const sMatch = u.match(/\/stories\/(\d+)/);
    if (sMatch) {
      const id = Number(sMatch[1]);
      return makeJsonResponse(200, { story: sampleStories[id], endings: [] });
    }
    return makeJsonResponse(200, { success: true });
  };
  dom.window.fetch = globalThis.fetch;

  const { openBookReader, openUnfinishedStoryReader } = await import('../public/js/reader.js');

  await check('reader.css parses with zero errors and contains curved Bezier page-curl & reduced-motion rules', async () => {
    const css = fs.readFileSync(path.join(ROOT, 'public', 'css', 'reader.css'), 'utf8');
    const errors = [];
    csstree.parse(css, {
      onParseError(err) {
        errors.push(`${err.line}:${err.column} ${err.formattedMessage}`);
      }
    });
    assert.equal(errors.length, 0, `CSS parse errors: ${errors.join('; ')}`);
    assert.ok(css.includes('.book-curl-top-leaf'));
    assert.ok(css.includes('.book-curl-svg-overlay'));
    assert.ok(css.includes('.book-underlay-old'));
    assert.ok(css.includes('prefers-reduced-motion'));
  });

  await check('Multi-page story distributes words cleanly with zero skipped/duplicated text across all pages', async () => {
    await openBookReader(101);
    await new Promise((r) => setTimeout(r, 30));

    const label1 = document.getElementById('bookPageNumberLabel').textContent;
    const matchTotal = label1.match(/Page 1 of (\d+)/);
    assert.ok(matchTotal && Number(matchTotal[1]) >= 3, `Expected >= 3 pages, got "${label1}"`);
    const totalPages = Number(matchTotal[1]);

    const collected = [];
    const pageWordCounts = [];

    for (let p = 1; p <= totalPages; p++) {
      const paragraphs = Array.from(document.querySelectorAll('#bookPageBody p')).map(el => el.textContent.trim());
      assert.ok(paragraphs.length > 0, `Page ${p} should not be empty`);
      const text = paragraphs.join(' ');
      pageWordCounts.push(text.split(/\s+/).length);
      collected.push(...paragraphs);

      if (p < totalPages) {
        document.getElementById('bookBottomNextBtn').click();
        await new Promise((r) => setTimeout(r, 20));
      }
    }

    assert.equal(
      collected.join('\n\n'),
      sampleStories[101].content,
      'Joined text across all pages must match original story verbatim'
    );

    // Confirm no isolated tiny trailing page or wildly unbalanced subsequent pages
    const lastWords = pageWordCounts[pageWordCounts.length - 1];
    assert.ok(lastWords >= 65, `Expected balanced final page (>= 65 words), got counts: ${JSON.stringify(pageWordCounts)}`);
  });

  await check('Trailing 6-word sentence is balanced cleanly instead of stranded alone on an almost-empty final page', async () => {
    await openBookReader(102);
    await new Promise((r) => setTimeout(r, 30));

    const label = document.getElementById('bookPageNumberLabel').textContent;
    const total = Number(label.match(/Page 1 of (\d+)/)[1]);

    const collected = [];
    let lastPageWords = 0;
    for (let p = 1; p <= total; p++) {
      const paras = Array.from(document.querySelectorAll('#bookPageBody p')).map(el => el.textContent.trim());
      if (p === total) {
        lastPageWords = paras.join(' ').split(/\s+/).length;
      }
      collected.push(...paras);
      if (p < total) {
        document.getElementById('bookBottomNextBtn').click();
        await new Promise((r) => setTimeout(r, 20));
      }
    }

    assert.equal(collected.join('\n\n'), sampleStories[102].content);
    assert.ok(lastPageWords >= 50, `Expected final page to contain >= 50 words (no lonely 6-word tail), got ${lastPageWords}`);
  });

  await check('Single continuous multi-sentence wall of text paginates cleanly at sentence boundaries without losing words', async () => {
    await openBookReader(103);
    await new Promise((r) => setTimeout(r, 30));

    const label = document.getElementById('bookPageNumberLabel').textContent;
    const total = Number(label.match(/Page 1 of (\d+)/)[1]);
    assert.ok(total >= 2, `Expected oversized wall of text to split across >= 2 pages, got "${label}"`);

    const collected = [];
    for (let p = 1; p <= total; p++) {
      const paras = Array.from(document.querySelectorAll('#bookPageBody p')).map(el => el.textContent.trim());
      collected.push(...paras);
      if (p < total) {
        document.getElementById('bookBottomNextBtn').click();
        await new Promise((r) => setTimeout(r, 20));
      }
    }

    assert.equal(collected.join(' '), sampleStories[103].content, 'All 30 sentences must be preserved in exact order');
  });

  await check('Section headings stay attached to following prose (no orphaned headings) and single newlines split cleanly', async () => {
    await openBookReader(104);
    await new Promise((r) => setTimeout(r, 30));

    const total = Number(document.getElementById('bookPageNumberLabel').textContent.match(/Page 1 of (\d+)/)[1]);
    assert.ok(total >= 2, 'Expected story 104 to span >= 2 pages');

    const firstChild = document.querySelector('#bookPageBody .story-page-content').firstElementChild;
    assert.equal(firstChild.tagName, 'H3', 'Opening heading "Prologue" should render as .story-section-heading so drop-cap lands on prose');

    const collected = [];
    for (let p = 1; p <= total; p++) {
      const children = Array.from(document.querySelectorAll('#bookPageBody .story-page-content > p, #bookPageBody .story-page-content > .story-section-heading'));
      assert.ok(children.length > 0);
      const lastBlock = children[children.length - 1];
      assert.ok(!lastBlock.classList.contains('story-section-heading'), `Page ${p} must never end with an orphaned heading ("${lastBlock.textContent}")`);
      collected.push(...children.map(el => el.textContent.trim()));
      if (p < total) {
        document.getElementById('bookBottomNextBtn').click();
        await new Promise((r) => setTimeout(r, 20));
      }
    }

    assert.equal(collected.join('\n'), sampleStories[104].content, 'Single-newline paragraphs and headings must preserve exact content');
  });

  await check('Poetry preserves stanzas cleanly across pages without dropping lines', async () => {
    await openBookReader(201);
    await new Promise((r) => setTimeout(r, 30));

    const total = Number(document.getElementById('bookPageNumberLabel').textContent.match(/Page 1 of (\d+)/)[1]);
    assert.ok(total >= 2, 'Expected 9-stanza poem to span >= 2 pages');

    const stanzas = [];
    for (let p = 1; p <= total; p++) {
      const els = Array.from(document.querySelectorAll('#bookPageBody .poem-stanza')).map(el => el.textContent.trim());
      stanzas.push(...els);
      if (p < total) {
        document.getElementById('bookBottomNextBtn').click();
        await new Promise((r) => setTimeout(r, 20));
      }
    }

    assert.equal(stanzas.join('\n\n'), sampleStories[201].content);
  });

  await check('Forward and backward page turns mount smooth two-leaf overlay with old content, keep IDs unique, and clean up', async () => {
    await openUnfinishedStoryReader(301);
    await new Promise((r) => setTimeout(r, 30));

    const page1Marker = document.querySelector('#bookPageBody p').textContent.slice(0, 12);
    assert.ok(page1Marker.includes('[P1]'));

    // Turn forward: Page 1 -> Page 2
    document.getElementById('bookBottomNextBtn').click();

    const outgoingNext = document.querySelector('#bookReaderStand .book-page-outgoing.outgoing-turn-next.is-turning');
    assert.ok(outgoingNext, 'Expected outgoing page leaf overlay on forward turn');
    assert.ok(outgoingNext.textContent.includes('[P1]'), 'Outgoing leaf should preserve Page 1 content while turning away');
    assert.equal(outgoingNext.querySelectorAll('[id]').length, 0, 'Outgoing clone must strip duplicate IDs');
    assert.ok(document.getElementById('bookActivePage').classList.contains('anim-incoming-next'));
    assert.ok(!document.querySelector('#bookPageBody p').textContent.includes('[P1]'), 'Active page beneath should show Page 2');

    // Wait past cleanup timer (410ms)
    await new Promise((r) => setTimeout(r, 440));
    assert.equal(document.querySelectorAll('#bookReaderStand .book-page-outgoing').length, 0, 'Outgoing leaf must clean up cleanly');
    assert.ok(!document.getElementById('bookActivePage').classList.contains('anim-incoming-next'));

    // Turn backward: Page 2 -> Page 1
    document.getElementById('bookBottomPrevBtn').click();
    const outgoingPrev = document.querySelector('#bookReaderStand .book-page-outgoing.outgoing-turn-prev.is-turning');
    assert.ok(outgoingPrev, 'Expected outgoing leaf overlay on backward turn');
    assert.ok(document.getElementById('bookActivePage').classList.contains('anim-incoming-prev'));
    assert.ok(document.querySelector('#bookPageBody p').textContent.includes('[P1]'), 'Incoming previous page should restore Page 1');

    // Rapid consecutive turns (Page 1 -> Page 2 -> Page 3) must remain responsive & not stack multiple overlays
    document.getElementById('bookSideNextBtn').click();
    document.getElementById('bookSideNextBtn').click();
    assert.equal(document.querySelectorAll('#bookReaderStand .book-page-outgoing').length, 1, 'Rapid turns must never leak stacked overlays');
    assert.ok(document.getElementById('bookPageNumberLabel').textContent.includes('Page 3 of'), 'Rapid forward turns must advance immediately to Page 3');

    await new Promise((r) => setTimeout(r, 440));
    assert.equal(document.querySelectorAll('#bookReaderStand .book-page-outgoing').length, 0);
  });

  await check('Live DOM measurement mode adapts to desktop vs narrow mobile resize and preserves reading anchor', async () => {
    // Instrument offsetHeight / getBoundingClientRect / clientWidth on book elements to exercise live DOM measurement path
    let simulatedWidth = 700;
    Object.defineProperty(window.HTMLElement.prototype, 'clientWidth', {
      configurable: true,
      get() {
        if (this.id === 'bookActivePage') return simulatedWidth;
        return 0;
      }
    });
    const origGetRect = window.HTMLElement.prototype.getBoundingClientRect;
    window.HTMLElement.prototype.getBoundingClientRect = function () {
      if (this.classList?.contains('book-cover-header') || this.parentElement?.parentElement?.classList?.contains('book-measure-probe') && this.tagName === 'HEADER') {
        const h = this.querySelector('.book-cover-header') ? (simulatedWidth < 400 ? 250 : 190) : 40;
        return { width: simulatedWidth, height: h, top: 0, left: 0, right: simulatedWidth, bottom: h };
      }
      if (this.tagName === 'P' && this.closest('.book-measure-probe')) {
        const charsPerLine = simulatedWidth < 400 ? 36 : 70;
        const lines = Math.max(1, Math.ceil((this.textContent || '').length / charsPerLine));
        const h = lines * 28;
        return { width: simulatedWidth, height: h, top: 0, left: 0, right: simulatedWidth, bottom: h };
      }
      return origGetRect.call(this);
    };

    try {
      await openBookReader(101);
      await new Promise((r) => setTimeout(r, 30));

      const desktopTotal = Number(document.getElementById('bookPageNumberLabel').textContent.match(/Page 1 of (\d+)/)[1]);

      // Advance to Page 2 and record the first paragraph on Page 2
      document.getElementById('bookBottomNextBtn').click();
      await new Promise((r) => setTimeout(r, 430));
      const anchorParaTag = document.querySelector('#bookPageBody p').textContent.match(/\[P\d+\]/)[0];

      // Simulate resizing down to mobile 320px phone
      window.innerWidth = 320;
      window.innerHeight = 667;
      simulatedWidth = 280;
      window.dispatchEvent(new dom.window.Event('resize'));
      await new Promise((r) => setTimeout(r, 220));

      const mobileLabel = document.getElementById('bookPageNumberLabel').textContent;
      const mobileTotal = Number(mobileLabel.match(/Page \d+ of (\d+)/)[1]);
      assert.ok(mobileTotal > desktopTotal, `Narrow 320px layout should recalculate more pages (${mobileTotal}) than desktop (${desktopTotal})`);

      const visibleParagraphsAfterResize = Array.from(document.querySelectorAll('#bookPageBody p')).map(p => p.textContent).join(' ');
      assert.ok(visibleParagraphsAfterResize.includes(anchorParaTag), `Expected resize to stay anchored on ${anchorParaTag}, got: ${mobileLabel}`);
    } finally {
      window.HTMLElement.prototype.getBoundingClientRect = origGetRect;
    }
  });

  await check('Respects prefers-reduced-motion by skipping 3D outgoing page overlay animations', async () => {
    setupDom(1280, 820, true);
    globalThis.fetch = async (url) => {
      const u = String(url);
      if (u.endsWith('/auth/me')) return makeJsonResponse(401, { success: false });
      if (u.includes('/writings/101')) return makeJsonResponse(200, { writing: sampleStories[101] });
      return makeJsonResponse(200, { success: true });
    };
    window.fetch = globalThis.fetch;

    await openBookReader(101);
    await new Promise((r) => setTimeout(r, 30));

    document.getElementById('bookBottomNextBtn').click();
    assert.equal(document.querySelectorAll('#bookReaderStand .book-page-outgoing').length, 0, 'Reduced motion must not spawn 3D outgoing leaf overlay');
    assert.ok(document.getElementById('bookPageNumberLabel').textContent.includes('Page 2 of'));
  });

  console.log(`\nSummary: ${passed} passed, ${failed} failed.`);
  if (failed > 0) process.exit(1);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
