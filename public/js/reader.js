/**
 * Digital Book Reader Engine: Cozy Literary Digital Folio
 * Features:
 * - Dynamic pagination for stories (by paragraphs), poetry (by stanzas), & unfinished tales
 * - Prominent title & clickable author profile
 * - Times New Roman default font + literary font choices (Georgia, Garamond, Palatino)
 * - Controlled font-size & page-density options
 * - Prev/next navigation with subtle 3D paper-turn animation
 * - Optional synthesized paper-turn sound (OFF by default!) via Web Audio API
 * - Warm Paper (Light) & Night Charcoal (Dark) reading modes
 * - Unfinished Stories: Intentional stopping point ("— The scene pauses here —") + "What happens next?"
 * - Continuations Stream: Independent possible futures with "Original writer: @Sarah → Continued by: @Maya"
 * - In-page continuation quill editor with instant feedback
 */

import { API } from './api.js';
import { escapeHtml, formatDate, estimateReadTime } from './components.js';
import { getCurrentUser, openAuthModal, showToast } from './auth.js';
import { openWritingStudio, executeManuscriptDeletion } from './editor.js';
import { navigateTo } from './router.js';
import { applyTheme } from './theme.js';
import { handleLikeToggle, bindLikersTrigger } from './likes.js';
import { paginateContinuation } from './continuationNotebook.js';

// -----------------------------------------------------------------------------
// Reader State & User Preferences
// -----------------------------------------------------------------------------

const STORAGE_KEY_SETTINGS = 'folio_reader_settings';

const defaultSettings = {
  theme: 'light',           // 'light' (Warm Paper) | 'dark' (Night Charcoal)
  fontFamily: 'times',      // 'times' (Times New Roman default) | 'georgia' | 'garamond' | 'palatino'
  fontSize: 'md',           // 'sm' | 'md' | 'lg' | 'xl'
  density: 'standard',      // 'compact' | 'standard' | 'wide'
  soundEnabled: false       // Strictly OFF by default as required!
};

function loadSettings() {
  const docTheme = document.documentElement.getAttribute('data-theme') || 'light';
  try {
    const saved = localStorage.getItem(STORAGE_KEY_SETTINGS);
    if (saved) {
      return { ...defaultSettings, ...JSON.parse(saved) };
    }
  } catch (e) {
    console.warn('Could not load reader settings:', e);
  }
  return { ...defaultSettings, theme: docTheme === 'dark' ? 'dark' : 'light' };
}

function saveSettings(settings) {
  try {
    localStorage.setItem(STORAGE_KEY_SETTINGS, JSON.stringify(settings));
  } catch (e) {
    console.warn('Could not save reader settings:', e);
  }
}

export function setReaderTheme(newTheme) {
  readerState.settings.theme = newTheme;
  saveSettings(readerState.settings);

  // Synchronize with global theme controller
  applyTheme(newTheme);
  try {
    localStorage.setItem('ink_theme_preference', newTheme);
  } catch (_) { }

  const viewport = document.getElementById('readerViewport');
  if (viewport) {
    viewport.classList.remove('book-theme-light', 'book-theme-dark');
    viewport.classList.add(`book-theme-${newTheme}`);
  }

  const readingView = document.getElementById('readingView');
  if (readingView) {
    if (newTheme === 'dark') {
      readingView.classList.add('reading-view-dark');
    } else {
      readingView.classList.remove('reading-view-dark');
    }
  }

  if (newTheme === 'dark') {
    document.body.classList.add('reader-night-active');
  } else {
    document.body.classList.remove('reader-night-active');
  }

  const themeToggleBtn = document.getElementById('readerThemeToggle');
  if (themeToggleBtn) {
    themeToggleBtn.innerHTML = newTheme === 'light' ? '🌙 Night Mode' : '☀️ Paper Mode';
    themeToggleBtn.setAttribute('title', newTheme === 'light' ? 'Switch to Night Charcoal reading mode' : 'Switch to Warm Paper reading mode');
  }
}

let readerState = {
  writing: null,
  isUnfinished: false,
  story: null,
  endings: [],
  pages: [],
  currentPage: 1,
  totalPages: 1,
  activeEndingId: null,
  endingIndex: 0,
  endingPages: [],
  endingPage: 1,
  endingTotalPages: 1,
  settings: loadSettings(),
  audioCtx: null,
  isTurning: false,
  turnCleanupTimer: null,
  curlRafId: null,
  resizeTimer: null,
  lastLayoutWidth: 0
};

let activeReaderLoadSeq = 0;

// -----------------------------------------------------------------------------
// Web Audio Paper Turn Sound Generator (No external files, zero latency)
// -----------------------------------------------------------------------------

function initAudioContext() {
  if (!readerState.audioCtx) {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (AudioContextClass) {
      readerState.audioCtx = new AudioContextClass();
    }
  }
  if (readerState.audioCtx && readerState.audioCtx.state === 'suspended') {
    readerState.audioCtx.resume();
  }
}

function playPaperTurnSound() {
  if (!readerState.settings.soundEnabled) return;
  initAudioContext();
  if (!readerState.audioCtx) return;

  try {
    const ctx = readerState.audioCtx;
    const now = ctx.currentTime;
    const duration = 0.14; // 140ms quick soft flutter

    // White-pink noise buffer
    const bufferSize = Math.floor(ctx.sampleRate * duration);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let lastOut = 0.0;

    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      data[i] = (lastOut + 0.025 * white) / 1.025;
      lastOut = data[i];
      data[i] *= 2.8; // soft gain
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    // Filter simulating dry crisp book paper friction
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(950 + Math.random() * 300, now);
    filter.Q.setValueAtTime(1.5, now);
    filter.frequency.exponentialRampToValueAtTime(1800, now + duration * 0.85);

    // Gain envelope: gentle attack, soft exponential fade
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.065, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);

    noise.start(now);
    noise.stop(now + duration);
  } catch (err) {
    console.debug('Paper turn audio failed:', err);
  }
}

// -----------------------------------------------------------------------------
// Auto-Pagination Engine
// -----------------------------------------------------------------------------

/**
 * Classifies short standalone section headings (e.g. "Match Day", "First Innings")
 * so they never trigger drop caps or strand orphaned at the bottom of a page.
 */
function isSectionHeading(text, nextText) {
  if (!text || !nextText) return false;
  const trimmed = text.trim();
  if (trimmed.length === 0 || trimmed.length > 52) return false;
  if (/^[~—-]/.test(trimmed)) return false;
  if (/[.!?,;:"'”]$/.test(trimmed)) return false;
  const words = trimmed.split(/\s+/).length;
  return words <= 6;
}

function isSignatureLine(text, index, total) {
  if (index !== total - 1 || total <= 1) return false;
  const trimmed = text.trim();
  return trimmed.length > 0 && trimmed.length <= 50 && /^[~—-]/.test(trimmed);
}

/**
 * Splits a prose draft into individual paragraphs cleanly whether the writer
 * pressed Enter once or twice between paragraphs.
 */
function extractProseParagraphs(content) {
  return (content || '')
    .replace(/\r\n/g, '\n')
    .trim()
    .split(/\n+/)
    .map(p => p.trim())
    .filter(p => p.length > 0);
}

/**
 * Splits a prose paragraph cleanly into sentences while keeping closing quotes/brackets
 * attached to the sentence before the break (never stranded at the start of the next line).
 */
function splitProseSentences(paragraph) {
  const sentences = [];
  const boundaryRegex = /[.!?]+["”’')\]]*(?=\s|$)/g;
  let lastIndex = 0;
  let match;

  while ((match = boundaryRegex.exec(paragraph)) !== null) {
    const endPos = match.index + match[0].length;
    const slice = paragraph.slice(lastIndex, endPos).trim();
    if (slice) sentences.push(slice);
    lastIndex = endPos;
  }

  const tail = paragraph.slice(lastIndex).trim();
  if (tail) {
    // Avoid creating a dangling tiny closing quote fragment
    if (sentences.length > 0 && /^["”’')\],.;:!?]+$/.test(tail)) {
      sentences[sentences.length - 1] += tail;
    } else {
      sentences.push(tail);
    }
  }

  return sentences;
}

/**
 * Splits an exceptionally long single paragraph on sentence boundaries (or clause
 * boundaries for single-sentence marathons) so dense blocks distribute evenly.
 */
function splitOversizedProseBlock(paragraph, subsequentTarget, estimateCostFn) {
  const splitThreshold = subsequentTarget * 0.62;
  const fullCost = estimateCostFn(paragraph, false);
  if (fullCost <= splitThreshold) {
    return [paragraph];
  }

  let units = splitProseSentences(paragraph);
  // If paragraph has fewer than 3 sentences yet exceeds threshold, split cleanly on clause punctuation
  if (units.length < 3) {
    const clauses = paragraph.split(/(?<=[,;—])\s+/).map(s => s.trim()).filter(Boolean);
    if (clauses.length >= 3) {
      units = clauses;
    } else {
      return [paragraph];
    }
  }

  const desiredParts = Math.max(2, Math.round(fullCost / (subsequentTarget * 0.38)));
  const perChunkTarget = fullCost / desiredParts;

  const chunks = [];
  let currentParts = [];

  for (let i = 0; i < units.length; i++) {
    currentParts.push(units[i]);
    const remaining = units.length - 1 - i;
    if (remaining === 0) break;

    const candidate = currentParts.join(' ');
    const currentCost = estimateCostFn(candidate, false);
    const withNextCost = estimateCostFn(`${candidate} ${units[i + 1]}`, false);

    const hitTarget = currentCost >= perChunkTarget * 0.85;
    const lookaheadOverflows = currentCost >= perChunkTarget * 0.58 && withNextCost > perChunkTarget * 1.24;

    if (hitTarget || lookaheadOverflows) {
      chunks.push(candidate);
      currentParts = [];
    }
  }

  if (currentParts.length > 0) {
    chunks.push(currentParts.join(' '));
  }

  return chunks.length > 0 ? chunks : [paragraph];
}

/**
 * Splits a single continuous stanza (no blank lines) cleanly on line breaks
 * only when leaving it intact would vastly overflow a single page.
 */
function splitOversizedPoetryBlock(stanza, maxTargetCost, estimateCostFn) {
  if (estimateCostFn(stanza, true) <= maxTargetCost * 1.25) {
    return [stanza];
  }

  const lines = stanza.split(/\n/);
  if (lines.length <= 6) {
    return [stanza];
  }

  const chunkTarget = maxTargetCost * 0.78;
  const chunks = [];
  let currentLines = [];

  for (const line of lines) {
    const candidate = [...currentLines, line].join('\n');
    if (currentLines.length >= 2 && estimateCostFn(candidate, true) > chunkTarget) {
      chunks.push(currentLines.join('\n'));
      currentLines = [line];
    } else {
      currentLines.push(line);
    }
  }

  if (currentLines.length > 0) {
    chunks.push(currentLines.join('\n'));
  }

  return chunks.length > 0 ? chunks : [stanza];
}

/**
 * Fallback visual-line estimator used when DOM layout measurements are unavailable
 * (e.g. JSDOM or hidden container).
 */
function estimateVisualLineBudget(settings) {
  const densityChars = { compact: 54, standard: 68, wide: 82 };
  const sizeMult = { sm: 1.15, md: 1.0, lg: 0.86, xl: 0.74 };

  const baseChars = densityChars[settings.density] || 68;
  const vw = typeof window !== 'undefined' && window.innerWidth ? window.innerWidth : 1280;
  const vwScale = vw < 640 ? Math.max(0.48, vw / 640) : 1.0;
  const fontScale = sizeMult[settings.fontSize] || 1.0;

  const charsPerLine = Math.max(24, Math.round(baseChars * vwScale * fontScale));
  const subsequentTarget = Math.max(12, Math.round(20 * fontScale));
  const firstTarget = Math.max(7, subsequentTarget - 7);
  const closingReserve = Math.round(subsequentTarget * 0.35);

  return { charsPerLine, firstTarget, subsequentTarget, closingReserve };
}

function estimateBlockLineCost(blockText, isPoetry, budget) {
  if (isPoetry) {
    const rawLines = blockText.split(/\n/);
    let wrapped = 0;
    for (const line of rawLines) {
      wrapped += Math.max(1, Math.ceil(Math.max(1, line.trim().length) / Math.max(20, budget.charsPerLine * 0.88)));
    }
    return wrapped + 1.6;
  }

  const lines = Math.max(1, Math.ceil(blockText.length / budget.charsPerLine));
  return lines + 1.25;
}

/**
 * Renders prose blocks cleanly, separating standalone section headings from body
 * paragraphs so Page 1 drop caps land on the opening prose paragraph.
 */
function renderProseBlocksMarkup(paragraphs) {
  return paragraphs.map((p, idx) => {
    const nextP = idx + 1 < paragraphs.length ? paragraphs[idx + 1] : null;
    if (isSectionHeading(p, nextP)) {
      return `<h3 class="story-section-heading">${escapeHtml(p)}</h3>`;
    }
    return `<p>${escapeHtml(p)}</p>`;
  }).join('');
}

/**
 * Measures real pixel heights inside the live reader container whenever mounted
 * and visible. Returns null in non-layout environments (e.g. JSDOM).
 */
function measureDomBlocks(writing, blocks, isPoem) {
  const standEl = document.getElementById('bookReaderStand');
  const activePageEl = document.getElementById('bookActivePage');
  if (!standEl || !activePageEl || activePageEl.clientWidth < 60) {
    return null;
  }

  const probe = document.createElement('article');
  probe.className = 'book-page book-measure-probe';
  probe.setAttribute('aria-hidden', 'true');
  probe.style.width = `${activePageEl.clientWidth}px`;

  const probeHeader = document.createElement('header');
  const probeBody = document.createElement('main');
  probeBody.className = 'book-page-body';
  probe.appendChild(probeHeader);
  probe.appendChild(probeBody);
  standEl.appendChild(probe);

  try {
    // 1. Measure real Page 1 cover header vs running header + card chrome
    probeHeader.innerHTML = renderCoverHeaderMarkup(writing);
    const coverHeaderHeight = probeHeader.getBoundingClientRect().height || probeHeader.offsetHeight;

    probeHeader.innerHTML = renderRunningHeaderMarkup(writing);
    const runningHeaderHeight = probeHeader.getBoundingClientRect().height || probeHeader.offsetHeight;

    const activeStyle = window.getComputedStyle(activePageEl);
    const padBorderChrome = (parseFloat(activeStyle.paddingTop) || 0)
      + (parseFloat(activeStyle.paddingBottom) || 0)
      + (parseFloat(activeStyle.borderTopWidth) || 0)
      + (parseFloat(activeStyle.borderBottomWidth) || 0);

    const footerEl = document.getElementById('bookPageFooter');
    const footerHeight = footerEl ? (footerEl.getBoundingClientRect().height || 48) + (parseFloat(window.getComputedStyle(footerEl).marginTop) || 20) : 68;
    // Reserve generous breathing gap above footer so bottom text never crowds progress bar
    const verticalChrome = padBorderChrome + footerHeight + 16;

    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 800;

    // Uniform physical leaf height across every page in the volume
    const targetCardHeight = vw <= 640
      ? Math.min(560, Math.max(460, Math.round(vh * 0.72)))
      : Math.min(710, Math.max(660, Math.round(vh * 0.82)));

    const subsequentTarget = Math.max(260, Math.round(targetCardHeight - verticalChrome - runningHeaderHeight));
    const firstTarget = Math.max(Math.round(subsequentTarget * 0.58), Math.round(targetCardHeight - verticalChrome - coverHeaderHeight));

    probeHeader.innerHTML = '';

    // 2. Measure closing colophon / unfinished callout height (including top margin separation from prose)
    let closingReserve = 0;
    if (readerState.isUnfinished) {
      probeBody.innerHTML = `
        <div class="story-page-content">
          <p style="margin:0;height:0;overflow:hidden;">.</p>
          <div class="unfinished-stopping-marker"><span class="stopping-text">— The scene pauses here —</span></div>
          <div class="continuation-callout">
            <h3 class="continuation-question">What happens next?</h3>
            <p class="continuation-prompt">The original writer paused their quill here.</p>
            <button class="btn btn-primary continuation-cta-btn">Continue this story</button>
          </div>
        </div>
      `;
      closingReserve = probeBody.getBoundingClientRect().height || probeBody.offsetHeight || 250;
    } else {
      probeBody.innerHTML = `<div class="story-page-content"><p style="margin:0;height:0;overflow:hidden;">.</p>${renderBookColophon(writing)}</div>`;
      closingReserve = probeBody.getBoundingClientRect().height || probeBody.offsetHeight || 220;
    }
    closingReserve = Math.min(Math.round(subsequentTarget * 0.68), Math.round(closingReserve));

    // 3. Helper to measure single prose/stanza block
    const measureSingle = (text, poemMode) => {
      probeBody.innerHTML = poemMode
        ? `<div class="poetry-page-content"><div class="poem-stanza">${escapeHtml(text)}</div></div>`
        : `<div class="story-page-content"><p>${escapeHtml(text)}</p></div>`;
      const el = probeBody.querySelector(poemMode ? '.poem-stanza' : 'p');
      if (!el) return 0;
      const cs = window.getComputedStyle(el);
      return (el.getBoundingClientRect().height || el.offsetHeight) + (parseFloat(cs.marginBottom) || 0);
    };

    const sampleH = blocks.length > 0 ? measureSingle(blocks[0], isPoem) : 24;
    if (sampleH <= 0 || coverHeaderHeight <= 0) {
      return null;
    }

    // 4. Split only exceptionally long paragraphs on sentence boundaries
    const normalizedBlocks = [];
    for (const block of blocks) {
      const pieces = isPoem
        ? splitOversizedPoetryBlock(block, subsequentTarget, (txt) => measureSingle(txt, true))
        : splitOversizedProseBlock(block, subsequentTarget, (txt) => measureSingle(txt, false));
      normalizedBlocks.push(...pieces);
    }

    // 5. Measure all blocks in live container flow
    probeBody.innerHTML = isPoem
      ? `<div class="poetry-page-content">${normalizedBlocks.map(s => `<div class="poem-stanza">${escapeHtml(s)}</div>`).join('')}</div>`
      : `<div class="story-page-content page-first">${renderProseBlocksMarkup(normalizedBlocks)}</div>`;

    const children = Array.from(probeBody.querySelectorAll(isPoem ? '.poem-stanza' : 'p, .story-section-heading'));
    const costs = children.map((el, idx) => {
      const cs = window.getComputedStyle(el);
      const mb = idx === children.length - 1 ? 0 : (parseFloat(cs.marginBottom) || 0);
      const mt = parseFloat(cs.marginTop) || 0;
      return Math.max(16, (el.getBoundingClientRect().height || el.offsetHeight) + mb + mt);
    });

    return {
      blocks: normalizedBlocks,
      costs,
      firstTarget,
      subsequentTarget,
      closingReserve,
      targetCardHeight
    };
  } finally {
    probe.remove();
  }
}

/**
 * Bundles blocks into atomic pagination units so headings keep with their following
 * paragraph and closing signatures stay attached to the end of the story.
 */
function buildPaginationUnits(blocks, costs, isPoem) {
  const units = [];
  for (let i = 0; i < blocks.length; i++) {
    const items = [blocks[i]];
    let unitCost = costs[i];
    const startBlockIndex = i;

    if (!isPoem) {
      // Attach any heading block directly to the paragraph beneath it
      while (i + 1 < blocks.length && isSectionHeading(blocks[i], blocks[i + 1])) {
        i += 1;
        items.push(blocks[i]);
        unitCost += costs[i];
      }

      // If the very last block is a short closing signature (~Author), bind to the previous unit
      if (units.length > 0 && items.length === 1 && isSignatureLine(items[0], i, blocks.length)) {
        const prevUnit = units[units.length - 1];
        prevUnit.items.push(items[0]);
        prevUnit.cost += unitCost;
        prevUnit.endBlockIndex = i;
        continue;
      }
    }

    units.push({
      items,
      cost: unitCost,
      startBlockIndex,
      endBlockIndex: i
    });
  }
  return units;
}

/**
 * Balances units into visually consistent pages, accounting for cover header,
 * running header, closing colophon/callout space, and paragraph integrity.
 */
function partitionBalancedBlocks(blocks, costs, firstTarget, subsequentTarget, closingReserve = 0, isPoem = false) {
  if (blocks.length === 0) {
    return [{ items: [''], startBlockIndex: 0, endBlockIndex: 0, isCover: true }];
  }

  const units = buildPaginationUnits(blocks, costs, isPoem);
  const rawPages = [];
  let currentUnits = [];
  let currentCost = 0;

  for (let i = 0; i < units.length; i++) {
    const unit = units[i];
    const target = rawPages.length === 0 ? firstTarget : subsequentTarget;
    const hardLimit = target * 1.01;

    if (currentUnits.length === 0) {
      currentUnits.push(unit);
      currentCost = unit.cost;
      continue;
    }

    const nextCost = currentCost + unit.cost;
    const fitsTarget = nextCost <= target;
    const fitsCloser = nextCost <= hardLimit && (
      Math.abs(target - nextCost) < Math.abs(target - currentCost) ||
      currentCost < target * 0.6
    );

    if (fitsTarget || fitsCloser) {
      currentUnits.push(unit);
      currentCost = nextCost;
    } else {
      rawPages.push({ units: currentUnits, cost: currentCost });
      currentUnits = [unit];
      currentCost = unit.cost;
    }
  }

  if (currentUnits.length > 0) {
    rawPages.push({ units: currentUnits, cost: currentCost });
  }

  // Account for closing colophon / unfinished callout space on the final page
  const getPageTarget = (idx, totalCount) => {
    const base = idx === 0 ? firstTarget : subsequentTarget;
    if (idx === totalCount - 1 && totalCount > 1) {
      return Math.max(Math.round(subsequentTarget * 0.4), base - closingReserve);
    }
    return base;
  };

  // Multi-pass balancing: merge tiny tails, pull oversized final pages apart, smooth density gaps
  for (let pass = 0; pass < 3; pass++) {
    if (rawPages.length >= 1) {
      const lastIdx = rawPages.length - 1;
      const last = rawPages[lastIdx];
      const baseLastTarget = lastIdx === 0 ? firstTarget : subsequentTarget;

      // If final page prose + closing extras exceeds uniform leaf height and has >= 2 units,
      // move trailing unit(s) onto a new balanced final page without stranding a lonely sliver.
      if (last.units.length >= 2 && last.cost + closingReserve > baseLastTarget * 1.02) {
        const tailUnit = last.units[last.units.length - 1];
        const minLastTarget = getPageTarget(lastIdx + 1, rawPages.length + 1);
        if (tailUnit.cost >= minLastTarget * 0.36 || last.units.length >= 3) {
          const newUnits = [last.units.pop()];
          let newCost = tailUnit.cost;
          last.cost -= tailUnit.cost;

          while (last.units.length >= 2 && newCost < minLastTarget * 0.36 && (last.cost - last.units[last.units.length - 1].cost) >= baseLastTarget * 0.5) {
            const extra = last.units.pop();
            last.cost -= extra.cost;
            newUnits.unshift(extra);
            newCost += extra.cost;
          }
          rawPages.push({ units: newUnits, cost: newCost });
        }
      }
    }

    if (rawPages.length >= 2) {
      const lastIdx = rawPages.length - 1;
      const prevIdx = lastIdx - 1;
      const prev = rawPages[prevIdx];
      const last = rawPages[lastIdx];
      const prevTarget = getPageTarget(prevIdx, rawPages.length);
      const lastTarget = getPageTarget(lastIdx, rawPages.length);

      // Avoid lonely tiny trailing pages
      if (last.cost < lastTarget * 0.44) {
        if (prev.cost + last.cost + closingReserve <= (prevIdx === 0 ? firstTarget : subsequentTarget) * 1.02) {
          prev.units.push(...last.units);
          prev.cost += last.cost;
          rawPages.pop();
        } else if (prev.units.length >= 2) {
          const movedUnit = prev.units[prev.units.length - 1];
          const nextPrevCost = prev.cost - movedUnit.cost;
          const nextLastCost = last.cost + movedUnit.cost;
          const oldSpread = Math.abs((prev.cost / prevTarget) - (last.cost / lastTarget));
          const newSpread = Math.abs((nextPrevCost / prevTarget) - (nextLastCost / lastTarget));

          if (nextPrevCost >= prevTarget * 0.56 && nextLastCost <= lastTarget * 1.02 && newSpread < oldSpread) {
            prev.units.pop();
            prev.cost = nextPrevCost;
            last.units.unshift(movedUnit);
            last.cost = nextLastCost;
          }
        }
      }
    }

    // Smooth remaining adjacent fill imbalances within strict uniform leaf height
    for (let i = rawPages.length - 2; i >= 0; i--) {
      const left = rawPages[i];
      const right = rawPages[i + 1];
      if (left.units.length < 2) continue;

      const leftT = getPageTarget(i, rawPages.length);
      const rightT = getPageTarget(i + 1, rawPages.length);
      const movedUnit = left.units[left.units.length - 1];

      const newLeftCost = left.cost - movedUnit.cost;
      const newRightCost = right.cost + movedUnit.cost;
      const oldDiff = Math.abs((left.cost / leftT) - (right.cost / rightT));
      const newDiff = Math.abs((newLeftCost / leftT) - (newRightCost / rightT));

      if (newLeftCost >= leftT * 0.62 && newRightCost <= rightT * 1.01 && newDiff + 0.08 < oldDiff) {
        left.units.pop();
        left.cost = newLeftCost;
        right.units.unshift(movedUnit);
        right.cost = newRightCost;
      }
    }
  }

  return rawPages.map((page, idx) => {
    const flatItems = page.units.flatMap(u => u.items);
    return {
      items: flatItems,
      startBlockIndex: page.units[0].startBlockIndex,
      endBlockIndex: page.units[page.units.length - 1].endBlockIndex,
      isCover: idx === 0
    };
  });
}

function applyUniformBookPageHeight(heightPx) {
  const standEl = document.getElementById('bookReaderStand');
  if (standEl && heightPx > 0) {
    standEl.style.setProperty('--book-page-height', `${Math.round(heightPx)}px`);
  }
}

/**
 * Paginates a short story or unfinished story into visually balanced literary pages.
 * Preserves paragraph integrity wherever possible.
 */
function paginateShortStory(writing, settings) {
  const rawParagraphs = extractProseParagraphs(writing.content);

  const measured = measureDomBlocks(writing, rawParagraphs, false);
  let balanced;

  if (measured) {
    applyUniformBookPageHeight(measured.targetCardHeight);
    balanced = partitionBalancedBlocks(
      measured.blocks,
      measured.costs,
      measured.firstTarget,
      measured.subsequentTarget,
      measured.closingReserve,
      false
    );
  } else {
    const budget = estimateVisualLineBudget(settings);
    const blocks = [];
    for (const p of rawParagraphs) {
      blocks.push(...splitOversizedProseBlock(p, budget.subsequentTarget, (txt) => estimateBlockLineCost(txt, false, budget)));
    }
    const costs = blocks.map(b => estimateBlockLineCost(b, false, budget));
    balanced = partitionBalancedBlocks(
      blocks,
      costs,
      budget.firstTarget,
      budget.subsequentTarget,
      budget.closingReserve,
      false
    );
  }

  return balanced.map(page => ({
    paragraphs: page.items,
    startBlockIndex: page.startBlockIndex,
    endBlockIndex: page.endBlockIndex,
    isCover: page.isCover
  }));
}

/**
 * Paginates poetry by stanzas, preserving line breaks, indentations, and breathing room.
 */
function paginatePoetry(writing, settings) {
  const content = (writing.content || '').trim();
  const rawStanzas = content.split(/\n\s*\n/).filter(s => s.trim().length > 0).map(s => s.trim());

  const measured = measureDomBlocks(writing, rawStanzas, true);
  let balanced;

  if (measured) {
    applyUniformBookPageHeight(measured.targetCardHeight);
    balanced = partitionBalancedBlocks(
      measured.blocks,
      measured.costs,
      measured.firstTarget,
      measured.subsequentTarget,
      measured.closingReserve,
      true
    );
  } else {
    const budget = estimateVisualLineBudget(settings);
    const blocks = [];
    for (const s of rawStanzas) {
      blocks.push(...splitOversizedPoetryBlock(s, budget.subsequentTarget, (txt) => estimateBlockLineCost(txt, true, budget)));
    }
    const costs = blocks.map(b => estimateBlockLineCost(b, true, budget));
    balanced = partitionBalancedBlocks(
      blocks,
      costs,
      budget.firstTarget,
      budget.subsequentTarget,
      budget.closingReserve,
      true
    );
  }

  return balanced.map(page => ({
    stanzas: page.items,
    startBlockIndex: page.startBlockIndex,
    endBlockIndex: page.endBlockIndex,
    isCover: page.isCover
  }));
}

// -----------------------------------------------------------------------------
// Reader Page Assembly & Rendering
// -----------------------------------------------------------------------------

function renderReaderLoadFailure({ container, isUnfinished = false, isNotFound = false, onRetry = null }) {
  const backHref = isUnfinished ? '#unfinished' : '#prose';
  const backLabel = isUnfinished ? 'Browse Unfinished Tales' : 'Return to Library';

  if (isNotFound) {
    container.innerHTML = `
      <div class="empty-state" style="padding: 4rem 1rem; text-align: center;">
        <span class="empty-icon" style="font-size: 2.5rem;">🥀</span>
        <h3 style="font-family: var(--font-serif); font-size: 1.5rem; margin: 1rem 0 0.5rem;">
          ${isUnfinished ? 'Unfinished tale could not be opened' : 'Folio could not be opened'}
        </h3>
        <p style="color: var(--text-secondary); max-width: 440px; margin: 0 auto 1.5rem;">
          This manuscript may have been returned to the archive or moved to a different shelf.
        </p>
        <a href="${backHref}" class="btn btn-primary btn-sm">${backLabel}</a>
      </div>
    `;
    return;
  }

  container.innerHTML = `
    <div class="error-state" style="max-width: 560px; margin: 4rem auto; text-align: center;">
      <span class="error-icon">🕯️</span>
      <h3>${isUnfinished ? 'Could not load unfinished tale' : 'Could not load folio'}</h3>
      <p>The literary library is temporarily unreachable. Please try again.</p>
      <div style="display: inline-flex; gap: 0.65rem; flex-wrap: wrap; justify-content: center;">
        <button type="button" class="btn btn-secondary btn-sm" id="retryReaderLoadBtn">↻ Try Again</button>
        <a href="${backHref}" class="btn btn-outline btn-sm">${backLabel}</a>
      </div>
    </div>
  `;
  document.getElementById('retryReaderLoadBtn')?.addEventListener('click', () => {
    if (typeof onRetry === 'function') onRetry();
  });
}

function synchronizeReaderTheme() {
  const docTheme = document.documentElement.getAttribute('data-theme') || 'light';
  if (docTheme === 'dark' && readerState.settings.theme !== 'dark') {
    readerState.settings.theme = 'dark';
    saveSettings(readerState.settings);
  } else if (readerState.settings.theme === 'dark' && docTheme !== 'dark') {
    applyTheme('dark');
  }
}

/**
 * Opens a completed Short Story or Poem in the Digital Book Reader
 */
export async function openBookReader(id) {
  const container = document.getElementById('readingPageContent');
  if (!container) return;

  const loadSeq = ++activeReaderLoadSeq;

  container.innerHTML = `
    <div style="text-align: center; padding: 5rem 1rem;">
      <span class="empty-icon" style="font-size: 2.2rem; display: block; margin-bottom: 1rem; animation: pulse 2s infinite ease-in-out;">📖</span>
      <p style="font-family: var(--font-serif); font-size: 1.15rem; color: var(--text-muted); font-style: italic;">
        Opening the volume &amp; preparing the folio...
      </p>
    </div>
  `;

  try {
    const writing = await API.getWritingById(id);
    if (loadSeq !== activeReaderLoadSeq) return;

    if (!writing) {
      renderReaderLoadFailure({ container, isUnfinished: false, isNotFound: true });
      return;
    }

    clearTurnAnimations();
    readerState.activeEndingId = null;
    readerState.isUnfinished = false;
    readerState.story = null;
    readerState.endings = [];
    readerState.pages = [];
    readerState.writing = writing;
    readerState.currentPage = 1;

    synchronizeReaderTheme();

    readerState.lastLayoutWidth = 0;
    renderBookInterface();

  } catch (err) {
    if (loadSeq !== activeReaderLoadSeq) return;
    console.error('Error opening reading page:', err);
    renderReaderLoadFailure({
      container,
      isUnfinished: false,
      isNotFound: err?.status === 404,
      onRetry: () => openBookReader(id)
    });
  }
}

/**
 * Opens an Unfinished Story in the Digital Book Reader
 * With intentional stopping point and independent continuations stream
 */
export async function openUnfinishedStoryReader(storyId, focusEndingId = null) {
  const container = document.getElementById('readingPageContent');
  if (!container) return;

  const loadSeq = ++activeReaderLoadSeq;

  container.innerHTML = `
    <div style="text-align: center; padding: 5rem 1rem;">
      <span class="empty-icon" style="font-size: 2.2rem; display: block; margin-bottom: 1rem; animation: pulse 2s infinite ease-in-out;">📖</span>
      <p style="font-family: var(--font-serif); font-size: 1.15rem; color: var(--text-muted); font-style: italic;">
        Opening the unfinished tale &amp; gathering possible futures...
      </p>
    </div>
  `;

  try {
    const story = await API.getStoryById(storyId);
    if (loadSeq !== activeReaderLoadSeq) return;

    if (!story) {
      renderReaderLoadFailure({ container, isUnfinished: true, isNotFound: true });
      return;
    }

    const endings = await API.getStoryEndings(storyId);
    if (loadSeq !== activeReaderLoadSeq) return;

    clearTurnAnimations();
    readerState.activeEndingId = null;
    readerState.isUnfinished = true;
    readerState.story = story;
    readerState.endings = endings || [];
    readerState.pages = [];
    readerState.writing = { ...story, type: 'unfinished_story' };
    readerState.currentPage = 1;

    synchronizeReaderTheme();

    if (focusEndingId) {
      const targetEnding = (readerState.endings || []).find(e => String(e.id) === String(focusEndingId));
      if (targetEnding) {
        openEndingReader(targetEnding.id);
        return;
      }
    }

    readerState.lastLayoutWidth = 0;
    renderBookInterface();

  } catch (err) {
    if (loadSeq !== activeReaderLoadSeq) return;
    console.error('Error opening unfinished story:', err);
    renderReaderLoadFailure({
      container,
      isUnfinished: true,
      isNotFound: err?.status === 404,
      onRetry: () => openUnfinishedStoryReader(storyId)
    });
  }
}

function recalculatePages(anchorBlockIndex = null) {
  const writing = readerState.writing;
  if (!writing) return;

  const currentData = readerState.pages?.[readerState.currentPage - 1];
  const anchor = anchorBlockIndex !== null
    ? anchorBlockIndex
    : (currentData && typeof currentData.startBlockIndex === 'number' ? currentData.startBlockIndex : 0);

  if (writing.type === 'poetry') {
    readerState.pages = paginatePoetry(writing, readerState.settings);
  } else {
    readerState.pages = paginateShortStory(writing, readerState.settings);
  }
  readerState.totalPages = Math.max(1, readerState.pages.length);

  // Restore reading position to whichever recalculated page holds the anchor block
  if (anchor > 0 && readerState.pages.length > 0) {
    const matchIdx = readerState.pages.findIndex(
      p => anchor >= p.startBlockIndex && anchor <= p.endBlockIndex
    );
    if (matchIdx !== -1) {
      readerState.currentPage = matchIdx + 1;
    }
  }

  // Clamp current page
  if (readerState.currentPage > readerState.totalPages) {
    readerState.currentPage = readerState.totalPages;
  } else if (readerState.currentPage < 1) {
    readerState.currentPage = 1;
  }

  lockUniformVolumeHeight(readerState.pages, writing, writing.type === 'poetry');
}

function lockUniformVolumeHeight(pages, writing, isPoem) {
  const standEl = document.getElementById('bookReaderStand');
  const activePageEl = document.getElementById('bookActivePage');
  if (!standEl || !activePageEl || !Array.isArray(pages) || pages.length === 0 || activePageEl.clientWidth < 60) {
    return;
  }

  const probe = document.createElement('article');
  probe.className = 'book-page book-measure-probe';
  probe.setAttribute('aria-hidden', 'true');
  probe.style.width = `${activePageEl.clientWidth}px`;

  const probeHeader = document.createElement('header');
  const probeBody = document.createElement('main');
  probeBody.className = 'book-page-body';
  probe.appendChild(probeHeader);
  probe.appendChild(probeBody);
  standEl.appendChild(probe);

  try {
    const activeStyle = window.getComputedStyle(activePageEl);
    const padBorderChrome = (parseFloat(activeStyle.paddingTop) || 0)
      + (parseFloat(activeStyle.paddingBottom) || 0)
      + (parseFloat(activeStyle.borderTopWidth) || 0)
      + (parseFloat(activeStyle.borderBottomWidth) || 0);
    const footerEl = document.getElementById('bookPageFooter');
    const footerHeight = footerEl
      ? (footerEl.getBoundingClientRect().height || 48) + (parseFloat(window.getComputedStyle(footerEl).marginTop) || 20)
      : 68;

    const currentMin = parseFloat(standEl.style.getPropertyValue('--book-page-height')) || 0;
    let maxTotal = currentMin;

    for (let i = 0; i < pages.length; i++) {
      const pageData = pages[i];
      const isFirst = i === 0;
      const isLast = i === pages.length - 1;
      probeHeader.innerHTML = isFirst ? renderCoverHeaderMarkup(writing) : renderRunningHeaderMarkup(writing);

      if (isPoem) {
        const stanzasHtml = (pageData.stanzas || []).map(s => `<div class="poem-stanza">${escapeHtml(s)}</div>`).join('');
        probeBody.innerHTML = `<div class="poetry-page-content ${isFirst ? 'page-first' : ''}">${stanzasHtml}${isLast ? renderBookColophon(writing) : ''}</div>`;
      } else {
        const paragraphsHtml = renderProseBlocksMarkup(pageData.paragraphs || []);
        if (readerState.isUnfinished && isLast) {
          probeBody.innerHTML = `
            <div class="story-page-content ${isFirst ? 'page-first' : ''}">
              ${paragraphsHtml}
              <div class="unfinished-stopping-marker"><span class="stopping-text">— The scene pauses here —</span></div>
              <div class="continuation-callout">
                <h3 class="continuation-question">What happens next?</h3>
                <p class="continuation-prompt">The original writer paused their quill here, leaving the path open for your imagination.</p>
                <button class="btn btn-primary continuation-cta-btn">Continue this story ✍️</button>
              </div>
            </div>
          `;
        } else {
          probeBody.innerHTML = `<div class="story-page-content ${isFirst ? 'page-first' : ''}">${paragraphsHtml}${isLast && !readerState.isUnfinished ? renderBookColophon(writing) : ''}</div>`;
        }
      }

      const headerH = probeHeader.getBoundingClientRect().height || probeHeader.offsetHeight || 0;
      const bodyH = probeBody.getBoundingClientRect().height || probeBody.offsetHeight || 0;
      const totalH = Math.ceil(padBorderChrome + footerHeight + headerH + bodyH);
      if (totalH > maxTotal) {
        maxTotal = totalH;
      }
    }

    if (maxTotal > 0) {
      applyUniformBookPageHeight(maxTotal);
    }
  } finally {
    probe.remove();
  }
}

function renderBookInterface() {
  const container = document.getElementById('readingPageContent');
  const writing = readerState.writing;
  if (!container || !writing) return;

  const isDark = readerState.settings.theme === 'dark';
  if (isDark) {
    document.body.classList.add('reader-night-active');
    document.getElementById('readingView')?.classList.add('reading-view-dark');
  } else {
    document.body.classList.remove('reader-night-active');
    document.getElementById('readingView')?.classList.remove('reading-view-dark');
  }

  const isUnfinished = readerState.isUnfinished;
  const isPoem = writing.type === 'poetry';

  let shelfHash = '#prose';
  let shelfLabel = 'Short Stories';
  if (isUnfinished) {
    shelfHash = '#unfinished';
    shelfLabel = 'Unfinished Tales';
  } else if (isPoem) {
    shelfHash = '#poetry';
    shelfLabel = 'Poetry Alcove';
  }

  const currentUser = getCurrentUser();
  const isOwner = currentUser && (
    (writing && (currentUser.id === writing.user_id || currentUser.username === writing.author_username)) ||
    (readerState.story && (currentUser.id === readerState.story.user_id || currentUser.username === readerState.story.author_username))
  );

  const workTarget = isUnfinished ? readerState.story : writing;
  const workContentType = isUnfinished ? 'story' : 'writing';
  const workLikesCount = Number(workTarget?.likes_count) || 0;
  const workLiked = Boolean(workTarget?.liked_by_me);

  // Build the complete digital book viewport HTML
  container.innerHTML = `
    <div class="reader-viewport book-theme-${readerState.settings.theme}" id="readerViewport">
      
      <!-- Top Navigation & Aesthetic Toolbar -->
      <nav class="reader-top-bar" aria-label="Reading Controls">
        <a href="${shelfHash}" class="reader-shelf-link" id="readerBackLink">
          <span>← Back to ${shelfLabel}</span>
        </a>

        <div class="reader-controls-cluster">
          <!-- Font Family Selector (Times New Roman default) -->
          <select id="readerFontSelect" class="reader-select" title="Literary Typeface">
            <option value="times" ${readerState.settings.fontFamily === 'times' ? 'selected' : ''}>Times New Roman (Default)</option>
            <option value="georgia" ${readerState.settings.fontFamily === 'georgia' ? 'selected' : ''}>Georgia</option>
            <option value="garamond" ${readerState.settings.fontFamily === 'garamond' ? 'selected' : ''}>EB Garamond</option>
            <option value="palatino" ${readerState.settings.fontFamily === 'palatino' ? 'selected' : ''}>Palatino</option>
          </select>

          <!-- Font Size Step Controls -->
          <div style="display: inline-flex; align-items: center; gap: 2px;">
            <button id="readerFontDown" class="reader-btn" title="Decrease font size">A-</button>
            <button id="readerFontUp" class="reader-btn" title="Increase font size">A+</button>
          </div>

          <div class="reader-divider-vert"></div>

          <!-- Page Width / Density Selector -->
          <select id="readerDensitySelect" class="reader-select" title="Page Density / Width">
            <option value="compact" ${readerState.settings.density === 'compact' ? 'selected' : ''}>Compact</option>
            <option value="standard" ${readerState.settings.density === 'standard' ? 'selected' : ''}>Standard</option>
            <option value="wide" ${readerState.settings.density === 'wide' ? 'selected' : ''}>Wide Folio</option>
          </select>

          <div class="reader-divider-vert"></div>

          <!-- Reading Mode (Warm Paper / Night Charcoal) -->
          <button id="readerThemeToggle" class="reader-btn" title="${readerState.settings.theme === 'light' ? 'Switch to Night Charcoal reading mode' : 'Switch to Warm Paper reading mode'}">
            ${readerState.settings.theme === 'light' ? '🌙 Night Mode' : '☀️ Paper Mode'}
          </button>

          <!-- Optional Page-Turn Sound (OFF by default) -->
          <button id="readerSoundToggle" class="reader-btn" title="Toggle page-turn sound (Sound is OFF by default)">
            ${readerState.settings.soundEnabled ? '🔊 Sound On' : '🔇 Sound Off'}
          </button>

          <!-- Like Work Button -->
          <button
            id="readerLikeWorkBtn"
            class="btn-like-continuation reader-like-btn${workLiked ? ' liked' : ''}"
            data-action="like-work"
            data-content-type="${workContentType}"
            data-id="${workTarget?.id || ''}"
            data-liked="${workLiked ? '1' : '0'}"
            aria-pressed="${workLiked ? 'true' : 'false'}"
            title="${workLiked ? 'Unlike this piece' : 'Like this piece'}"
            aria-label="${workLiked ? 'Unlike' : 'Like'} this piece"
          >
            <span class="like-heart" aria-hidden="true">${workLiked ? '♥' : '♡'}</span>
            <span
              class="like-count"
              id="readerLikeCount"
              data-action="view-likers"
              data-content-type="${workContentType}"
              data-id="${workTarget?.id || ''}"
              role="button"
              tabindex="0"
              title="View who liked this"
            >${workLikesCount}</span>
          </button>

          <!-- Share Work Button -->
          <button id="readerShareWorkBtn" class="reader-btn" title="Share this manuscript">
            <span>🔗 Share</span>
          </button>

          ${isOwner ? `
            <div class="reader-divider-vert"></div>
            <button id="readerEditManuscriptBtn" class="reader-btn" title="Edit this manuscript" style="color: var(--accent); font-weight: 600;">
              <span>✏️ Edit Manuscript</span>
            </button>
            <button id="readerDeleteManuscriptBtn" class="reader-btn" title="Delete this manuscript" style="color: #c0392b;">
              <span>🗑️ Delete</span>
            </button>
          ` : ''}
        </div>
      </nav>

      <!-- The Digital Book Stand -->
      <div class="book-reader density-${readerState.settings.density} book-font-${readerState.settings.fontFamily} book-size-${readerState.settings.fontSize}" id="bookReaderStand">
        
        <!-- Left Side Floating Turn Arrow -->
        <button class="book-turn-arrow prev-arrow" id="bookSidePrevBtn" title="Previous page (or Left Arrow key)">
          ‹
        </button>

        <!-- The Book Page Leaf -->
        <article class="book-page" id="bookActivePage" role="region" aria-label="Book Page">
          <div class="book-spine-gutter"></div>
          <div class="book-ribbon"></div>

          <!-- Header / Running Header Container -->
          <header id="bookPageHeader">
            <!-- Injected by renderCurrentPageContent -->
          </header>

          <!-- Page Body Text (Stories, Poetry, or Unfinished Tales) -->
          <main class="book-page-body" id="bookPageBody">
            <!-- Injected by renderCurrentPageContent -->
          </main>

          <!-- Book Page Footer & Progress -->
          <footer class="book-page-footer" id="bookPageFooter">
            <div class="book-progress-track">
              <div class="book-progress-bar" id="bookProgressBar" style="width: 0%;"></div>
            </div>
            <div class="book-page-number" id="bookPageNumberLabel">
              <!-- Page number rendered dynamically -->
            </div>
          </footer>
        </article>

        <!-- Right Side Floating Turn Arrow -->
        <button class="book-turn-arrow next-arrow" id="bookSideNextBtn" title="Next page (or Right Arrow key)">
          ›
        </button>
      </div>

      <!-- Bottom Navigation Bar & Mobile Touch Controls -->
      <div class="reader-bottom-nav">
        <button class="book-nav-btn" id="bookBottomPrevBtn">
          <span>‹ Previous Page</span>
        </button>

        <div class="reader-progress-label" id="readerProgressSummary">
          <!-- Summary label -->
        </div>

        <button class="book-nav-btn" id="bookBottomNextBtn">
          <span>Next Page ›</span>
        </button>

        <div class="reader-nav-hint">
          Tip: You can also use the ← and → arrow keys, or click the side arrows to turn pages.
        </div>
      </div>

      ${isUnfinished ? `
        <!-- In-Page Continuation Quill Box (Revealed when 'Continue this story' is clicked) -->
        <div class="continuation-editor-card" id="continuationEditorSection" style="display: none;">
          <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 0.5rem; flex-wrap: wrap; gap: 0.5rem;">
            <h3 class="continuation-editor-title">✍️ Pen Your Continuation</h3>
            <span class="badge badge-unfinished">Independent Possible Future</span>
          </div>
          <p class="continuation-editor-subtitle">
            Weave your continuation from where <strong>@${escapeHtml(readerState.story.author_username)}</strong> stopped. Your writing stands as an independent possible future for this tale, preserving the original story intact.
          </p>
          <form id="continuationForm">
            <textarea 
              id="continuationTextInput" 
              class="continuation-textarea" 
              placeholder="Pick up the quill... What happens next? Describe the next events, atmosphere, dialogue, or revelation..." 
              rows="7" 
              required></textarea>
            
            <div class="continuation-editor-actions">
              <button type="button" class="btn btn-outline btn-sm" id="cancelContinuationBtn">
                Cancel
              </button>
              <button type="submit" class="btn btn-primary btn-sm" id="submitContinuationBtn">
                Publish Continuation ✦
              </button>
            </div>
          </form>
        </div>

        <!-- Continuations Stream (Possible Futures) -->
        <div id="continuationsSectionContainer"></div>
      ` : ''}

    </div>
  `;

  // Attach controls, compute layout-aware pages now that the book container is mounted, and render Page 1
  clearTurnAnimations();
  bindReaderEvents();
  recalculatePages();
  readerState.lastLayoutWidth = document.getElementById('bookActivePage')?.clientWidth || 0;
  renderCurrentPageContent();

  if (isUnfinished) {
    setupContinuationForm();
    renderContinuationsSection();
  }
}

function renderCoverHeaderMarkup(writing) {
  const isPoem = writing.type === 'poetry';
  const isUnfinished = readerState.isUnfinished;
  const formattedDate = formatDate(writing.created_at);
  const readTime = isPoem ? 'Verse' : `${estimateReadTime(writing.content)} min read`;

  if (isUnfinished) {
    const endingsCount = (readerState.endings || []).length;
    return `
      <div class="book-cover-header">
        <span class="book-genre-badge badge-unfinished">
          ✨ Unfinished Story • Awaiting Continuations
        </span>

        <h1 class="book-title">${escapeHtml(writing.title)}</h1>

        <div class="book-author-line">
          <span class="book-author-label">Original writer:</span>
          <button class="book-author-btn" data-writer="${escapeHtml(writing.author_username)}" title="View ${escapeHtml(writing.author_username)}'s profile">
            <span class="book-author-avatar">${writing.author_username.charAt(0).toUpperCase()}</span>
            <span>@${escapeHtml(writing.author_username)}</span>
          </button>
          <span class="book-meta-details">• ${formattedDate}</span>
          <span class="book-meta-details">• ☕ ${readTime}</span>
          <span class="book-meta-details book-continuation-count">• 🔮 ${endingsCount} ${endingsCount === 1 ? 'continuation' : 'continuations'}</span>
        </div>

        <span class="book-fleuron">❧</span>
      </div>
    `;
  }

  return `
    <div class="book-cover-header">
      <span class="book-genre-badge">
        ${isPoem ? '✦ Poem &amp; Verse' : '✦ Short Story'}
      </span>

      <h1 class="book-title">${escapeHtml(writing.title)}</h1>

      <div class="book-author-line">
        <span class="book-author-label">Penned by:</span>
        <button class="book-author-btn" data-writer="${escapeHtml(writing.author_username)}" title="View ${escapeHtml(writing.author_username)}'s profile">
          <span class="book-author-avatar">${writing.author_username.charAt(0).toUpperCase()}</span>
          <span>@${escapeHtml(writing.author_username)}</span>
        </button>
        <span class="book-meta-details">• ${formattedDate}</span>
        <span class="book-meta-details">• ☕ ${readTime}</span>
      </div>

      <span class="book-fleuron">❧</span>
    </div>
  `;
}

function renderRunningHeaderMarkup(writing) {
  const isUnfinished = readerState.isUnfinished;
  return `
    <div class="book-running-header">
      <span class="book-running-title">${escapeHtml(writing.title)}</span>
      <span class="book-running-author">${isUnfinished ? 'Original writer: @' : 'by '}${escapeHtml(writing.author_username)}</span>
    </div>
  `;
}

function renderCurrentPageContent() {
  const writing = readerState.writing;
  const pageIdx = readerState.currentPage - 1;
  const pageData = readerState.pages[pageIdx];
  const isPoem = writing.type === 'poetry';
  const isUnfinished = readerState.isUnfinished;

  const pageEl = document.getElementById('bookActivePage');
  const headerEl = document.getElementById('bookPageHeader');
  const bodyEl = document.getElementById('bookPageBody');
  const footerNumberEl = document.getElementById('bookPageNumberLabel');
  const progressBarEl = document.getElementById('bookProgressBar');
  const progressSummaryEl = document.getElementById('readerProgressSummary');

  const prevBtnSide = document.getElementById('bookSidePrevBtn');
  const nextBtnSide = document.getElementById('bookSideNextBtn');
  const prevBtnBottom = document.getElementById('bookBottomPrevBtn');
  const nextBtnBottom = document.getElementById('bookBottomNextBtn');

  if (!pageEl || !pageData) return;

  // 1. Render Header (Page 1 has prominent title/author cover; subsequent pages have running header)
  if (readerState.currentPage === 1) {
    headerEl.innerHTML = renderCoverHeaderMarkup(writing);
  } else {
    headerEl.innerHTML = renderRunningHeaderMarkup(writing);
  }

  // 2. Render Page Body
  const isLastPage = readerState.currentPage === readerState.totalPages;

  if (isPoem) {
    const stanzasHtml = (pageData.stanzas || []).map(stanza => `
      <div class="poem-stanza">${escapeHtml(stanza)}</div>
    `).join('');

    bodyEl.innerHTML = `
      <div class="poetry-page-content ${readerState.currentPage === 1 ? 'page-first' : ''}">
        ${stanzasHtml}
        ${isLastPage ? renderBookColophon(writing) : ''}
      </div>
    `;
  } else {
    const paragraphsHtml = renderProseBlocksMarkup(pageData.paragraphs || []);

    if (isUnfinished && isLastPage) {
      bodyEl.innerHTML = `
        <div class="story-page-content ${readerState.currentPage === 1 ? 'page-first' : ''}">
          ${paragraphsHtml}

          <!-- Intentional Stopping Point Marker -->
          <div class="unfinished-stopping-marker">
            <span class="stopping-rule"></span>
            <span class="stopping-text">— The scene pauses here —</span>
            <span class="stopping-rule"></span>
          </div>

          <!-- What Happens Next Callout -->
          <div class="continuation-callout">
            <h3 class="continuation-question">What happens next?</h3>
            <p class="continuation-prompt">
              The original writer paused their quill here, leaving the path open for your imagination.
            </p>
            <button class="btn btn-primary continuation-cta-btn" id="openContinuationFormBtn">
              Continue this story ✍️
            </button>
          </div>
        </div>
      `;

      // Connect button on the final page
      document.getElementById('openContinuationFormBtn')?.addEventListener('click', triggerContinueStory);

    } else {
      bodyEl.innerHTML = `
        <div class="story-page-content ${readerState.currentPage === 1 ? 'page-first' : ''}">
          ${paragraphsHtml}
          ${isLastPage && !isUnfinished ? renderBookColophon(writing) : ''}
        </div>
      `;
    }
  }

  // 3. Update Progress and Page Numbers
  const progressPercent = Math.round((readerState.currentPage / readerState.totalPages) * 100);
  if (progressBarEl) {
    progressBarEl.style.width = `${progressPercent}%`;
  }

  if (footerNumberEl) {
    footerNumberEl.textContent = `— Page ${readerState.currentPage} of ${readerState.totalPages} —`;
  }

  if (progressSummaryEl) {
    progressSummaryEl.textContent = `Page ${readerState.currentPage} of ${readerState.totalPages} • ${progressPercent}% completed`;
  }

  // 4. Update Navigation Button States
  const isFirst = readerState.currentPage === 1;

  if (prevBtnSide) prevBtnSide.disabled = isFirst;
  if (prevBtnBottom) prevBtnBottom.disabled = isFirst;

  if (nextBtnSide) nextBtnSide.disabled = isLastPage;
  if (nextBtnBottom) {
    if (isLastPage) {
      nextBtnBottom.textContent = isUnfinished ? 'Reached Stopping Point ✦' : 'Finished Reading ✦';
      nextBtnBottom.disabled = false;
    } else {
      nextBtnBottom.textContent = 'Next Page ›';
      nextBtnBottom.disabled = false;
    }
  }
}

function renderBookColophon(writing) {
  return `
    <div class="book-colophon">
      <div class="book-colophon-fin">❦ Fin ❦</div>
      <div class="book-author-card">
        <div style="display: flex; align-items: center; gap: 0.75rem;">
          <div class="book-author-avatar" style="width: 40px; height: 40px; font-size: 1.1rem;">
            ${writing.author_username.charAt(0).toUpperCase()}
          </div>
          <div>
            <div style="font-weight: 700; font-family: var(--font-serif); font-size: 1.05rem;">
              ${escapeHtml(writing.author_username)}
            </div>
            <div style="font-size: 0.8rem; color: var(--text-secondary); max-width: 320px;">
              ${writing.author_bio ? escapeHtml(writing.author_bio) : 'Writing thoughtful literary works in Hearth & Folio.'}
            </div>
          </div>
        </div>

        <button class="btn btn-outline btn-sm" data-writer="${escapeHtml(writing.author_username)}">
          View Writer Profile →
        </button>
      </div>
    </div>
  `;
}

// -----------------------------------------------------------------------------
// Unfinished Stories: Continuations (Possible Futures) Stream
// -----------------------------------------------------------------------------

/**
 * Shared helper: share a URL using native share sheet on mobile if available,
 * otherwise copy to clipboard, with a final prompt fallback.
 */
function shareContent({ title, text, url, copyToast = 'Link copied to clipboard!' }) {
  if (navigator.share && typeof navigator.share === 'function') {
    navigator.share({ title, text, url }).catch(err => {
      if (err && err.name !== 'AbortError') {
        // Fall back to clipboard if share fails for a non-cancel reason
        copyToClipboard(url, copyToast);
      }
    });
  } else {
    copyToClipboard(url, copyToast);
  }
}

function copyToClipboard(text, toastMsg) {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    navigator.clipboard.writeText(text)
      .then(() => showToast(toastMsg, 'success'))
      .catch(() => showToast('Could not copy automatically. Copy the link: ' + text, 'info'));
  } else {
    showToast('Copy the link: ' + text, 'info');
  }
}

function renderContinuationsSection() {
  const container = document.getElementById('continuationsSectionContainer');
  if (!container || !readerState.isUnfinished) return;

  const story = readerState.story;
  const endings = readerState.endings || [];
  const currentUser = getCurrentUser();

  let continuationsHtml = '';
  if (endings.length === 0) {
    continuationsHtml = `
      <div class="empty-state" style="padding: 3rem 1.5rem; text-align: center; background-color: var(--bg-surface); border: 1px dashed var(--border-color); border-radius: var(--radius-lg);">
        <span class="empty-icon" style="font-size: 2.2rem; display: block; margin-bottom: 0.75rem;">📜</span>
        <h4 style="font-family: var(--font-serif); font-size: 1.3rem; margin-bottom: 0.5rem;">No continuations have been penned yet</h4>
        <p style="color: var(--text-secondary); max-width: 440px; margin: 0 auto 1.5rem; font-size: 0.95rem;">
          The ink is still fresh at the crossroads. Be the first writer to imagine what happens next!
        </p>
        <button class="btn btn-primary btn-sm" id="emptyStateContinueBtn">
          Pen the First Continuation ✍️
        </button>
      </div>
    `;
  } else {
    const isMobile = typeof window !== 'undefined' && window.innerWidth <= 640;
    continuationsHtml = endings.map((ending, idx) => {
      const isOwner = currentUser && (currentUser.id === ending.user_id || currentUser.username === ending.author_username);
      const dateFormatted = formatDate(ending.created_at);
      const likesCount = Number(ending.likes_count) || 0;
      const likedByMe = Boolean(ending.liked_by_me);
      const pageCount = paginateContinuation(ending.content, {
        isMobile,
        maxChars: isMobile ? 360 : 540,
        maxParagraphs: isMobile ? 4 : 5
      }).length;

      return `
        <article class="continuation-card continuation-preview-card" data-ending-id="${ending.id}">
          <div class="continuation-card-header">
            <div class="continuation-attribution-bar">
              <div class="attr-unit">
                <span class="attr-tag">Original writer:</span>
                <button class="author-pill" data-writer="${escapeHtml(story.author_username)}" title="View ${escapeHtml(story.author_username)}'s profile">
                  <span class="author-avatar">${story.author_username.charAt(0).toUpperCase()}</span>
                  <span>@${escapeHtml(story.author_username)}</span>
                </button>
              </div>
              <span class="attr-divider-arrow">→</span>
              <div class="attr-unit">
                <span class="attr-tag">Continued by:</span>
                <button class="author-pill author-pill-continued" data-writer="${escapeHtml(ending.author_username)}" title="View ${escapeHtml(ending.author_username)}'s profile">
                  <span class="author-avatar">${ending.author_username.charAt(0).toUpperCase()}</span>
                  <span>@${escapeHtml(ending.author_username)}</span>
                </button>
              </div>
            </div>

            <span class="continuation-badge-pill">
              🔮 Possible Future #${idx + 1}
            </span>
          </div>

          <div class="continuation-preview-excerpt" id="endingText-${ending.id}" data-action="open-ending-reader" data-id="${ending.id}" dir="auto">
            ${escapeHtml(ending.content)}
          </div>

          <div class="continuation-footer-bar">
            <div class="continuation-preview-meta">
              <span>Penned on ${dateFormatted}</span>
              <span class="ending-page-count-pill">• ${pageCount} ${pageCount === 1 ? 'page' : 'pages'}</span>
            </div>
            <div style="display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap;">
              <button
                class="btn-like-continuation${likedByMe ? ' liked' : ''}"
                data-action="like-ending"
                data-content-type="ending"
                data-id="${ending.id}"
                data-liked="${likedByMe ? '1' : '0'}"
                aria-pressed="${likedByMe ? 'true' : 'false'}"
                title="${likedByMe ? 'Unlike this continuation' : 'Like this continuation'}"
                aria-label="${likedByMe ? 'Unlike' : 'Like'} continuation"
              >
                <span class="like-heart" aria-hidden="true">${likedByMe ? '♥' : '♡'}</span>
                <span
                  class="like-count"
                  data-ending-likes="${ending.id}"
                  data-action="view-likers"
                  data-content-type="ending"
                  data-id="${ending.id}"
                  role="button"
                  tabindex="0"
                  title="View who liked this"
                >${likesCount}</span>
              </button>
              <button
                class="btn btn-outline btn-sm"
                data-action="share-ending"
                data-id="${ending.id}"
                data-story-id="${story.id}"
                title="Share this continuation"
              >🔗 Share</button>
              ${isOwner ? `
                <button class="btn btn-outline btn-sm" data-action="edit-ending" data-id="${ending.id}">Edit</button>
                <button class="btn btn-outline btn-sm" data-action="delete-ending" data-id="${ending.id}" style="color: #c0392b; border-color: rgba(192,57,43,0.3);">Delete</button>
              ` : ''}
              <button
                type="button"
                class="btn btn-secondary btn-sm"
                data-action="open-ending-reader"
                data-id="${ending.id}"
              >Read Ending →</button>
            </div>
          </div>
        </article>
      `;
    }).join('');
  }

  container.innerHTML = `
    <section class="continuations-section" id="continuationsSection">
      <div class="continuations-header-bar">
        <div>
          <h2 class="continuations-heading">🔮 Possible Futures &amp; Continuations (${endings.length})</h2>
          <p class="continuations-subheading">
            Independent continuations woven by fellow writers. Each path envisions a different future branching from the original stopping point.
          </p>
        </div>
        <button class="btn btn-primary btn-sm" id="sectionContinueBtn">
          Continue this story ✍️
        </button>
      </div>

      <div class="continuations-list">
        ${continuationsHtml}
      </div>
    </section>
  `;

  // Attach continuation buttons inside this section
  document.getElementById('sectionContinueBtn')?.addEventListener('click', triggerContinueStory);
  document.getElementById('emptyStateContinueBtn')?.addEventListener('click', triggerContinueStory);

  // Open Dedicated Vertical Ending Reader on preview click
  container.querySelectorAll('[data-action="open-ending-reader"]').forEach(el => {
    el.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      openEndingReader(el.dataset.id);
    });
  });

  container.querySelectorAll('.continuation-preview-card').forEach(card => {
    card.addEventListener('click', (e) => {
      if (e.target.closest('button, a, [data-writer], [data-action="view-likers"]')) return;
      openEndingReader(card.dataset.endingId);
    });
  });

  // Attach Edit / Delete listeners
  container.querySelectorAll('[data-action="edit-ending"]').forEach(btn => {
    btn.addEventListener('click', () => handleEditEnding(btn.dataset.id));
  });

  container.querySelectorAll('[data-action="delete-ending"]').forEach(btn => {
    btn.addEventListener('click', () => handleDeleteEnding(btn.dataset.id));
  });

  // Attach Like & View-Likers listeners
  container.querySelectorAll('[data-action="like-ending"]').forEach(btn => {
    bindLikersTrigger(btn);
    btn.addEventListener('click', () => handleLikeToggle(btn, {
      onSuccess: (res) => {
        const target = readerState.endings.find(e => String(e.id) === String(btn.dataset.id));
        if (target) {
          target.likes_count = res.likes_count;
          target.liked_by_me = res.liked_by_me;
        }
      }
    }));
  });

  // Attach Share-ending listeners
  container.querySelectorAll('[data-action="share-ending"]').forEach(btn => {
    btn.addEventListener('click', () => {
      const storyId = btn.dataset.storyId;
      const endingId = btn.dataset.id;
      const shareUrl = `${window.location.origin}/share/story/${encodeURIComponent(storyId)}/ending/${encodeURIComponent(endingId)}`;
      shareContent({
        title: `Continuation of "${readerState.story?.title || 'an unfinished story'}"`,
        text: 'Read this continuation on The Hearth & Folio',
        url: shareUrl,
        copyToast: 'Continuation link copied to clipboard!'
      });
    });
  });
}

function triggerContinueStory() {
  const user = getCurrentUser();
  if (!user) {
    showToast('Please sign in to write your continuation to this tale.', 'info');
    openAuthModal('login');
    return;
  }
  const editorCard = document.getElementById('continuationEditorSection');
  if (editorCard) {
    editorCard.style.display = 'block';
    editorCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
    document.getElementById('continuationTextInput')?.focus();
  }
}

function setupContinuationForm() {
  const form = document.getElementById('continuationForm');
  const cancelBtn = document.getElementById('cancelContinuationBtn');

  if (cancelBtn) {
    cancelBtn.addEventListener('click', () => {
      const editorCard = document.getElementById('continuationEditorSection');
      if (editorCard) editorCard.style.display = 'none';
    });
  }

  if (form) {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const input = document.getElementById('continuationTextInput');
      const submitBtn = document.getElementById('submitContinuationBtn');
      const content = input?.value.trim();

      if (!content || content.length < 5) {
        showToast('Please write a slightly longer continuation (at least 5 characters).', 'error');
        return;
      }

      submitBtn.disabled = true;
      submitBtn.textContent = 'Publishing continuation...';

      try {
        const res = await API.submitEnding(readerState.story.id, content);
        if (res.success || res.ending) {
          showToast('Your continuation has been published as an independent possible future! ✦', 'success');
          input.value = '';
          const editorCard = document.getElementById('continuationEditorSection');
          if (editorCard) editorCard.style.display = 'none';

          // Fetch fresh list of endings and update both continuations and reader cover count
          const updatedEndings = await API.getStoryEndings(readerState.story.id);
          readerState.endings = updatedEndings;
          if (readerState.story) {
            readerState.story.endings_count = updatedEndings.length;
          }
          renderContinuationsSection();
          renderCurrentPageContent();

          // Smoothly scroll down to the newly added continuation
          const continuationsEl = document.getElementById('continuationsSection');
          if (continuationsEl) {
            continuationsEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
        } else {
          showToast(res.message || 'Could not submit continuation.', 'error');
        }
      } catch (err) {
        showToast('Failed to submit continuation. Please try again.', 'error');
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Publish Continuation ✦';
      }
    });
  }
}

async function handleEditEnding(endingId) {
  const ending = readerState.endings.find(e => String(e.id) === String(endingId));
  if (!ending) return;

  const isInsideDedicatedReader = String(readerState.activeEndingId) === String(endingId);
  const textEl = isInsideDedicatedReader
    ? document.getElementById('bookPageBody')
    : document.getElementById(`endingText-${endingId}`);
  if (!textEl) return;

  textEl.innerHTML = `
    <div style="margin: 0.5rem 0; width: 100%;">
      <textarea id="editEndingInput-${endingId}" class="continuation-textarea" rows="8">${escapeHtml(ending.content)}</textarea>
      <div style="display: flex; justify-content: flex-end; gap: 0.5rem; margin-top: 0.5rem;">
        <button class="btn btn-outline btn-sm" id="cancelEditEnding-${endingId}">Cancel</button>
        <button class="btn btn-primary btn-sm" id="saveEditEnding-${endingId}">Save Changes</button>
      </div>
    </div>
  `;

  document.getElementById(`cancelEditEnding-${endingId}`)?.addEventListener('click', () => {
    if (isInsideDedicatedReader) openEndingReader(endingId);
    else renderContinuationsSection();
  });

  document.getElementById(`saveEditEnding-${endingId}`)?.addEventListener('click', async () => {
    const input = document.getElementById(`editEndingInput-${endingId}`);
    const newContent = input?.value.trim();
    if (!newContent) {
      showToast('Continuation content cannot be empty.', 'error');
      return;
    }

    try {
      const res = await API.updateEnding(readerState.story.id, endingId, newContent);
      if (res.success || res.ending) {
        ending.content = newContent;
        showToast('Continuation updated successfully!', 'success');
        if (isInsideDedicatedReader) openEndingReader(endingId);
        else renderContinuationsSection();
      } else {
        showToast(res.message || 'Could not update continuation.', 'error');
      }
    } catch (err) {
      showToast('Error updating continuation.', 'error');
    }
  });
}

async function handleDeleteEnding(endingId) {
  if (!confirm('Are you sure you want to remove this continuation?')) return;

  try {
    const res = await API.deleteEnding(readerState.story.id, endingId);
    if (res.success) {
      showToast('Continuation removed.', 'info');
      readerState.endings = readerState.endings.filter(e => String(e.id) !== String(endingId));
      if (String(readerState.activeEndingId) === String(endingId)) {
        closeEndingReader();
      } else {
        renderContinuationsSection();
        renderCurrentPageContent();
      }
    } else {
      showToast(res.message || 'Could not delete continuation.', 'error');
    }
  } catch (err) {
    showToast('Error deleting continuation.', 'error');
  }
}

// -----------------------------------------------------------------------------
// Page Navigation & Actions
// -----------------------------------------------------------------------------

function sanitizePageClone(sourceEl) {
  const clone = sourceEl.cloneNode(true);
  clone.removeAttribute('id');
  clone.querySelectorAll('[id]').forEach(el => el.removeAttribute('id'));
  clone.querySelectorAll('button, a, input, textarea, select').forEach(el => el.setAttribute('tabindex', '-1'));
  clone.setAttribute('aria-hidden', 'true');
  return clone;
}

function clearTurnAnimations() {
  if (readerState.turnCleanupTimer) {
    clearTimeout(readerState.turnCleanupTimer);
    readerState.turnCleanupTimer = null;
  }
  if (readerState.curlRafId && typeof window.cancelAnimationFrame === 'function') {
    window.cancelAnimationFrame(readerState.curlRafId);
    readerState.curlRafId = null;
  } else {
    readerState.curlRafId = null;
  }

  const standEl = document.getElementById('bookReaderStand');
  if (standEl) {
    standEl.querySelectorAll('.book-curl-top-leaf, .book-curl-svg-overlay, .book-underlay-old, .book-page-outgoing').forEach(el => {
      if (typeof el.getAnimations === 'function') {
        el.getAnimations().forEach(a => a.cancel());
      }
      el.remove();
    });
    standEl.style.minHeight = '';
  }

  const pageEl = document.getElementById('bookActivePage');
  if (pageEl) {
    pageEl.classList.remove('anim-incoming-next', 'anim-incoming-prev', 'anim-turning-next', 'anim-turning-prev');
    pageEl.style.minHeight = '';
    pageEl.style.width = '';
  }

  readerState.isTurning = false;
}

/**
 * Reflects point (x, y) across line passing through M with unit normal (nx, ny).
 */
function reflectAcrossFold(px, py, mx, my, nx, ny) {
  const dist = (px - mx) * nx + (py - my) * ny;
  return {
    x: px - 2 * dist * nx,
    y: py - 2 * dist * ny
  };
}

/**
 * Computes continuous paper-fold geometry + curved Bezier paths for fold progress u in (0..1).
 * Forward (next): peels bottom-right corner smoothly across to the left spine.
 * Backward (prev): unrolls returning page from left-to-right with a curved cylindrical edge ridge.
 */
function computeCurlGeometry(W, H, u, direction = 'next') {
  if (direction === 'prev') {
    // Returning page unfolds cleanly from left (0) -> right (W) so Page N-1 is readable immediately
    const foldX = u * (W + 48) - 24;
    const tilt = Math.sin(Math.PI * u) * Math.min(72, W * 0.105);
    const bx = foldX;
    const tx = foldX - tilt;

    const bow = Math.sin(Math.PI * u) * Math.min(28, W * 0.042);
    const midX = (bx + tx) / 2;
    const ctrlX = midX + bow;

    const clipPathD = foldX <= 0
      ? 'M 0,0 L 0,0 Z'
      : `M 0,0 L ${Math.min(W, Math.max(0, tx)).toFixed(1)},0 Q ${Math.min(W, Math.max(0, ctrlX)).toFixed(1)},${(H * 0.5).toFixed(1)} ${Math.min(W, Math.max(0, bx)).toFixed(1)},${H} L 0,${H} Z`;

    // Cylindrical rolled lip along the advancing fold edge (stays thin so incoming Page N-1 isn't obscured)
    const rollW = Math.max(4, Math.sin(Math.PI * u) * Math.min(82, W * 0.115));
    const lipRightB = bx + rollW * 0.35;
    const lipRightT = tx + rollW * 0.35;
    const lipLeftB = bx - rollW * 0.72;
    const lipLeftT = tx - rollW * 0.72;
    const lipOuterCtrl = midX + rollW * 0.55 + bow;
    const lipInnerCtrl = midX - rollW * 0.72 + bow * 0.6;

    const flapPathD = `M ${lipLeftB.toFixed(1)},${H} Q ${lipInnerCtrl.toFixed(1)},${(H * 0.5).toFixed(1)} ${lipLeftT.toFixed(1)},0 L ${lipRightT.toFixed(1)},0 Q ${lipOuterCtrl.toFixed(1)},${(H * 0.5).toFixed(1)} ${lipRightB.toFixed(1)},${H} Z`;

    const shW = 16 + Math.sin(Math.PI * u) * 24;
    const shadowPathD = `M ${lipRightB.toFixed(1)},${H} Q ${lipOuterCtrl.toFixed(1)},${(H * 0.5).toFixed(1)} ${lipRightT.toFixed(1)},0 L ${(lipRightT + shW).toFixed(1)},0 L ${(lipRightB + shW).toFixed(1)},${H} Z`;

    return {
      clipPathD,
      flapPathD,
      shadowPathD,
      innerCreasePathD: '',
      gradFrom: { x: midX - rollW * 0.72, y: H * 0.5 },
      gradTo: { x: midX + rollW * 0.35, y: H * 0.5 },
      creaseFrom: { x: midX + rollW * 0.35, y: H * 0.5 },
      creaseTo: { x: midX + rollW * 0.35 + shW, y: H * 0.5 },
      flapOpacity: Math.sin(Math.PI * u) > 0.08 ? Math.min(1, Math.sin(Math.PI * u) * 1.45) : 0
    };
  }

  // Forward turn: bottom-right corner lifts cleanly from u=0 -> sweeps to left spine at u=1
  const px = W - u * (W * 2.02);
  const liftY = Math.max(3, Math.sin(Math.PI * Math.min(1, u * 0.96)) * (H * 0.14) + u * (H * 0.05));
  const py = H - liftY;

  const dx = W - px;
  const dy = H - py;
  const len = Math.hypot(dx, dy) || 1;
  const nx = dx / len;
  const ny = dy / len;

  const mx = (W + px) / 2;
  const my = (H + py) / 2;

  const bx = mx - (ny * (H - my)) / nx;
  const ry = my - (nx * (W - mx)) / ny;

  const bowScale = Math.sin(Math.PI * Math.min(1, u * 1.02)) * Math.min(28, W * 0.04);

  let clipPathD = '';
  let flapPathD = '';
  let shadowPathD = '';
  let innerCreasePathD = '';
  let foldStart = { x: bx, y: H };
  let foldEnd;

  if (ry >= 0) {
    foldEnd = { x: W, y: ry };
    const midF = { x: (bx + W) / 2, y: (H + ry) / 2 };
    const ctrlF = { x: midF.x + nx * bowScale * 0.48, y: midF.y + ny * bowScale * 0.48 };

    clipPathD = `M 0,0 L ${W},0 L ${W},${ry.toFixed(1)} Q ${ctrlF.x.toFixed(1)},${ctrlF.y.toFixed(1)} ${bx.toFixed(1)},${H} L 0,${H} Z`;

    const edgeCtrl = {
      x: (W + px) / 2 - nx * bowScale * 0.85,
      y: (ry + py) / 2 - ny * bowScale * 0.85
    };
    flapPathD = `M ${bx.toFixed(1)},${H} Q ${ctrlF.x.toFixed(1)},${ctrlF.y.toFixed(1)} ${W},${ry.toFixed(1)} Q ${edgeCtrl.x.toFixed(1)},${edgeCtrl.y.toFixed(1)} ${px.toFixed(1)},${py.toFixed(1)} Z`;

    const shOff = 14 + u * 26;
    shadowPathD = `M ${(bx + nx * shOff).toFixed(1)},${H} L ${W},${(ry + ny * shOff).toFixed(1)} L ${W},${ry.toFixed(1)} Q ${ctrlF.x.toFixed(1)},${ctrlF.y.toFixed(1)} ${bx.toFixed(1)},${H} Z`;
    innerCreasePathD = `M ${(bx - nx * 14).toFixed(1)},${H} L ${W},${(ry - ny * 14).toFixed(1)} L ${W},${ry.toFixed(1)} Q ${ctrlF.x.toFixed(1)},${ctrlF.y.toFixed(1)} ${bx.toFixed(1)},${H} Z`;
  } else {
    const tx = mx - (ny * (0 - my)) / nx;
    foldEnd = { x: tx, y: 0 };
    const midF = { x: (bx + tx) / 2, y: H / 2 };
    const ctrlF = { x: midF.x + nx * bowScale * 0.55, y: midF.y + ny * bowScale * 0.55 };

    if (bx <= 0 && tx <= 0) {
      clipPathD = 'M 0,0 L 0,0 Z';
    } else {
      clipPathD = `M 0,0 L ${Math.max(0, tx).toFixed(1)},0 Q ${ctrlF.x.toFixed(1)},${ctrlF.y.toFixed(1)} ${Math.max(0, bx).toFixed(1)},${H} L 0,${H} Z`;
    }

    const rawPTop = reflectAcrossFold(W, 0, mx, my, nx, ny);
    const pTop = { x: rawPTop.x, y: Math.max(-14, rawPTop.y) };
    const outerMid = { x: (pTop.x + px) / 2 - nx * bowScale * 0.85, y: (pTop.y + py) / 2 - ny * bowScale * 0.85 };
    const topCtrl = { x: (tx + pTop.x) / 2, y: (0 + pTop.y) / 2 - Math.abs(ny) * bowScale * 0.45 };
    const botCtrl = { x: (bx + px) / 2, y: (H + py) / 2 + Math.abs(ny) * bowScale * 0.35 };

    flapPathD = `M ${bx.toFixed(1)},${H} Q ${ctrlF.x.toFixed(1)},${ctrlF.y.toFixed(1)} ${tx.toFixed(1)},0 Q ${topCtrl.x.toFixed(1)},${topCtrl.y.toFixed(1)} ${pTop.x.toFixed(1)},${pTop.y.toFixed(1)} Q ${outerMid.x.toFixed(1)},${outerMid.y.toFixed(1)} ${px.toFixed(1)},${py.toFixed(1)} Q ${botCtrl.x.toFixed(1)},${botCtrl.y.toFixed(1)} ${bx.toFixed(1)},${H} Z`;

    const shOff = 18 + u * 28;
    shadowPathD = `M ${bx.toFixed(1)},${H} Q ${ctrlF.x.toFixed(1)},${ctrlF.y.toFixed(1)} ${tx.toFixed(1)},0 L ${(tx + nx * shOff).toFixed(1)},0 L ${(bx + nx * shOff).toFixed(1)},${H} Z`;
    innerCreasePathD = `M ${(bx - nx * 16).toFixed(1)},${H} Q ${(ctrlF.x - nx * 16).toFixed(1)},${ctrlF.y.toFixed(1)} ${(tx - nx * 16).toFixed(1)},0 L ${tx.toFixed(1)},0 Q ${ctrlF.x.toFixed(1)},${ctrlF.y.toFixed(1)} ${bx.toFixed(1)},${H} Z`;
  }

  const gradSpan = Math.max(44, Math.min(len * 0.56, W * 0.44));
  const midFold = { x: (foldStart.x + foldEnd.x) / 2, y: (foldStart.y + foldEnd.y) / 2 };

  return {
    clipPathD,
    flapPathD,
    shadowPathD,
    innerCreasePathD,
    gradFrom: { x: midFold.x, y: midFold.y },
    gradTo: { x: midFold.x - nx * gradSpan, y: midFold.y - ny * gradSpan },
    creaseFrom: { x: midFold.x, y: midFold.y },
    creaseTo: { x: midFold.x + nx * 38, y: midFold.y + ny * 38 },
    flapOpacity: u > 0.88 ? Math.max(0, 1 - (u - 0.88) / 0.12) : 1
  };
}

/**
 * Renders a realistic curved Bezier paper peel + dynamic specular cylindrical shading
 * and moving cast drop shadow using SVG + clip-path synchronized over RAF.
 */
function runCurvedPageCurl(standEl, pageEl, topLeafClone, underlayOldEl, direction, durationMs, pageHOverride = 0) {
  const pageW = pageEl.offsetWidth || pageEl.clientWidth;
  const pageH = Math.max(pageHOverride || 0, pageEl.offsetHeight || 0, 560);

  if (pageW <= 0 || typeof window.requestAnimationFrame !== 'function') {
    return false;
  }

  const isDark = readerState.settings.theme === 'dark';
  const uid = `curl_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  const clipId = `${uid}_clip`;
  const gradId = `${uid}_grad`;
  const shGradId = `${uid}_shgrad`;
  const inGradId = `${uid}_ingrad`;

  topLeafClone.classList.add('book-curl-top-leaf');
  topLeafClone.style.width = `${pageW}px`;
  topLeafClone.style.height = `${pageH}px`;
  topLeafClone.style.clipPath = `url(#${clipId})`;
  topLeafClone.style.webkitClipPath = `url(#${clipId})`;

  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('class', 'book-curl-svg-overlay');
  svg.setAttribute('viewBox', `0 0 ${pageW} ${pageH}`);
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('aria-hidden', 'true');
  svg.style.width = `${pageW}px`;
  svg.style.height = `${pageH}px`;

  const defs = document.createElementNS(svgNS, 'defs');

  const clipEl = document.createElementNS(svgNS, 'clipPath');
  clipEl.setAttribute('id', clipId);
  clipEl.setAttribute('clipPathUnits', 'userSpaceOnUse');
  const clipPathNode = document.createElementNS(svgNS, 'path');
  clipEl.appendChild(clipPathNode);
  defs.appendChild(clipEl);

  const flapGrad = document.createElementNS(svgNS, 'linearGradient');
  flapGrad.setAttribute('id', gradId);
  flapGrad.setAttribute('gradientUnits', 'userSpaceOnUse');
  const stops = isDark
    ? [
      ['0%', '#191614'],
      ['18%', '#2E2823'],
      ['46%', '#3D352E'],
      ['78%', '#25201C'],
      ['100%', '#1D1917']
    ]
    : [
      ['0%', '#DED2C1'],
      ['18%', '#F8F3EA'],
      ['44%', '#FFFDF8'],
      ['78%', '#EEE4D5'],
      ['100%', '#E3D7C5']
    ];
  for (const [offset, color] of stops) {
    const s = document.createElementNS(svgNS, 'stop');
    s.setAttribute('offset', offset);
    s.setAttribute('stop-color', color);
    flapGrad.appendChild(s);
  }
  defs.appendChild(flapGrad);

  const shGrad = document.createElementNS(svgNS, 'linearGradient');
  shGrad.setAttribute('id', shGradId);
  shGrad.setAttribute('gradientUnits', 'userSpaceOnUse');
  const sh1 = document.createElementNS(svgNS, 'stop');
  sh1.setAttribute('offset', '0%');
  sh1.setAttribute('stop-color', isDark ? 'rgba(0,0,0,0.62)' : 'rgba(43,36,30,0.28)');
  const sh2 = document.createElementNS(svgNS, 'stop');
  sh2.setAttribute('offset', '100%');
  sh2.setAttribute('stop-color', 'rgba(0,0,0,0)');
  shGrad.appendChild(sh1);
  shGrad.appendChild(sh2);
  defs.appendChild(shGrad);

  const inGrad = document.createElementNS(svgNS, 'linearGradient');
  inGrad.setAttribute('id', inGradId);
  inGrad.setAttribute('gradientUnits', 'userSpaceOnUse');
  const in1 = document.createElementNS(svgNS, 'stop');
  in1.setAttribute('offset', '0%');
  in1.setAttribute('stop-color', 'rgba(0,0,0,0)');
  const in2 = document.createElementNS(svgNS, 'stop');
  in2.setAttribute('offset', '100%');
  in2.setAttribute('stop-color', isDark ? 'rgba(0,0,0,0.34)' : 'rgba(43,36,30,0.1)');
  inGrad.appendChild(in1);
  inGrad.appendChild(in2);
  defs.appendChild(inGrad);

  const filter = document.createElementNS(svgNS, 'filter');
  filter.setAttribute('id', `${uid}_drop`);
  filter.setAttribute('x', '-25%');
  filter.setAttribute('y', '-25%');
  filter.setAttribute('width', '150%');
  filter.setAttribute('height', '150%');
  const feDrop = document.createElementNS(svgNS, 'feDropShadow');
  feDrop.setAttribute('dx', direction === 'next' ? '-4' : '4');
  feDrop.setAttribute('dy', '4');
  feDrop.setAttribute('stdDeviation', '7');
  feDrop.setAttribute('flood-color', isDark ? '#000000' : '#2B241E');
  feDrop.setAttribute('flood-opacity', isDark ? '0.56' : '0.22');
  filter.appendChild(feDrop);
  defs.appendChild(filter);

  svg.appendChild(defs);

  const shadowNode = document.createElementNS(svgNS, 'path');
  shadowNode.setAttribute('fill', `url(#${shGradId})`);

  const innerCreaseNode = document.createElementNS(svgNS, 'path');
  innerCreaseNode.setAttribute('fill', `url(#${inGradId})`);

  const flapNode = document.createElementNS(svgNS, 'path');
  flapNode.setAttribute('fill', `url(#${gradId})`);
  flapNode.setAttribute('stroke', isDark ? 'rgba(255,255,255,0.08)' : 'rgba(130,112,92,0.28)');
  flapNode.setAttribute('stroke-width', '1');
  flapNode.setAttribute('filter', `url(#${uid}_drop)`);

  svg.appendChild(shadowNode);
  svg.appendChild(innerCreaseNode);
  svg.appendChild(flapNode);

  if (underlayOldEl) {
    underlayOldEl.style.width = `${pageW}px`;
    underlayOldEl.style.height = `${pageH}px`;
    standEl.appendChild(underlayOldEl);
  }
  standEl.appendChild(topLeafClone);
  standEl.appendChild(svg);

  const updateFrame = (rawProgress) => {
    // Immediate smooth corner engagement, steady sweep, and gentle deceleration settle
    const sineEase = 0.5 - 0.5 * Math.cos(Math.PI * rawProgress);
    const outEase = 1 - Math.pow(1 - rawProgress, 2.2);
    const u = Math.max(0.008, Math.min(1, 0.65 * sineEase + 0.35 * outEase));

    const geom = computeCurlGeometry(pageW, pageH, u, direction);
    clipPathNode.setAttribute('d', geom.clipPathD);
    flapNode.setAttribute('d', geom.flapPathD);
    flapNode.setAttribute('opacity', String(geom.flapOpacity.toFixed(3)));
    shadowNode.setAttribute('d', geom.shadowPathD);
    shadowNode.setAttribute('opacity', String((geom.flapOpacity * Math.sin(Math.PI * u)).toFixed(3)));
    innerCreaseNode.setAttribute('d', geom.innerCreasePathD || 'M 0,0 Z');
    innerCreaseNode.setAttribute('opacity', String(geom.innerCreasePathD ? (geom.flapOpacity * 0.9).toFixed(3) : '0'));

    flapGrad.setAttribute('x1', geom.gradFrom.x.toFixed(1));
    flapGrad.setAttribute('y1', geom.gradFrom.y.toFixed(1));
    flapGrad.setAttribute('x2', geom.gradTo.x.toFixed(1));
    flapGrad.setAttribute('y2', geom.gradTo.y.toFixed(1));

    shGrad.setAttribute('x1', geom.creaseFrom.x.toFixed(1));
    shGrad.setAttribute('y1', geom.creaseFrom.y.toFixed(1));
    shGrad.setAttribute('x2', geom.creaseTo.x.toFixed(1));
    shGrad.setAttribute('y2', geom.creaseTo.y.toFixed(1));

    inGrad.setAttribute('x1', geom.creaseFrom.x.toFixed(1));
    inGrad.setAttribute('y1', geom.creaseFrom.y.toFixed(1));
    inGrad.setAttribute('x2', (geom.creaseFrom.x - (geom.creaseTo.x - geom.creaseFrom.x) * 0.5).toFixed(1));
    inGrad.setAttribute('y2', (geom.creaseFrom.y - (geom.creaseTo.y - geom.creaseFrom.y) * 0.5).toFixed(1));
  };

  updateFrame(0.01);

  const startTime = performance.now();
  const step = (now) => {
    const p = Math.min(1, (now - startTime) / durationMs);
    updateFrame(p);
    if (p < 1) {
      readerState.curlRafId = window.requestAnimationFrame(step);
    } else {
      clearTurnAnimations();
    }
  };
  readerState.curlRafId = window.requestAnimationFrame(step);

  return true;
}

function turnToPage(targetPage, direction = 'next') {
  if (targetPage < 1 || targetPage > readerState.totalPages) return;
  if (targetPage === readerState.currentPage) return;

  clearTurnAnimations();

  const standEl = document.getElementById('bookReaderStand');
  const pageEl = document.getElementById('bookActivePage');
  const prefersReducedMotion = typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let oldSnapshot = null;
  let oldWidth = 0;
  let oldHeight = 0;

  if (!prefersReducedMotion && standEl && pageEl) {
    oldWidth = pageEl.offsetWidth || pageEl.clientWidth || 0;
    oldHeight = pageEl.offsetHeight || 0;
    oldSnapshot = sanitizePageClone(pageEl);
  }

  readerState.isTurning = !prefersReducedMotion;
  readerState.currentPage = targetPage;

  playPaperTurnSound();
  renderCurrentPageContent();

  if (prefersReducedMotion || !standEl || !pageEl || !oldSnapshot) {
    readerState.isTurning = false;
    return;
  }

  const newWidth = pageEl.offsetWidth || pageEl.clientWidth || oldWidth;
  const newHeight = pageEl.offsetHeight || oldHeight;
  const stabilizeWidth = Math.max(oldWidth, newWidth);
  const stabilizeHeight = Math.max(oldHeight, newHeight);
  if (stabilizeHeight > 0) {
    standEl.style.minHeight = `${stabilizeHeight}px`;
    pageEl.style.minHeight = `${stabilizeHeight}px`;
  }
  if (stabilizeWidth > 0) {
    pageEl.style.width = `${stabilizeWidth}px`;
  }

  const DURATION_MS = 680;
  let curlStarted = false;

  if (direction === 'next') {
    curlStarted = runCurvedPageCurl(standEl, pageEl, oldSnapshot, null, 'next', DURATION_MS, stabilizeHeight);
  } else {
    const newSnapshot = sanitizePageClone(pageEl);
    oldSnapshot.classList.add('book-underlay-old');
    curlStarted = runCurvedPageCurl(standEl, pageEl, newSnapshot, oldSnapshot, 'prev', DURATION_MS, stabilizeHeight);
  }

  if (!curlStarted) {
    oldSnapshot.classList.add('book-page-outgoing', `outgoing-turn-${direction}`, 'is-turning');
    if (oldHeight > 0) {
      oldSnapshot.style.height = `${oldHeight}px`;
    }
    standEl.appendChild(oldSnapshot);
    pageEl.classList.add(direction === 'next' ? 'anim-incoming-next' : 'anim-incoming-prev');
  }

  readerState.turnCleanupTimer = setTimeout(() => {
    clearTurnAnimations();
  }, curlStarted ? DURATION_MS + 90 : 410);
}

function nextPage() {
  if (readerState.currentPage < readerState.totalPages) {
    turnToPage(readerState.currentPage + 1, 'next');
  } else if (readerState.currentPage === readerState.totalPages) {
    if (readerState.isUnfinished) {
      // Prompt user to continue or scroll to continuations
      const continuationsEl = document.getElementById('continuationsSection');
      if (continuationsEl) {
        continuationsEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    } else {
      showToast('You finished reading this piece!', 'success');
    }
  }
}

function prevPage() {
  if (readerState.currentPage > 1) {
    turnToPage(readerState.currentPage - 1, 'prev');
  }
}

// -----------------------------------------------------------------------------
// Reader Event Bindings & Preferences
// -----------------------------------------------------------------------------

function bindReaderEvents() {
  // Back to shelf link
  const backLink = document.getElementById('readerBackLink');
  if (backLink) {
    backLink.addEventListener('click', (e) => {
      e.preventDefault();
      const href = backLink.getAttribute('href') || '#stories';
      navigateTo(href.replace(/^#/, ''));
    });
  }

  // Navigation Buttons
  document.getElementById('bookSidePrevBtn')?.addEventListener('click', prevPage);
  document.getElementById('bookSideNextBtn')?.addEventListener('click', nextPage);
  document.getElementById('bookBottomPrevBtn')?.addEventListener('click', prevPage);
  document.getElementById('bookBottomNextBtn')?.addEventListener('click', nextPage);

  // Font Family Selector
  const fontSelect = document.getElementById('readerFontSelect');
  if (fontSelect) {
    fontSelect.addEventListener('change', (e) => {
      const selectedFont = e.target.value;
      readerState.settings.fontFamily = selectedFont;
      saveSettings(readerState.settings);

      const stand = document.getElementById('bookReaderStand');
      if (stand) {
        stand.className = stand.className.replace(/book-font-\w+/, `book-font-${selectedFont}`);
      }
      clearTurnAnimations();
      recalculatePages();
      renderCurrentPageContent();
    });
  }

  // Font Size Controls (A- and A+)
  const fontSizes = ['sm', 'md', 'lg', 'xl'];
  document.getElementById('readerFontDown')?.addEventListener('click', () => {
    const curIdx = fontSizes.indexOf(readerState.settings.fontSize);
    if (curIdx > 0) {
      readerState.settings.fontSize = fontSizes[curIdx - 1];
      saveSettings(readerState.settings);
      applyFontSizeAndRepaginate();
    }
  });

  document.getElementById('readerFontUp')?.addEventListener('click', () => {
    const curIdx = fontSizes.indexOf(readerState.settings.fontSize);
    if (curIdx < fontSizes.length - 1) {
      readerState.settings.fontSize = fontSizes[curIdx + 1];
      saveSettings(readerState.settings);
      applyFontSizeAndRepaginate();
    }
  });

  // Page Width / Density Selector
  const densitySelect = document.getElementById('readerDensitySelect');
  if (densitySelect) {
    densitySelect.addEventListener('change', (e) => {
      const selectedDensity = e.target.value;
      readerState.settings.density = selectedDensity;
      saveSettings(readerState.settings);

      const stand = document.getElementById('bookReaderStand');
      if (stand) {
        stand.className = stand.className.replace(/density-\w+/, `density-${selectedDensity}`);
      }
      clearTurnAnimations();
      recalculatePages();
      readerState.lastLayoutWidth = document.getElementById('bookActivePage')?.clientWidth || 0;
      renderCurrentPageContent();
    });
  }

  // Theme Toggle: Warm Paper (Light) vs Night Charcoal (Dark)
  const themeToggleBtn = document.getElementById('readerThemeToggle');
  if (themeToggleBtn) {
    themeToggleBtn.addEventListener('click', () => {
      const newTheme = readerState.settings.theme === 'light' ? 'dark' : 'light';
      setReaderTheme(newTheme);
    });
  }

  // Optional Page Turn Sound Toggle (OFF by default)
  const soundToggleBtn = document.getElementById('readerSoundToggle');
  if (soundToggleBtn) {
    soundToggleBtn.addEventListener('click', () => {
      readerState.settings.soundEnabled = !readerState.settings.soundEnabled;
      saveSettings(readerState.settings);

      if (readerState.settings.soundEnabled) {
        initAudioContext();
        playPaperTurnSound();
        soundToggleBtn.innerHTML = '🔊 Sound On';
        showToast('Page turn sound enabled', 'success');
      } else {
        soundToggleBtn.innerHTML = '🔇 Sound Off';
        showToast('Page turn sound disabled', 'info');
      }
    });
  }

  // Like Work Button (Short Story, Poem, or Original Unfinished Story)
  const readerLikeWorkBtn = document.getElementById('readerLikeWorkBtn');
  bindLikersTrigger(readerLikeWorkBtn);
  readerLikeWorkBtn?.addEventListener('click', (e) => {
    const btn = e.currentTarget;
    handleLikeToggle(btn, {
      onSuccess: (res) => {
        if (readerState.isUnfinished && readerState.story) {
          readerState.story.likes_count = res.likes_count;
          readerState.story.liked_by_me = res.liked_by_me;
        }
        if (readerState.writing) {
          readerState.writing.likes_count = res.likes_count;
          readerState.writing.liked_by_me = res.liked_by_me;
        }
      }
    });
  });

  // Share Work Button
  document.getElementById('readerShareWorkBtn')?.addEventListener('click', async () => {
    const isUnfinished = readerState.isUnfinished;
    const id = isUnfinished ? readerState.story?.id : readerState.writing?.id;
    const title = isUnfinished ? readerState.story?.title : readerState.writing?.title;
    const shareUrl = id
      ? (isUnfinished
        ? `${window.location.origin}/share/story/${encodeURIComponent(id)}`
        : `${window.location.origin}/share/writing/${encodeURIComponent(id)}`)
      : window.location.href;
    shareContent({
      title: title || 'A literary work on The Hearth & Folio',
      text: 'Read this on The Hearth & Folio — a cozy literary community',
      url: shareUrl,
      copyToast: 'Manuscript link copied to clipboard!'
    });
  });

  // Owner Edit Manuscript Button
  document.getElementById('readerEditManuscriptBtn')?.addEventListener('click', () => {
    const isUnfinished = readerState.isUnfinished;
    const manuscript = isUnfinished ? readerState.story : readerState.writing;
    if (!manuscript) return;

    openWritingStudio({
      mode: 'edit',
      type: isUnfinished ? 'unfinished' : (manuscript.type || 'short_story'),
      manuscript: {
        ...manuscript,
        kind: isUnfinished ? 'story' : 'writing'
      },
      onSuccess: () => {
        if (isUnfinished) {
          openUnfinishedStoryReader(readerState.story.id);
        } else {
          openBookReader(readerState.writing.id);
        }
      }
    });
  });

  // Owner Delete Manuscript Button
  document.getElementById('readerDeleteManuscriptBtn')?.addEventListener('click', async () => {
    const isUnfinished = readerState.isUnfinished;
    const manuscript = isUnfinished ? readerState.story : readerState.writing;
    if (!manuscript) return;

    const kind = isUnfinished ? 'story' : 'writing';
    const type = isUnfinished ? 'unfinished' : (manuscript.type || 'short_story');

    await executeManuscriptDeletion(manuscript.id, kind, type, () => {
      if (type === 'poetry') navigateTo('poetry');
      else if (isUnfinished) navigateTo('unfinished');
      else navigateTo('prose');
    });
  });

  // Keyboard navigation: Arrow Left / Arrow Right
  window.removeEventListener('keydown', handleReaderKeyboard);
  window.addEventListener('keydown', handleReaderKeyboard);

  // Touch Swipe navigation for mobile
  setupTouchSwipe();

  // Viewport resize repagination (single debounced listener)
  window.removeEventListener('resize', handleReaderResize);
  window.addEventListener('resize', handleReaderResize);
}

function handleReaderResize() {
  const readingView = document.getElementById('readingView');
  if (!readingView || !readingView.classList.contains('active') || !readerState.writing) return;

  if (readerState.resizeTimer) {
    clearTimeout(readerState.resizeTimer);
  }

  readerState.resizeTimer = setTimeout(() => {
    const pageEl = document.getElementById('bookActivePage');
    const newWidth = pageEl?.clientWidth || 0;
    if (newWidth > 0 && Math.abs(newWidth - readerState.lastLayoutWidth) > 12) {
      readerState.lastLayoutWidth = newWidth;
      clearTurnAnimations();
      recalculatePages();
      renderCurrentPageContent();
    }
  }, 160);
}

function applyFontSizeAndRepaginate() {
  const stand = document.getElementById('bookReaderStand');
  if (stand) {
    stand.className = stand.className.replace(/book-size-\w+/, `book-size-${readerState.settings.fontSize}`);
  }
  clearTurnAnimations();
  recalculatePages();
  renderCurrentPageContent();
}

function getEndingReaderBudget() {
  const isMobile = typeof window !== 'undefined' && window.innerWidth <= 640;
  const sizeMult = { sm: 1.2, md: 1.0, lg: 0.85, xl: 0.72 };
  const mult = sizeMult[readerState.settings.fontSize] || 1.0;
  return {
    isMobile,
    maxChars: Math.round((isMobile ? 360 : 540) * mult),
    maxParagraphs: isMobile ? 4 : 5
  };
}

function computeVerticalCurlGeometry(W, H, u, direction) {
  const isForward = direction === 'next';
  const arch = Math.min(24, H * 0.055) * Math.sin(Math.PI * u);
  const foldY = isForward ? H * (1 - u) : H * u;
  const bowCtrlY = isForward ? foldY - arch : foldY + arch * 0.55;

  const clipPathD = `M 0,0 L ${W},0 L ${W},${foldY.toFixed(1)} Q ${(W * 0.5).toFixed(1)},${bowCtrlY.toFixed(1)} 0,${foldY.toFixed(1)} Z`;

  const flapH = Math.min(H * 0.2, 96) * Math.sin(Math.PI * Math.pow(u, 0.85));
  const flapTopY = Math.max(0, foldY - flapH);
  const flapCtrlY = Math.max(0, flapTopY - arch * 0.35);

  const flapPathD = `M 0,${foldY.toFixed(1)} Q ${(W * 0.5).toFixed(1)},${bowCtrlY.toFixed(1)} ${W},${foldY.toFixed(1)} L ${W},${flapTopY.toFixed(1)} Q ${(W * 0.5).toFixed(1)},${flapCtrlY.toFixed(1)} 0,${flapTopY.toFixed(1)} Z`;

  const shDepth = Math.min(42, H * 0.085) * Math.sin(Math.PI * u);
  const shBotY = Math.min(H, foldY + shDepth);
  const shCtrlY = Math.min(H, shBotY + arch * 0.3);
  const shadowPathD = `M 0,${foldY.toFixed(1)} Q ${(W * 0.5).toFixed(1)},${bowCtrlY.toFixed(1)} ${W},${foldY.toFixed(1)} L ${W},${shBotY.toFixed(1)} Q ${(W * 0.5).toFixed(1)},${shCtrlY.toFixed(1)} 0,${shBotY.toFixed(1)} Z`;

  const inDepth = Math.min(24, H * 0.05) * Math.sin(Math.PI * u);
  const inTopY = Math.max(0, foldY - inDepth);
  const innerCreasePathD = `M 0,${foldY.toFixed(1)} Q ${(W * 0.5).toFixed(1)},${bowCtrlY.toFixed(1)} ${W},${foldY.toFixed(1)} L ${W},${inTopY.toFixed(1)} Q ${(W * 0.5).toFixed(1)},${(inTopY - arch * 0.25).toFixed(1)} 0,${inTopY.toFixed(1)} Z`;

  let flapOpacity = 1;
  if (u > 0.86) flapOpacity = Math.max(0, (1 - u) / 0.14);
  if (u < 0.08) flapOpacity = Math.min(flapOpacity, u / 0.08);

  return {
    clipPathD,
    flapPathD,
    shadowPathD,
    innerCreasePathD,
    flapOpacity,
    gradFrom: { x: W * 0.5, y: foldY },
    gradTo: { x: W * 0.5, y: flapTopY },
    creaseFrom: { x: W * 0.5, y: foldY },
    creaseTo: { x: W * 0.5, y: shBotY }
  };
}

function runVerticalPageCurl(standEl, pageEl, topLeafClone, underlayOldEl, direction, durationMs, stabilizeHeight) {
  if (typeof document.createElementNS !== 'function' || typeof window.requestAnimationFrame !== 'function') {
    return false;
  }

  const pageW = pageEl.offsetWidth || standEl.offsetWidth;
  const pageH = Math.max(pageEl.offsetHeight || 0, stabilizeHeight || 0);
  if (!pageW || !pageH || pageW < 100 || pageH < 100) {
    return false;
  }

  const isDark = readerState.settings.theme === 'dark' || document.documentElement.getAttribute('data-theme') === 'dark';
  const uid = `vcurl_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  const clipId = `${uid}_clip`;
  const gradId = `${uid}_flap`;
  const shGradId = `${uid}_sh`;
  const inGradId = `${uid}_in`;
  const svgNS = 'http://www.w3.org/2000/svg';

  topLeafClone.classList.add('book-curl-top-leaf');
  topLeafClone.style.width = `${pageW}px`;
  topLeafClone.style.height = `${pageH}px`;
  topLeafClone.style.clipPath = `url(#${clipId})`;
  topLeafClone.style.webkitClipPath = `url(#${clipId})`;

  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('class', 'book-curl-svg-overlay');
  svg.setAttribute('viewBox', `0 0 ${pageW} ${pageH}`);
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.style.width = `${pageW}px`;
  svg.style.height = `${pageH}px`;

  const defs = document.createElementNS(svgNS, 'defs');

  const clipPathNode = document.createElementNS(svgNS, 'path');
  const clipPathEl = document.createElementNS(svgNS, 'clipPath');
  clipPathEl.setAttribute('id', clipId);
  clipPathEl.setAttribute('clipPathUnits', 'userSpaceOnUse');
  clipPathEl.appendChild(clipPathNode);
  defs.appendChild(clipPathEl);

  const flapGrad = document.createElementNS(svgNS, 'linearGradient');
  flapGrad.setAttribute('id', gradId);
  flapGrad.setAttribute('gradientUnits', 'userSpaceOnUse');
  const s1 = document.createElementNS(svgNS, 'stop');
  s1.setAttribute('offset', '0%');
  s1.setAttribute('stop-color', isDark ? '#322b25' : '#EFE6D7');
  const s2 = document.createElementNS(svgNS, 'stop');
  s2.setAttribute('offset', '35%');
  s2.setAttribute('stop-color', isDark ? '#3c342d' : '#FAF6EE');
  const s3 = document.createElementNS(svgNS, 'stop');
  s3.setAttribute('offset', '100%');
  s3.setAttribute('stop-color', isDark ? '#211d19' : '#DFD2BD');
  flapGrad.appendChild(s1);
  flapGrad.appendChild(s2);
  flapGrad.appendChild(s3);
  defs.appendChild(flapGrad);

  const shGrad = document.createElementNS(svgNS, 'linearGradient');
  shGrad.setAttribute('id', shGradId);
  shGrad.setAttribute('gradientUnits', 'userSpaceOnUse');
  const sh1 = document.createElementNS(svgNS, 'stop');
  sh1.setAttribute('offset', '0%');
  sh1.setAttribute('stop-color', isDark ? 'rgba(0,0,0,0.58)' : 'rgba(43,36,30,0.26)');
  const sh2 = document.createElementNS(svgNS, 'stop');
  sh2.setAttribute('offset', '100%');
  sh2.setAttribute('stop-color', 'rgba(0,0,0,0)');
  shGrad.appendChild(sh1);
  shGrad.appendChild(sh2);
  defs.appendChild(shGrad);

  const inGrad = document.createElementNS(svgNS, 'linearGradient');
  inGrad.setAttribute('id', inGradId);
  inGrad.setAttribute('gradientUnits', 'userSpaceOnUse');
  const in1 = document.createElementNS(svgNS, 'stop');
  in1.setAttribute('offset', '0%');
  in1.setAttribute('stop-color', 'rgba(0,0,0,0)');
  const in2 = document.createElementNS(svgNS, 'stop');
  in2.setAttribute('offset', '100%');
  in2.setAttribute('stop-color', isDark ? 'rgba(0,0,0,0.3)' : 'rgba(43,36,30,0.1)');
  inGrad.appendChild(in1);
  inGrad.appendChild(in2);
  defs.appendChild(inGrad);

  const filter = document.createElementNS(svgNS, 'filter');
  filter.setAttribute('id', `${uid}_drop`);
  filter.setAttribute('x', '-25%');
  filter.setAttribute('y', '-25%');
  filter.setAttribute('width', '150%');
  filter.setAttribute('height', '150%');
  const feDrop = document.createElementNS(svgNS, 'feDropShadow');
  feDrop.setAttribute('dx', '0');
  feDrop.setAttribute('dy', direction === 'next' ? '-4' : '4');
  feDrop.setAttribute('stdDeviation', '7');
  feDrop.setAttribute('flood-color', isDark ? '#000000' : '#2B241E');
  feDrop.setAttribute('flood-opacity', isDark ? '0.54' : '0.2');
  filter.appendChild(feDrop);
  defs.appendChild(filter);

  svg.appendChild(defs);

  const shadowNode = document.createElementNS(svgNS, 'path');
  shadowNode.setAttribute('fill', `url(#${shGradId})`);
  const innerCreaseNode = document.createElementNS(svgNS, 'path');
  innerCreaseNode.setAttribute('fill', `url(#${inGradId})`);
  const flapNode = document.createElementNS(svgNS, 'path');
  flapNode.setAttribute('fill', `url(#${gradId})`);
  flapNode.setAttribute('stroke', isDark ? 'rgba(255,255,255,0.08)' : 'rgba(130,112,92,0.28)');
  flapNode.setAttribute('stroke-width', '1');
  flapNode.setAttribute('filter', `url(#${uid}_drop)`);

  svg.appendChild(shadowNode);
  svg.appendChild(innerCreaseNode);
  svg.appendChild(flapNode);

  if (underlayOldEl) {
    underlayOldEl.style.width = `${pageW}px`;
    underlayOldEl.style.height = `${pageH}px`;
    standEl.appendChild(underlayOldEl);
  }
  standEl.appendChild(topLeafClone);
  standEl.appendChild(svg);

  const updateFrame = (rawProgress) => {
    const sineEase = 0.5 - 0.5 * Math.cos(Math.PI * rawProgress);
    const outEase = 1 - Math.pow(1 - rawProgress, 2.2);
    const u = Math.max(0.008, Math.min(1, 0.65 * sineEase + 0.35 * outEase));

    const geom = computeVerticalCurlGeometry(pageW, pageH, u, direction);
    clipPathNode.setAttribute('d', geom.clipPathD);
    flapNode.setAttribute('d', geom.flapPathD);
    flapNode.setAttribute('opacity', String(geom.flapOpacity.toFixed(3)));
    shadowNode.setAttribute('d', geom.shadowPathD);
    shadowNode.setAttribute('opacity', String((geom.flapOpacity * Math.sin(Math.PI * u)).toFixed(3)));
    innerCreaseNode.setAttribute('d', geom.innerCreasePathD || 'M 0,0 Z');
    innerCreaseNode.setAttribute('opacity', String(geom.innerCreasePathD ? (geom.flapOpacity * 0.9).toFixed(3) : '0'));

    flapGrad.setAttribute('x1', geom.gradFrom.x.toFixed(1));
    flapGrad.setAttribute('y1', geom.gradFrom.y.toFixed(1));
    flapGrad.setAttribute('x2', geom.gradTo.x.toFixed(1));
    flapGrad.setAttribute('y2', geom.gradTo.y.toFixed(1));

    shGrad.setAttribute('x1', geom.creaseFrom.x.toFixed(1));
    shGrad.setAttribute('y1', geom.creaseFrom.y.toFixed(1));
    shGrad.setAttribute('x2', geom.creaseTo.x.toFixed(1));
    shGrad.setAttribute('y2', geom.creaseTo.y.toFixed(1));

    inGrad.setAttribute('x1', geom.creaseFrom.x.toFixed(1));
    inGrad.setAttribute('y1', geom.creaseFrom.y.toFixed(1));
    inGrad.setAttribute('x2', geom.creaseFrom.x.toFixed(1));
    inGrad.setAttribute('y2', Math.max(0, geom.creaseFrom.y - (geom.creaseTo.y - geom.creaseFrom.y) * 0.5).toFixed(1));
  };

  updateFrame(0.01);

  const startTime = performance.now();
  const step = (now) => {
    const p = Math.min(1, (now - startTime) / durationMs);
    updateFrame(p);
    if (p < 1) {
      readerState.curlRafId = window.requestAnimationFrame(step);
    } else {
      clearTurnAnimations();
    }
  };
  readerState.curlRafId = window.requestAnimationFrame(step);

  return true;
}

function lockUniformEndingHeight(ending, story, idx) {
  const standEl = document.getElementById('bookReaderStand');
  const activePageEl = document.getElementById('bookActivePage');
  const pages = readerState.endingPages || [];
  if (!standEl || !activePageEl || pages.length === 0 || activePageEl.clientWidth < 60) {
    return;
  }

  const probe = document.createElement('article');
  probe.className = 'book-page ending-vertical-book-page book-measure-probe';
  probe.setAttribute('aria-hidden', 'true');
  probe.style.width = `${activePageEl.clientWidth}px`;

  const probeHeader = document.createElement('header');
  const probeBody = document.createElement('main');
  probeBody.className = 'book-page-body';
  probe.appendChild(probeHeader);
  probe.appendChild(probeBody);
  standEl.appendChild(probe);

  try {
    const activeStyle = window.getComputedStyle(activePageEl);
    const padBorderChrome = (parseFloat(activeStyle.paddingTop) || 0)
      + (parseFloat(activeStyle.paddingBottom) || 0)
      + (parseFloat(activeStyle.borderTopWidth) || 0)
      + (parseFloat(activeStyle.borderBottomWidth) || 0);
    const footerEl = document.getElementById('bookPageFooter');
    const footerHeight = footerEl
      ? (footerEl.getBoundingClientRect().height || 64) + (parseFloat(window.getComputedStyle(footerEl).marginTop) || 20)
      : 84;
    const minBaseline = (window.innerWidth || 1280) <= 640 ? 400 : 520;
    let maxTotal = minBaseline;
    const pathNumber = idx + 1;
    const dateFormatted = formatDate(ending.created_at);

    for (let i = 0; i < pages.length; i++) {
      probeHeader.innerHTML = i === 0
        ? `
          <div class="book-cover-header ending-cover-header">
            <span class="book-genre-badge badge-unfinished">🔮 Possible Future #${pathNumber}</span>
            <h1 class="book-title ending-book-title" dir="auto">Continuation of “${escapeHtml(story.title)}”</h1>
            <div class="book-author-line">
              <span class="book-author-label">Continued by:</span>
              <button type="button" class="book-author-btn"><span class="book-author-avatar">${escapeHtml(ending.author_username.charAt(0).toUpperCase())}</span><span>@${escapeHtml(ending.author_username)}</span></button>
              <span class="book-meta-details">• Original by @${escapeHtml(story.author_username)}</span>
              <span class="book-meta-details">• ${dateFormatted}</span>
            </div>
            <span class="book-fleuron" aria-hidden="true">❧</span>
          </div>
        `
        : `<div class="book-running-header"><span class="book-running-title">Possible Future #${pathNumber} — ${escapeHtml(story.title)}</span><span class="book-running-author">Continued by @${escapeHtml(ending.author_username)}</span></div>`;

      probeBody.innerHTML = `<div class="story-page-content ending-vertical-body" dir="auto">${(pages[i] || ['']).map(p => `<p>${escapeHtml(p)}</p>`).join('')}</div>`;
      const headerH = probeHeader.getBoundingClientRect().height || probeHeader.offsetHeight || 0;
      const bodyH = probeBody.getBoundingClientRect().height || probeBody.offsetHeight || 0;
      const totalH = Math.ceil(padBorderChrome + footerHeight + headerH + bodyH);
      if (totalH > maxTotal) maxTotal = totalH;
    }

    if (maxTotal > 0) {
      applyUniformBookPageHeight(maxTotal);
    }
  } finally {
    probe.remove();
  }
}

function renderEndingReaderPageContent() {
  const ending = (readerState.endings || []).find(e => String(e.id) === String(readerState.activeEndingId));
  const story = readerState.story;
  if (!ending || !story) return;

  const headerEl = document.getElementById('bookPageHeader');
  const bodyEl = document.getElementById('bookPageBody');
  const numLabel = document.getElementById('bookPageNumberLabel');
  const progressEl = document.getElementById('bookProgressBar');
  const prevBtn = document.getElementById('endingPrevPageBtn');
  const nextBtn = document.getElementById('endingNextPageBtn');
  const pageEl = document.getElementById('bookActivePage');

  const current = readerState.endingPage;
  const total = readerState.endingTotalPages;
  const paragraphs = readerState.endingPages[current - 1] || [''];
  const dateFormatted = formatDate(ending.created_at);
  const pathNumber = readerState.endingIndex + 1;

  if (headerEl) {
    if (current === 1) {
      headerEl.innerHTML = `
        <div class="book-cover-header ending-cover-header">
          <span class="book-genre-badge badge-unfinished">🔮 Possible Future #${pathNumber}</span>
          <h1 class="book-title ending-book-title" dir="auto">Continuation of “${escapeHtml(story.title)}”</h1>
          <div class="book-author-line">
            <span class="book-author-label">Continued by:</span>
            <button type="button" class="book-author-btn" data-writer="${escapeHtml(ending.author_username)}" title="View ${escapeHtml(ending.author_username)}'s profile">
              <span class="book-author-avatar">${escapeHtml(ending.author_username.charAt(0).toUpperCase())}</span>
              <span>@${escapeHtml(ending.author_username)}</span>
            </button>
            <span class="book-meta-details">• Original by @${escapeHtml(story.author_username)}</span>
            <span class="book-meta-details">• ${dateFormatted}</span>
          </div>
          <span class="book-fleuron" aria-hidden="true">❧</span>
        </div>
      `;
    } else {
      headerEl.innerHTML = `
        <div class="book-running-header">
          <span class="book-running-title">Possible Future #${pathNumber} — ${escapeHtml(story.title)}</span>
          <span class="book-running-author">Continued by @${escapeHtml(ending.author_username)}</span>
        </div>
      `;
    }
  }

  if (bodyEl) {
    bodyEl.innerHTML = `<div class="story-page-content ending-vertical-body" dir="auto">${paragraphs.map(p => `<p>${escapeHtml(p)}</p>`).join('')}</div>`;
  }

  if (numLabel) {
    numLabel.textContent = `Page ${current} of ${total}`;
  }

  if (progressEl) {
    const pct = total > 0 ? Math.round((current / total) * 100) : 100;
    progressEl.style.width = `${pct}%`;
  }

  if (prevBtn) prevBtn.disabled = current <= 1;
  if (nextBtn) nextBtn.disabled = current >= total;
  if (pageEl) {
    pageEl.setAttribute('data-ending-page', String(current));
    pageEl.setAttribute('data-ending-total', String(total));
  }
}

function turnEndingPage(targetPage, direction = 'next') {
  if (targetPage < 1 || targetPage > readerState.endingTotalPages) return;
  if (targetPage === readerState.endingPage) return;

  clearTurnAnimations();

  const standEl = document.getElementById('bookReaderStand');
  const pageEl = document.getElementById('bookActivePage');
  const prefersReducedMotion = typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let oldSnapshot = null;
  let oldWidth = 0;
  let oldHeight = 0;

  if (!prefersReducedMotion && standEl && pageEl) {
    oldWidth = pageEl.offsetWidth || pageEl.clientWidth || 0;
    oldHeight = pageEl.offsetHeight || 0;
    oldSnapshot = sanitizePageClone(pageEl);
  }

  readerState.isTurning = !prefersReducedMotion;
  readerState.endingPage = targetPage;

  playPaperTurnSound();
  renderEndingReaderPageContent();

  if (prefersReducedMotion || !standEl || !pageEl || !oldSnapshot) {
    readerState.isTurning = false;
    return;
  }

  const newWidth = pageEl.offsetWidth || pageEl.clientWidth || oldWidth;
  const newHeight = pageEl.offsetHeight || oldHeight;
  const stabilizeWidth = Math.max(oldWidth, newWidth);
  const stabilizeHeight = Math.max(oldHeight, newHeight);
  if (stabilizeHeight > 0) {
    standEl.style.minHeight = `${stabilizeHeight}px`;
    pageEl.style.minHeight = `${stabilizeHeight}px`;
  }
  if (stabilizeWidth > 0) {
    pageEl.style.width = `${stabilizeWidth}px`;
  }

  const DURATION_MS = 560;
  let curlStarted = false;

  if (direction === 'next') {
    curlStarted = runVerticalPageCurl(standEl, pageEl, oldSnapshot, null, 'next', DURATION_MS, stabilizeHeight);
  } else {
    const newSnapshot = sanitizePageClone(pageEl);
    oldSnapshot.classList.add('book-underlay-old');
    curlStarted = runVerticalPageCurl(standEl, pageEl, newSnapshot, oldSnapshot, 'prev', DURATION_MS, stabilizeHeight);
  }

  if (!curlStarted) {
    oldSnapshot.classList.add('book-page-outgoing', `outgoing-vturn-${direction}`, 'is-turning');
    if (oldHeight > 0) {
      oldSnapshot.style.height = `${oldHeight}px`;
    }
    standEl.appendChild(oldSnapshot);
    pageEl.classList.add(direction === 'next' ? 'anim-incoming-vnext' : 'anim-incoming-vprev');
  }

  readerState.turnCleanupTimer = setTimeout(() => {
    clearTurnAnimations();
  }, curlStarted ? DURATION_MS + 90 : 380);
}

function nextEndingPage() {
  if (readerState.endingPage < readerState.endingTotalPages) {
    turnEndingPage(readerState.endingPage + 1, 'next');
  }
}

function prevEndingPage() {
  if (readerState.endingPage > 1) {
    turnEndingPage(readerState.endingPage - 1, 'prev');
  }
}

function closeEndingReader() {
  clearTurnAnimations();
  readerState.activeEndingId = null;
  if (readerState.story) {
    readerState.lastLayoutWidth = 0;
    renderBookInterface();
    setTimeout(() => {
      const continuationsEl = document.getElementById('continuationsSection');
      if (continuationsEl && typeof continuationsEl.scrollIntoView === 'function') {
        continuationsEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }, 40);
  }
}

export function openEndingReader(endingId) {
  const container = document.getElementById('readingPageContent');
  const story = readerState.story;
  const endings = readerState.endings || [];
  const idx = endings.findIndex(e => String(e.id) === String(endingId));
  const ending = idx >= 0 ? endings[idx] : null;

  if (!container || !story || !ending) return;

  clearTurnAnimations();
  readerState.activeEndingId = String(ending.id);
  readerState.endingIndex = idx;
  readerState.endingPages = paginateContinuation(ending.content, getEndingReaderBudget());
  readerState.endingTotalPages = Math.max(1, readerState.endingPages.length);
  readerState.endingPage = 1;

  const currentUser = getCurrentUser();
  const isOwner = Boolean(currentUser && (currentUser.id === ending.user_id || currentUser.username === ending.author_username));
  const likesCount = Number(ending.likes_count) || 0;
  const likedByMe = Boolean(ending.liked_by_me);

  container.innerHTML = `
    <div class="reader-viewport book-theme-${readerState.settings.theme}" id="readerViewport">
      <nav class="reader-top-bar" aria-label="Continuation Reading Controls">
        <button type="button" class="reader-shelf-link" id="endingReaderBackBtn" style="background: transparent; border: none; cursor: pointer;">
          <span>← Back to Endings (${endings.length})</span>
        </button>

        <div class="reader-controls-cluster">
          <select id="readerFontSelect" class="reader-select" title="Literary Typeface">
            <option value="times" ${readerState.settings.fontFamily === 'times' ? 'selected' : ''}>Times New Roman (Default)</option>
            <option value="georgia" ${readerState.settings.fontFamily === 'georgia' ? 'selected' : ''}>Georgia</option>
            <option value="garamond" ${readerState.settings.fontFamily === 'garamond' ? 'selected' : ''}>EB Garamond</option>
            <option value="palatino" ${readerState.settings.fontFamily === 'palatino' ? 'selected' : ''}>Palatino</option>
          </select>

          <div style="display: inline-flex; align-items: center; gap: 2px;">
            <button id="readerFontDown" class="reader-btn" title="Decrease font size">A-</button>
            <button id="readerFontUp" class="reader-btn" title="Increase font size">A+</button>
          </div>

          <button id="readerThemeToggle" class="reader-btn" title="${readerState.settings.theme === 'light' ? 'Switch to Night Charcoal reading mode' : 'Switch to Warm Paper reading mode'}">
            ${readerState.settings.theme === 'light' ? '🌙 Night Mode' : '☀️ Paper Mode'}
          </button>

          <button
            type="button"
            class="btn-like-continuation reader-like-btn${likedByMe ? ' liked' : ''}"
            id="endingReaderLikeBtn"
            data-action="like-ending"
            data-content-type="ending"
            data-id="${ending.id}"
            data-liked="${likedByMe ? '1' : '0'}"
            aria-pressed="${likedByMe ? 'true' : 'false'}"
            title="${likedByMe ? 'Unlike this continuation' : 'Like this continuation'}"
          >
            <span class="like-heart" aria-hidden="true">${likedByMe ? '♥' : '♡'}</span>
            <span
              class="like-count"
              data-ending-likes="${ending.id}"
              data-action="view-likers"
              data-content-type="ending"
              data-id="${ending.id}"
              role="button"
              tabindex="0"
              title="View who liked this"
            >${likesCount}</span>
          </button>

          <button type="button" class="reader-btn" id="endingReaderShareBtn" title="Share this continuation">
            <span>🔗 Share</span>
          </button>

          ${isOwner ? `
            <div class="reader-divider-vert"></div>
            <button type="button" class="reader-btn" id="endingReaderEditBtn" style="color: var(--accent); font-weight: 600;">✏️ Edit</button>
            <button type="button" class="reader-btn" id="endingReaderDeleteBtn" style="color: #c0392b;">🗑️ Delete</button>
          ` : ''}
        </div>
      </nav>

      <div class="book-reader density-${readerState.settings.density} book-font-${readerState.settings.fontFamily} book-size-${readerState.settings.fontSize}" id="bookReaderStand">
        <article class="book-page ending-vertical-book-page" id="bookActivePage" role="region" aria-label="Continuation Reading Page">
          <div class="book-spine-gutter"></div>
          <div class="book-ribbon"></div>

          <header id="bookPageHeader"></header>
          <main class="book-page-body" id="bookPageBody"></main>

          <footer class="book-page-footer ending-vertical-footer" id="bookPageFooter">
            <div class="book-progress-track">
              <div class="book-progress-bar" id="bookProgressBar" style="width: 0%;"></div>
            </div>
            <div class="ending-vertical-nav">
              <button type="button" class="book-nav-btn" id="endingPrevPageBtn" aria-label="Previous ending page">▲ Prev Page</button>
              <div class="book-page-number" id="bookPageNumberLabel">Page 1 of 1</div>
              <button type="button" class="book-nav-btn" id="endingNextPageBtn" aria-label="Next ending page">Next Page ▼</button>
            </div>
          </footer>
        </article>
      </div>
    </div>
  `;

  renderEndingReaderPageContent();
  lockUniformEndingHeight(ending, story, idx);

  if (typeof window.scrollTo === 'function') {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  document.getElementById('endingReaderBackBtn')?.addEventListener('click', closeEndingReader);
  document.getElementById('endingPrevPageBtn')?.addEventListener('click', prevEndingPage);
  document.getElementById('endingNextPageBtn')?.addEventListener('click', nextEndingPage);

  document.getElementById('readerThemeToggle')?.addEventListener('click', () => {
    setReaderTheme(readerState.settings.theme === 'light' ? 'dark' : 'light');
  });

  document.getElementById('readerFontSelect')?.addEventListener('change', (e) => {
    readerState.settings.fontFamily = e.target.value;
    saveSettings(readerState.settings);
    const stand = document.getElementById('bookReaderStand');
    if (stand) stand.className = stand.className.replace(/book-font-\w+/, `book-font-${readerState.settings.fontFamily}`);
  });

  const fontSizes = ['sm', 'md', 'lg', 'xl'];
  const repaginateEnding = () => {
    const stand = document.getElementById('bookReaderStand');
    if (stand) stand.className = stand.className.replace(/book-size-\w+/, `book-size-${readerState.settings.fontSize}`);
    clearTurnAnimations();
    readerState.endingPages = paginateContinuation(ending.content, getEndingReaderBudget());
    readerState.endingTotalPages = Math.max(1, readerState.endingPages.length);
    readerState.endingPage = Math.max(1, Math.min(readerState.endingPage, readerState.endingTotalPages));
    renderEndingReaderPageContent();
  lockUniformEndingHeight(ending, story, idx);
  };

  document.getElementById('readerFontDown')?.addEventListener('click', () => {
    const curIdx = fontSizes.indexOf(readerState.settings.fontSize);
    if (curIdx > 0) {
      readerState.settings.fontSize = fontSizes[curIdx - 1];
      saveSettings(readerState.settings);
      repaginateEnding();
    }
  });

  document.getElementById('readerFontUp')?.addEventListener('click', () => {
    const curIdx = fontSizes.indexOf(readerState.settings.fontSize);
    if (curIdx < fontSizes.length - 1) {
      readerState.settings.fontSize = fontSizes[curIdx + 1];
      saveSettings(readerState.settings);
      repaginateEnding();
    }
  });

  const likeBtn = document.getElementById('endingReaderLikeBtn');
  if (likeBtn) {
    bindLikersTrigger(likeBtn);
    likeBtn.addEventListener('click', () => handleLikeToggle(likeBtn, {
      onSuccess: (res) => {
        ending.likes_count = res.likes_count;
        ending.liked_by_me = res.liked_by_me;
      }
    }));
  }

  document.getElementById('endingReaderShareBtn')?.addEventListener('click', () => {
    const shareUrl = `${window.location.origin}/share/story/${encodeURIComponent(story.id)}/ending/${encodeURIComponent(ending.id)}`;
    shareContent({
      title: `Continuation of "${story.title}"`,
      text: 'Read this continuation on The Hearth & Folio',
      url: shareUrl,
      copyToast: 'Continuation link copied to clipboard!'
    });
  });

  document.getElementById('endingReaderEditBtn')?.addEventListener('click', () => handleEditEnding(ending.id));
  document.getElementById('endingReaderDeleteBtn')?.addEventListener('click', () => handleDeleteEnding(ending.id));

  // Vertical touch swipe navigation on mobile
  const pageEl = document.getElementById('bookActivePage');
  if (pageEl) {
    let startX = 0;
    let startY = 0;
    pageEl.addEventListener('touchstart', (e) => {
      if (e.touches && e.touches.length === 1) {
        startX = e.touches[0].clientX;
        startY = e.touches[0].clientY;
      }
    }, { passive: true });

    pageEl.addEventListener('touchend', (e) => {
      if (!e.changedTouches || e.changedTouches.length !== 1) return;
      const dx = e.changedTouches[0].clientX - startX;
      const dy = startY - e.changedTouches[0].clientY;
      if (Math.abs(dy) >= 40 && Math.abs(dy) > Math.abs(dx) * 1.2) {
        if (dy > 0) nextEndingPage();
        else prevEndingPage();
      }
    }, { passive: true });
  }

  window.removeEventListener('keydown', handleReaderKeyboard);
  window.addEventListener('keydown', handleReaderKeyboard);
}

function handleReaderKeyboard(e) {
  const readingView = document.getElementById('readingView');
  if (!readingView || !readingView.classList.contains('active')) return;

  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;

  if (readerState.activeEndingId) {
    if (e.key === 'ArrowDown' || e.key === 'PageDown') {
      e.preventDefault();
      nextEndingPage();
    } else if (e.key === 'ArrowUp' || e.key === 'PageUp') {
      e.preventDefault();
      prevEndingPage();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      closeEndingReader();
    }
    return;
  }

  if (e.key === 'ArrowRight' || e.key === 'PageDown') {
    e.preventDefault();
    nextPage();
  } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
    e.preventDefault();
    prevPage();
  }
}

function setupTouchSwipe() {
  const pageEl = document.getElementById('bookActivePage');
  if (!pageEl) return;

  let touchStartX = 0;
  let touchStartY = 0;

  pageEl.addEventListener('touchstart', (e) => {
    touchStartX = e.changedTouches[0].screenX;
    touchStartY = e.changedTouches[0].screenY;
  }, { passive: true });

  pageEl.addEventListener('touchend', (e) => {
    const touchEndX = e.changedTouches[0].screenX;
    const touchEndY = e.changedTouches[0].screenY;
    const deltaX = touchEndX - touchStartX;
    const deltaY = touchEndY - touchStartY;

    if (Math.abs(deltaX) > 45 && Math.abs(deltaX) > Math.abs(deltaY) * 1.5) {
      if (deltaX < 0) {
        nextPage();
      } else {
        prevPage();
      }
    }
  }, { passive: true });
}

// React to login/logout state changes
window.addEventListener('auth:change', async (e) => {
  const readingView = document.getElementById('readingView');
  if (!readingView || !readingView.classList.contains('active') || !readerState.writing) return;

  const user = e?.detail?.user ?? getCurrentUser();
  if (!user) {
    if (readerState.writing) readerState.writing.liked_by_me = false;
    if (readerState.story) readerState.story.liked_by_me = false;
    if (Array.isArray(readerState.endings)) {
      readerState.endings.forEach((ending) => { ending.liked_by_me = false; });
    }
    renderBookInterface();
    return;
  }

  const activeId = readerState.writing.id;
  const wasUnfinished = readerState.isUnfinished;
  try {
    if (wasUnfinished && readerState.story) {
      const [freshStory, freshEndings] = await Promise.all([
        API.getStoryById(activeId),
        API.getStoryEndings(activeId)
      ]);
      if (readerState.writing?.id !== activeId || readerState.isUnfinished !== wasUnfinished) return;
      if (freshStory) {
        readerState.story.likes_count = freshStory.likes_count;
        readerState.story.liked_by_me = freshStory.liked_by_me;
        readerState.writing.likes_count = freshStory.likes_count;
        readerState.writing.liked_by_me = freshStory.liked_by_me;
      }
      if (Array.isArray(freshEndings)) {
        readerState.endings = freshEndings;
      }
    } else {
      const freshWriting = await API.getWritingById(activeId);
      if (readerState.writing?.id !== activeId || readerState.isUnfinished !== wasUnfinished) return;
      if (freshWriting) {
        readerState.writing.likes_count = freshWriting.likes_count;
        readerState.writing.liked_by_me = freshWriting.liked_by_me;
      }
    }
  } catch {
    // Fall back to re-rendering current state if refresh fails
  }
  if (readerState.activeEndingId) {
    openEndingReader(readerState.activeEndingId);
  } else {
    renderBookInterface();
  }
});

// React to global theme changes (e.g. from navbar toggle)
window.addEventListener('theme:change', (e) => {
  const readingView = document.getElementById('readingView');
  if (readingView && readingView.classList.contains('active')) {
    if (e.detail && e.detail.theme && e.detail.theme !== readerState.settings.theme) {
      setReaderTheme(e.detail.theme);
    }
  }
});

