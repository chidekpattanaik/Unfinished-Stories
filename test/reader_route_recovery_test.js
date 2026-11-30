import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { JSDOM } from 'jsdom';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

let passed = 0;
async function check(label, fn) {
  await fn();
  console.log(`  ✓ PASS: ${label}`);
  passed++;
}

async function run() {
  const html = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
  const dom = new JSDOM(html, { url: 'http://localhost:5000/#writer/chidekpattanaik' });

  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.localStorage = dom.window.localStorage;
  globalThis.CustomEvent = dom.window.CustomEvent;
  globalThis.HTMLElement = dom.window.HTMLElement;
  globalThis.window.scrollTo = () => {};
  globalThis.window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });

  let writingFailOnce = false;
  let storyFailOnce = false;
  let delayStoryId1DelayMs = 0;

  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.endsWith('/api/auth/me')) {
      return { ok: true, status: 200, text: async () => JSON.stringify({ success: false }) };
    }
    if (u.endsWith('/api/auth/config')) {
      return { ok: true, status: 200, text: async () => JSON.stringify({ success: true, googleEnabled: false, googleClientId: null }) };
    }
    if (u.endsWith('/api/discover')) {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          success: true,
          discover: { recent_short_stories: [], recent_poetry: [], recent_couplets: [], unfinished_stories: [], writers: [] }
        })
      };
    }
    if (u.endsWith('/api/users/chidekpattanaik')) {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          success: true,
          profile: {
            id: 20,
            username: 'chidekpattanaik',
            bio: 'Writer',
            instagram_username: null,
            created_at: '2026-09-25T17:44:54.000Z',
            short_stories: [{ id: 33, title: 'TIE', content: 'Cricket story.', type: 'short_story', user_id: 20, created_at: '2026-11-29T06:06:23.584Z' }],
            poems: [{ id: 34, title: 'Students and Rain', content: 'Rain drops.', type: 'poetry', user_id: 20, created_at: '2026-11-29T10:55:11.246Z' }],
            couplets: [],
            unfinished_stories: [{ id: 17, title: 'CAR', content: 'Three cousins on a highway.', user_id: 20, created_at: '2026-11-29T11:07:07.971Z', endings_count: 0 }],
            submitted_endings: []
          }
        })
      };
    }
    if (u.endsWith('/api/writings/17') || u.endsWith('/api/writings/9999')) {
      return {
        ok: false,
        status: 404,
        text: async () => JSON.stringify({ success: false, message: 'Writing not found.' })
      };
    }
    if (u.endsWith('/api/writings/33')) {
      if (writingFailOnce) {
        writingFailOnce = false;
        return { ok: false, status: 503, text: async () => JSON.stringify({ success: false, message: 'Database sleeping' }) };
      }
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          success: true,
          writing: { id: 33, title: 'TIE', content: 'Cricket story.', type: 'short_story', user_id: 20, author_username: 'chidekpattanaik', created_at: '2026-11-29T06:06:23.584Z' }
        })
      };
    }
    if (u.endsWith('/api/stories/17')) {
      if (storyFailOnce) {
        storyFailOnce = false;
        return { ok: false, status: 502, text: async () => '<html>Bad Gateway</html>' };
      }
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          success: true,
          story: { id: 17, title: 'CAR', content: 'Three cousins on a highway.', user_id: 20, author_username: 'chidekpattanaik', created_at: '2026-11-29T11:07:07.971Z', endings_count: 0 }
        })
      };
    }
    if (u.endsWith('/api/stories/17/endings')) {
      return { ok: true, status: 200, text: async () => JSON.stringify({ success: true, endings: [] }) };
    }
    if (u.endsWith('/api/stories/1')) {
      if (delayStoryId1DelayMs > 0) {
        await new Promise((r) => setTimeout(r, delayStoryId1DelayMs));
      }
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          success: true,
          story: { id: 1, title: 'Slow Older Tale', content: 'Should never overwrite newer story.', user_id: 1, author_username: 'older', created_at: '2026-11-01T00:00:00.000Z', endings_count: 0 }
        })
      };
    }
    if (u.endsWith('/api/stories/1/endings')) {
      return { ok: true, status: 200, text: async () => JSON.stringify({ success: true, endings: [] }) };
    }
    if (u.endsWith('/api/stories/9999')) {
      return {
        ok: false,
        status: 404,
        text: async () => JSON.stringify({ success: false, message: 'Story not found.' })
      };
    }
    return { ok: false, status: 404, text: async () => '{}' };
  };

  await import(pathToFileURL(path.join(ROOT, 'public/js/app.js')).href);
  const { openWriterProfilePage } = await import(pathToFileURL(path.join(ROOT, 'public/js/profile.js')).href);
  const { openBookReader, openUnfinishedStoryReader } = await import(pathToFileURL(path.join(ROOT, 'public/js/reader.js')).href);

  document.dispatchEvent(new dom.window.Event('DOMContentLoaded'));
  await new Promise((r) => setTimeout(r, 80));

  console.log('\n--- 1. Testing Profile Unfinished Card Click Routing ---');
  await check('Clicking anywhere on an unfinished card on Profile routes to #story/17 (not #reading/17)', async () => {
    await openWriterProfilePage('chidekpattanaik');
    const unfinishedCard = document.querySelector('#profileTabContent .card-unfinished[data-id="17"]');
    assert.ok(unfinishedCard, 'Profile unfinished card must carry .card-unfinished');
    assert.equal(unfinishedCard.dataset.kind, 'story', 'Profile unfinished card must carry data-kind="story"');

    const excerpt = unfinishedCard.querySelector('.card-excerpt');
    excerpt.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true }));
    await new Promise((r) => setTimeout(r, 60));

    assert.equal(dom.window.location.hash, '#story/17');
    assert.match(document.getElementById('readingPageContent').textContent, /CAR/);
    assert.doesNotMatch(document.getElementById('readingPageContent').textContent, /Folio could not be opened/);
  });

  await check('Clicking short story card excerpt on Profile routes to #reading/33 and opens cleanly', async () => {
    await openWriterProfilePage('chidekpattanaik');
    const proseCard = document.querySelector('#profileTabContent .writing-card[data-id="33"]');
    assert.equal(proseCard.dataset.kind, 'writing');
    proseCard.querySelector('.card-excerpt').dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true }));
    await new Promise((r) => setTimeout(r, 60));
    assert.equal(dom.window.location.hash, '#reading/33');
    assert.match(document.getElementById('readingPageContent').textContent, /TIE/);
  });

  console.log('\n--- 2. Testing Missing Story vs Temporary API Error Recovery ---');
  await check('Genuine 404 shows missing-manuscript state without Retry button', async () => {
    await openUnfinishedStoryReader('9999');
    const content = document.getElementById('readingPageContent');
    assert.match(content.textContent, /Unfinished tale could not be opened/);
    assert.equal(content.querySelector('#retryReaderLoadBtn'), null);

    await openBookReader('9999');
    assert.match(content.textContent, /Folio could not be opened/);
    assert.equal(content.querySelector('#retryReaderLoadBtn'), null);
  });

  await check('Temporary 502 on unfinished story shows error state with working Try Again button', async () => {
    storyFailOnce = true;
    await openUnfinishedStoryReader('17');
    const content = document.getElementById('readingPageContent');
    assert.match(content.textContent, /Could not load unfinished tale/);
    assert.doesNotMatch(content.textContent, /returned to the archive/);

    const retryBtn = content.querySelector('#retryReaderLoadBtn');
    assert.ok(retryBtn, 'Expected Retry button on temporary error');
    retryBtn.click();
    await new Promise((r) => setTimeout(r, 60));
    assert.match(content.textContent, /CAR/);
  });

  await check('Temporary 503 on writing folio shows error state with working Try Again button', async () => {
    writingFailOnce = true;
    await openBookReader('33');
    const content = document.getElementById('readingPageContent');
    assert.match(content.textContent, /Could not load folio/);
    const retryBtn = content.querySelector('#retryReaderLoadBtn');
    assert.ok(retryBtn);
    retryBtn.click();
    await new Promise((r) => setTimeout(r, 60));
    assert.match(content.textContent, /TIE/);
  });

  console.log('\n--- 3. Testing Concurrent Navigation Ordering ---');
  await check('Slower older story load does not overwrite faster newer story load', async () => {
    delayStoryId1DelayMs = 120;
    const slowLoad = openUnfinishedStoryReader('1');
    const fastLoad = openUnfinishedStoryReader('17');
    await Promise.all([slowLoad, fastLoad]);
    delayStoryId1DelayMs = 0;

    const text = document.getElementById('readingPageContent').textContent;
    assert.match(text, /CAR/);
    assert.doesNotMatch(text, /Slow Older Tale/);
  });

  console.log(`\nAll ${passed} reader route & recovery tests passed!`);
}

run().catch((err) => {
  console.error('Reader route recovery test failed:', err);
  process.exit(1);
});
