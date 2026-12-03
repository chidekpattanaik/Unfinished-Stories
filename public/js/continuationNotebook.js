/**
 * Vertical Notebook Reader & Pagination for Submitted Continuations ONLY.
 * Strictly isolated from the original story reader's horizontal pagination.
 */

const NOTEBOOK_MOBILE_BREAKPOINT = 640;

function getPageBudget(isMobile) {
  return isMobile
    ? { maxChars: 240, maxParagraphs: 3 }
    : { maxChars: 340, maxParagraphs: 4 };
}

/**
 * Split an oversized single paragraph cleanly at word boundaries without
 * breaking any word mid-word or dropping/duplicating characters.
 */
function splitParagraphAtWordBoundary(paragraph, maxChars) {
  const words = paragraph.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];

  const chunks = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxChars || !current) {
      current = candidate;
    } else {
      chunks.push(current);
      current = word;
    }
  }

  if (current) {
    chunks.push(current);
  }
  return chunks;
}

/**
 * Automatically paginate continuation text into readable notebook pages.
 * Short continuations stay on a single page (pages.length === 1).
 */
export function paginateContinuation(content, { isMobile = false, maxChars: customMaxChars, maxParagraphs: customMaxParagraphs } = {}) {
  const normalized = String(content || '').replace(/\r\n/g, '\n').trim();
  if (!normalized) return [['']];

  const defaultBudget = getPageBudget(isMobile);
  const maxChars = customMaxChars || defaultBudget.maxChars;
  const maxParagraphs = customMaxParagraphs || defaultBudget.maxParagraphs;
  const rawParagraphs = normalized
    .split(/\n+/)
    .map(p => p.trim())
    .filter(Boolean);

  const blocks = [];
  for (const para of rawParagraphs) {
    if (para.length <= maxChars) {
      blocks.push(para);
    } else {
      blocks.push(...splitParagraphAtWordBoundary(para, maxChars));
    }
  }

  if (blocks.length === 0) return [['']];

  const pages = [];
  let currentPage = [];
  let currentChars = 0;

  for (const block of blocks) {
    const projectedChars = currentChars + (currentPage.length > 0 ? 1 : 0) + block.length;
    const exceedsBudget =
      currentPage.length > 0 &&
      (projectedChars > maxChars || currentPage.length >= maxParagraphs);

    if (exceedsBudget) {
      pages.push(currentPage);
      currentPage = [block];
      currentChars = block.length;
    } else {
      currentPage.push(block);
      currentChars = projectedChars;
    }
  }

  if (currentPage.length > 0) {
    pages.push(currentPage);
  }

  return pages;
}

function renderSheetParagraphs(paragraphs, escapeHtml) {
  return paragraphs
    .map(p => `<p class="continuation-notebook-para">${escapeHtml(p)}</p>`)
    .join('');
}

/**
 * Render notebook markup for a single continuation card.
 */
export function renderContinuationNotebook(endingId, content, { escapeHtml, currentPage = 1, isMobile = false } = {}) {
  const pages = paginateContinuation(content, { isMobile });
  const totalPages = pages.length;
  const safePage = Math.max(1, Math.min(currentPage, totalPages));
  const activeParagraphs = pages[safePage - 1] || [''];
  const isMultiPage = totalPages > 1;

  return `
    <div
      class="continuation-notebook${isMultiPage ? ' is-multipage' : ''}"
      data-ending-id="${endingId}"
      data-current-page="${safePage}"
      data-total-pages="${totalPages}"
      ${isMultiPage ? 'tabindex="0" role="region" aria-label="Continuation manuscript notebook"' : ''}
    >
      ${isMultiPage ? `
        <div class="continuation-notebook-header">
          <span class="notebook-folio-label">📓 Manuscript Notebook</span>
          <span class="notebook-page-indicator" data-notebook-indicator="${endingId}">
            Page ${safePage} of ${totalPages}
          </span>
        </div>
      ` : ''}

      <div class="continuation-notebook-stage" data-notebook-stage="${endingId}">
        <div class="continuation-notebook-sheet" data-notebook-sheet="${endingId}">
          ${renderSheetParagraphs(activeParagraphs, escapeHtml)}
        </div>
      </div>

      ${isMultiPage ? `
        <div class="continuation-notebook-controls">
          <button
            type="button"
            class="notebook-nav-btn"
            data-action="notebook-page"
            data-dir="up"
            data-ending-id="${endingId}"
            aria-label="Previous continuation page"
            ${safePage <= 1 ? 'disabled' : ''}
          >
            <span aria-hidden="true">▲</span> Prev Page
          </button>
          <span class="notebook-keyboard-hint">Use ▲ / ▼ or arrow keys when focused</span>
          <button
            type="button"
            class="notebook-nav-btn"
            data-action="notebook-page"
            data-dir="down"
            data-ending-id="${endingId}"
            aria-label="Next continuation page"
            ${safePage >= totalPages ? 'disabled' : ''}
          >
            Next Page <span aria-hidden="true">▼</span>
          </button>
        </div>
      ` : ''}
    </div>
  `;
}

// Per-session independent page state & active turn timers keyed by ending ID
const continuationPageState = new Map();
const activeTurnTimers = new Map();
let resizeListenerBound = false;
let lastKnownIsMobile = null;

function isMobileViewport() {
  return typeof window !== 'undefined' && window.innerWidth <= NOTEBOOK_MOBILE_BREAKPOINT;
}

/**
 * Attach vertical page-turn listeners, scoped keyboard navigation, touch swipe,
 * and responsive re-pagination for all rendered continuation notebooks.
 */
export function bindContinuationNotebooks(container, endings, { escapeHtml }) {
  if (!container || !Array.isArray(endings)) return;

  const isMobile = isMobileViewport();
  lastKnownIsMobile = isMobile;

  const endingsMap = new Map();
  for (const ending of endings) {
    endingsMap.set(String(ending.id), ending);
  }

  const cleanupTurnOverlay = (endingId, stageEl, sheetEl) => {
    const existingTimer = activeTurnTimers.get(String(endingId));
    if (existingTimer) {
      clearTimeout(existingTimer);
      activeTurnTimers.delete(String(endingId));
    }
    if (stageEl) {
      stageEl.querySelectorAll('.notebook-leaf-turning, .notebook-underlay-sheet, .notebook-under-shadow').forEach((el) => el.remove());
      stageEl.style.minHeight = '';
    }
    if (sheetEl) {
      sheetEl.classList.remove('notebook-underneath-reveal');
    }
  };

  const updateNotebookPage = (endingId, nextPage, direction = 'down') => {
    const ending = endingsMap.get(String(endingId));
    if (!ending) return;

    const notebookEl = container.querySelector(`.continuation-notebook[data-ending-id="${endingId}"]`);
    if (!notebookEl) return;

    const pages = paginateContinuation(ending.content, { isMobile: isMobileViewport() });
    const totalPages = pages.length;
    const clampedPage = Math.max(1, Math.min(nextPage, totalPages));
    const currentPage = Number(notebookEl.dataset.currentPage) || 1;
    if (clampedPage === currentPage) return;

    const stageEl = notebookEl.querySelector(`[data-notebook-stage="${endingId}"]`);
    const sheetEl = notebookEl.querySelector(`[data-notebook-sheet="${endingId}"]`);

    // Cancel any in-flight turn safely before starting the next one
    cleanupTurnOverlay(endingId, stageEl, sheetEl);

    const outgoingHtml = sheetEl ? sheetEl.innerHTML : '';
    const outgoingHeight = stageEl ? stageEl.offsetHeight : 0;

    continuationPageState.set(String(endingId), clampedPage);
    notebookEl.dataset.currentPage = String(clampedPage);
    notebookEl.dataset.totalPages = String(totalPages);

    const incomingHtml = renderSheetParagraphs(pages[clampedPage - 1] || [''], escapeHtml);
    if (sheetEl) {
      sheetEl.innerHTML = incomingHtml;
    }

    const prefersReduced = typeof window !== 'undefined'
      && typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (!prefersReduced && stageEl && sheetEl && outgoingHtml) {
      const incomingHeight = stageEl.offsetHeight || 0;
      const lockedHeight = Math.max(outgoingHeight, incomingHeight);
      if (lockedHeight > 0) {
        stageEl.style.minHeight = `${lockedHeight}px`;
      }

      const shadowEl = document.createElement('div');
      shadowEl.className = 'notebook-under-shadow';
      shadowEl.setAttribute('aria-hidden', 'true');
      stageEl.appendChild(shadowEl);

      const turningLeaf = document.createElement('div');
      turningLeaf.setAttribute('aria-hidden', 'true');

      if (direction === 'up') {
        const underlayEl = document.createElement('div');
        underlayEl.className = 'notebook-underlay-sheet';
        underlayEl.setAttribute('aria-hidden', 'true');
        underlayEl.innerHTML = outgoingHtml;
        stageEl.appendChild(underlayEl);

        turningLeaf.className = 'notebook-leaf-turning turn-backward';
        turningLeaf.innerHTML = `${incomingHtml}<span class="notebook-leaf-edge-sheen" aria-hidden="true"></span>`;
      } else {
        sheetEl.classList.add('notebook-underneath-reveal');
        turningLeaf.className = 'notebook-leaf-turning turn-forward';
        turningLeaf.innerHTML = `${outgoingHtml}<span class="notebook-leaf-edge-sheen" aria-hidden="true"></span>`;
      }

      stageEl.appendChild(turningLeaf);

      const timer = setTimeout(() => {
        cleanupTurnOverlay(endingId, stageEl, sheetEl);
      }, 370);
      activeTurnTimers.set(String(endingId), timer);
    }

    const indicatorEl = notebookEl.querySelector(`[data-notebook-indicator="${endingId}"]`);
    if (indicatorEl) {
      indicatorEl.textContent = `Page ${clampedPage} of ${totalPages}`;
    }

    const upBtn = notebookEl.querySelector('[data-action="notebook-page"][data-dir="up"]');
    const downBtn = notebookEl.querySelector('[data-action="notebook-page"][data-dir="down"]');
    if (upBtn) upBtn.disabled = clampedPage <= 1;
    if (downBtn) downBtn.disabled = clampedPage >= totalPages;
  };

  container.querySelectorAll('[data-action="notebook-page"]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const endingId = btn.dataset.endingId;
      const dir = btn.dataset.dir === 'up' ? -1 : 1;
      const notebookEl = container.querySelector(`.continuation-notebook[data-ending-id="${endingId}"]`);
      const current = Number(notebookEl?.dataset.currentPage) || 1;
      updateNotebookPage(endingId, current + dir, dir < 0 ? 'up' : 'down');
    });
  });

  container.querySelectorAll('.continuation-notebook.is-multipage').forEach((notebookEl) => {
    const endingId = notebookEl.dataset.endingId;

    // Scoped keyboard navigation ONLY when this continuation notebook is actively focused
    notebookEl.addEventListener('keydown', (e) => {
      const tag = e.target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON' || tag === 'A') {
        return;
      }
      if (typeof window !== 'undefined' && window.getSelection && window.getSelection()?.toString()) {
        return;
      }

      if (e.key === 'ArrowUp' || e.key === 'PageUp') {
        e.preventDefault();
        e.stopPropagation();
        const current = Number(notebookEl.dataset.currentPage) || 1;
        updateNotebookPage(endingId, current - 1, 'up');
      } else if (e.key === 'ArrowDown' || e.key === 'PageDown') {
        e.preventDefault();
        e.stopPropagation();
        const current = Number(notebookEl.dataset.currentPage) || 1;
        updateNotebookPage(endingId, current + 1, 'down');
      }
    });

    // Touch swipe navigation on mobile
    const sheetEl = notebookEl.querySelector(`[data-notebook-sheet="${endingId}"]`);
    if (sheetEl) {
      let startX = 0;
      let startY = 0;
      sheetEl.addEventListener('touchstart', (e) => {
        if (e.touches && e.touches.length === 1) {
          startX = e.touches[0].clientX;
          startY = e.touches[0].clientY;
        }
      }, { passive: true });

      sheetEl.addEventListener('touchend', (e) => {
        if (!e.changedTouches || e.changedTouches.length !== 1) return;
        const dx = e.changedTouches[0].clientX - startX;
        const dy = startY - e.changedTouches[0].clientY;
        if (Math.abs(dy) >= 40 && Math.abs(dy) > Math.abs(dx) * 1.2) {
          const current = Number(notebookEl.dataset.currentPage) || 1;
          if (dy > 0) {
            updateNotebookPage(endingId, current + 1, 'down');
          } else {
            updateNotebookPage(endingId, current - 1, 'up');
          }
        }
      }, { passive: true });
    }
  });

  // Responsive re-pagination when viewport crosses mobile/desktop threshold
  if (!resizeListenerBound && typeof window !== 'undefined') {
    resizeListenerBound = true;
    window.addEventListener('resize', () => {
      const nextIsMobile = isMobileViewport();
      if (nextIsMobile === lastKnownIsMobile) return;
      lastKnownIsMobile = nextIsMobile;
      const host = document.getElementById('continuationsSectionContainer');
      if (!host) return;
      host.querySelectorAll('.continuation-notebook').forEach((notebookEl) => {
        const endingId = notebookEl.dataset.endingId;
        const ending = endingsMap.get(String(endingId));
        if (!ending) return;
        const savedPage = continuationPageState.get(String(endingId)) || Number(notebookEl.dataset.currentPage) || 1;
        const wrapper = notebookEl.parentElement;
        if (wrapper) {
          wrapper.innerHTML = renderContinuationNotebook(endingId, ending.content, {
            escapeHtml,
            currentPage: savedPage,
            isMobile: nextIsMobile
          });
        }
      });
      bindContinuationNotebooks(host, Array.from(endingsMap.values()), { escapeHtml });
    });
  }
}

export function getStoredNotebookPage(endingId) {
  return continuationPageState.get(String(endingId)) || 1;
}
