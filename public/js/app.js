/**
 * Main Application Orchestrator
 */
import { API } from './api.js';
import { initTheme, applyTheme } from './theme.js';
import { initAuth, getCurrentUser, openAuthModal, showToast } from './auth.js';
import {
  renderShortStoryCard,
  renderPoetryCard,
  renderCoupletCard,
  renderUnfinishedCard,
  renderWriterCard,
  renderProfileModalContent,
  renderDedicatedStoryCard,
  renderDedicatedPoemCard,
  renderDedicatedCoupletCard,
  renderSkeletonCards,
  renderEmptyState,
  renderErrorState,
  parseCoupletLines,
  formatDate
} from './components.js';
import { registerRoute, initRouter, switchView, navigateTo } from './router.js';
import { openBookReader, openUnfinishedStoryReader } from './reader.js';
import { openWriterProfilePage } from './profile.js';
import { initWritingStudio, openWritingStudio, executeManuscriptDeletion } from './editor.js';
import { handleLikeToggle, bindLikersTrigger } from './likes.js';

// Cache for search/filtering
let cachedStories = [];
let cachedPoems = [];
let cachedCouplets = [];
let cachedUnfinished = [];
let cachedWriters = [];
let homeLoadedOnce = false;
let activeCoupletFolioId = null;
let coupletFolioLoadSeq = 0;

document.addEventListener('DOMContentLoaded', async () => {
  // 1. Initialize Theme & Auth
  initTheme();
  await initAuth();

  // 2. Setup Modals, Writing Studio, & Event Listeners
  setupModals();
  initWritingStudio();
  setupGlobalActions();

  // 3. Register Client Routes (Three Primary Writing Areas: Prose, Poetry, Unfinished)
  registerRoute('home', () => {
    switchView('homeView');
    loadHomeFeed();
  });

  registerRoute('prose', () => {
    switchView('storiesView');
    loadStoriesPage();
  });

  registerRoute('stories', () => {
    switchView('storiesView');
    loadStoriesPage();
  });

  registerRoute('poetry', () => {
    switchView('poetryView');
    loadPoetryPage();
  });

  registerRoute('couplets', () => {
    switchView('coupletsView');
    loadCoupletsPage();
  });

  registerRoute('unfinished', () => {
    switchView('unfinishedView');
    loadUnfinishedPage();
  });

  registerRoute('couplet', (id) => {
    if (id) {
      openCoupletFolio(id);
    } else {
      switchView('coupletsView');
      loadCoupletsPage();
    }
  });

  registerRoute('reading', (id) => {
    switchView('readingView');
    openBookReader(id);
  });

  registerRoute('story', (id, extra = []) => {
    switchView('readingView');
    const focusEndingId = (extra[0] === 'continuation' && extra[1]) ? extra[1] : null;
    openUnfinishedStoryReader(id, focusEndingId);
  });

  registerRoute('discover', async () => {
    switchView('homeView');
    await loadHomeFeed();
    setTimeout(() => scrollToSection('writersSection'), 60);
  });

  registerRoute('writers', () => {
    switchView('writersView');
    loadWritersDirectoryPage();
  });

  registerRoute('explore', async () => {
    switchView('homeView');
    await loadHomeFeed();
    setTimeout(() => scrollToSection('writingAreasIntro'), 60);
  });

  registerRoute('writer', (username) => {
    switchView('profileView');
    openWriterProfilePage(username);
  });

  registerRoute('profile', (username) => {
    switchView('profileView');
    openWriterProfilePage(username);
  });

  registerRoute('login', () => {
    const homeView = document.getElementById('homeView');
    if (homeView?.classList.contains('active') && !homeLoadedOnce) {
      loadHomeFeed();
    }
    openAuthModal('login');
  });

  registerRoute('register', () => {
    const homeView = document.getElementById('homeView');
    if (homeView?.classList.contains('active') && !homeLoadedOnce) {
      loadHomeFeed();
    }
    openAuthModal('register');
  });

  // 4. Initialize Router
  initRouter();
});

// ==========================================================================
// 1. Home / Discover Feed
// ==========================================================================
async function loadHomeFeed() {
  const shortStoriesList = document.getElementById('shortStoriesList');
  const poetryList = document.getElementById('poetryList');
  const coupletsList = document.getElementById('coupletsList');
  const unfinishedList = document.getElementById('unfinishedStoriesList');
  const writersList = document.getElementById('writersList');

  const totalStoriesCountEl = document.getElementById('pulseStoriesCount');
  const totalWritersCountEl = document.getElementById('pulseWritersCount');
  if (totalStoriesCountEl) totalStoriesCountEl.textContent = '…';
  if (totalWritersCountEl) totalWritersCountEl.textContent = '…';

  homeLoadedOnce = true;

  if (shortStoriesList) shortStoriesList.innerHTML = renderSkeletonCards(3);
  if (poetryList) poetryList.innerHTML = renderSkeletonCards(3);
  if (coupletsList) coupletsList.innerHTML = renderSkeletonCards(3);
  if (unfinishedList) unfinishedList.innerHTML = renderSkeletonCards(3);
  if (writersList) writersList.innerHTML = renderSkeletonCards(3);

  try {
    const discoverData = await API.getDiscover();

    const shortStories = discoverData.recent_short_stories || [];
    const poetry = discoverData.recent_poetry || [];
    const couplets = discoverData.recent_couplets || [];
    const unfinished = discoverData.unfinished_stories || [];
    const writers = discoverData.writers || [];
    const totalWriters = Number(discoverData.total_writers_count ?? writers.length) || 0;

    // Render Short Stories Summary
    if (shortStoriesList) {
      if (shortStories.length > 0) {
        shortStoriesList.innerHTML = shortStories.map(s => renderShortStoryCard(s)).join('');
      } else {
        shortStoriesList.innerHTML = renderEmptyState({
          title: 'No prose stories yet',
          message: 'The shelves are clear. Be the first to publish a prose tale!',
          actionBtnHtml: '<button type="button" class="btn btn-primary btn-sm" data-action="open-write" data-type="short_story">Write Prose</button>'
        });
      }
    }

    // Render Poetry Summary
    if (poetryList) {
      if (poetry.length > 0) {
        poetryList.innerHTML = poetry.map(p => renderPoetryCard(p)).join('');
      } else {
        poetryList.innerHTML = renderEmptyState({
          title: 'The alcove is quiet',
          message: 'No poems published yet. Share your verse!',
          actionBtnHtml: '<button type="button" class="btn btn-primary btn-sm" data-action="open-write" data-type="poetry">Write Poetry</button>'
        });
      }
    }

    // Render Couplets Summary
    if (coupletsList) {
      if (couplets.length > 0) {
        coupletsList.innerHTML = couplets.map(c => renderCoupletCard(c)).join('');
      } else {
        coupletsList.innerHTML = renderEmptyState({
          title: 'No couplets yet',
          message: 'Two paired lines hold an entire quiet truth. Pen the first couplet!',
          actionBtnHtml: '<button type="button" class="btn btn-primary btn-sm" data-action="open-write" data-type="couplet">Pen a Couplet</button>'
        });
      }
    }

    // Render Unfinished Stories Summary
    if (unfinishedList) {
      if (unfinished.length > 0) {
        unfinishedList.innerHTML = unfinished.map(u => renderUnfinishedCard(u)).join('');
      } else {
        unfinishedList.innerHTML = renderEmptyState({
          title: 'No unfinished tales waiting',
          message: 'Begin an open story and invite fellow writers to write the ending.',
          actionBtnHtml: '<button type="button" class="btn btn-primary btn-sm" data-action="open-write" data-type="unfinished">+ Start an Unfinished Tale</button>'
        });
      }
    }

    // Render Writers Summary (Total joined count + Meet the Writers CTA)
    if (writersList) {
      if (totalWriters > 0) {
        const writerNoun = totalWriters === 1 ? 'Writer' : 'Writers';
        writersList.innerHTML = `
          <div class="writers-summary-card">
            <div class="writers-summary-info">
              <span class="writers-summary-count" id="writersJoinedCountLabel">${totalWriters} ${writerNoun} Joined</span>
              <p class="writers-summary-desc">
                Explore every registered author on Hearth &amp; Folio, read their works, and connect through their folio.
              </p>
            </div>
            <a href="#writers" class="btn btn-primary" id="meetWritersBtn" data-action="open-writers-directory">
              Meet the Writers →
            </a>
          </div>
        `;
      } else {
        writersList.innerHTML = renderEmptyState({
          title: 'No writers discovered yet',
          message: 'Be the first writer to join our literary community!',
          actionBtnHtml: '<button type="button" class="btn btn-primary btn-sm" data-action="open-register">Join Community</button>'
        });
      }
    }

    // Update Community Statistics Strip using true DB totals
    const totalPublished = Number(
      discoverData.total_published_count ?? (shortStories.length + unfinished.length + poetry.length + couplets.length)
    );
    if (totalStoriesCountEl) totalStoriesCountEl.textContent = (Number.isFinite(totalPublished) ? totalPublished : 0).toString();
    if (totalWritersCountEl) totalWritersCountEl.textContent = (Number.isFinite(totalWriters) ? totalWriters : 0).toString();
  } catch (err) {
    console.error('Error loading discover content:', err);
    if (totalStoriesCountEl) totalStoriesCountEl.textContent = '—';
    if (totalWritersCountEl) totalWritersCountEl.textContent = '—';
    const homeShelves = [
      { el: shortStoriesList, title: 'Could not load prose stories' },
      { el: poetryList, title: 'Could not load poetry' },
      { el: coupletsList, title: 'Could not load couplets' },
      { el: unfinishedList, title: 'Could not load unfinished stories' },
      { el: writersList, title: 'Could not load community writers' }
    ];
    homeShelves.forEach(({ el, title }, idx) => {
      if (el) {
        el.innerHTML = renderErrorState({
          title,
          message: 'We could not reach the literary library. Please try again.',
          retryBtnId: `retryHomeBtn-${idx}`
        });
        const btn = el.querySelector(`#retryHomeBtn-${idx}`);
        if (btn) btn.dataset.action = 'retry-home';
      }
    });
  }
}

// ==========================================================================
// 2. Dedicated Stories Page
// ==========================================================================
async function loadStoriesPage() {
  const grid = document.getElementById('allStoriesGrid');
  const counter = document.getElementById('storiesResultsCounter');
  const searchInput = document.getElementById('storySearchInput');

  if (!grid) return;

  // Show loading skeleton
  grid.innerHTML = renderSkeletonCards(6);
  if (counter) counter.textContent = 'Gathering stories...';

  try {
    cachedStories = await API.getWritings('short_story');

    const renderList = (storiesToRender) => {
      if (!storiesToRender || storiesToRender.length === 0) {
        grid.innerHTML = renderEmptyState({
          title: 'No stories found',
          message: searchInput?.value ? 'No stories match your search query.' : 'No short stories on the shelf yet. Be the first to share one!',
          actionBtnHtml: '<button type="button" class="btn btn-primary btn-sm" id="emptyWriteStoryBtn" data-action="open-write" data-type="short_story">Write a Story</button>'
        });
        if (counter) counter.textContent = 'Showing 0 stories';
      } else {
        grid.innerHTML = storiesToRender.map(s => renderDedicatedStoryCard(s)).join('');
        if (counter) counter.textContent = `Showing ${storiesToRender.length} ${storiesToRender.length === 1 ? 'short story' : 'short stories'}`;
      }
    };

    renderList(cachedStories);

    // Setup live search filter
    if (searchInput) {
      searchInput.oninput = (e) => {
        const query = e.target.value.toLowerCase().trim();
        const filtered = cachedStories.filter(s =>
          s.title.toLowerCase().includes(query) ||
          s.author_username.toLowerCase().includes(query) ||
          s.content.toLowerCase().includes(query)
        );
        renderList(filtered);
      };
    }

  } catch (err) {
    console.error('Error loading stories:', err);
    grid.innerHTML = renderErrorState({
      title: 'Could not load short stories',
      message: 'The library shelf is currently unreachable. Please try again.',
      retryBtnId: 'retryStoriesBtn'
    });
    document.getElementById('retryStoriesBtn')?.addEventListener('click', loadStoriesPage);
  }
}

// ==========================================================================
// 3. Dedicated Poetry Page
// ==========================================================================
async function loadPoetryPage() {
  const grid = document.getElementById('allPoetryGrid');
  const counter = document.getElementById('poetryResultsCounter');
  const searchInput = document.getElementById('poetrySearchInput');

  if (!grid) return;

  // Show loading skeleton
  grid.innerHTML = renderSkeletonCards(6);
  if (counter) counter.textContent = 'Listening for poems...';

  try {
    cachedPoems = await API.getWritings('poetry');

    const renderList = (poemsToRender) => {
      if (!poemsToRender || poemsToRender.length === 0) {
        grid.innerHTML = renderEmptyState({
          title: 'No verses found',
          message: searchInput?.value ? 'No poems match your search query.' : 'The alcove is quiet. Compose the very first poem!',
          actionBtnHtml: '<button type="button" class="btn btn-primary btn-sm" id="emptyWritePoemBtn" data-action="open-write" data-type="poetry">Write Poetry</button>'
        });
        if (counter) counter.textContent = 'Showing 0 poems';
      } else {
        grid.innerHTML = poemsToRender.map(p => renderDedicatedPoemCard(p)).join('');
        if (counter) counter.textContent = `Showing ${poemsToRender.length} ${poemsToRender.length === 1 ? 'poem' : 'poems'}`;
      }
    };

    renderList(cachedPoems);

    // Setup live search filter
    if (searchInput) {
      searchInput.oninput = (e) => {
        const query = e.target.value.toLowerCase().trim();
        const filtered = cachedPoems.filter(p =>
          p.title.toLowerCase().includes(query) ||
          p.author_username.toLowerCase().includes(query) ||
          p.content.toLowerCase().includes(query)
        );
        renderList(filtered);
      };
    }

  } catch (err) {
    console.error('Error loading poetry:', err);
    grid.innerHTML = renderErrorState({
      title: 'Could not load poetry',
      message: 'The poetry alcove is currently unreachable. Please try again.',
      retryBtnId: 'retryPoetryBtn'
    });
    document.getElementById('retryPoetryBtn')?.addEventListener('click', loadPoetryPage);
  }
}

// ==========================================================================
// 3a-2. Dedicated Couplets Page
// ==========================================================================
async function loadCoupletsPage() {
  const grid = document.getElementById('allCoupletsGrid');
  const counter = document.getElementById('coupletsResultsCounter');
  const searchInput = document.getElementById('coupletSearchInput');

  if (!grid) return;

  grid.innerHTML = renderSkeletonCards(6);
  if (counter) counter.textContent = 'Gathering couplets...';

  try {
    cachedCouplets = await API.getWritings('couplet');

    const renderList = (coupletsToRender) => {
      if (!coupletsToRender || coupletsToRender.length === 0) {
        grid.innerHTML = renderEmptyState({
          title: 'No couplets found',
          message: searchInput?.value ? 'No couplets match your search query.' : 'No couplets published yet. Pair two poetic lines to begin!',
          actionBtnHtml: '<button type="button" class="btn btn-primary btn-sm" id="emptyWriteCoupletBtn" data-action="open-write" data-type="couplet">Pen a Couplet</button>'
        });
        if (counter) counter.textContent = 'Showing 0 couplets';
      } else {
        grid.innerHTML = coupletsToRender.map(c => renderDedicatedCoupletCard(c)).join('');
        if (counter) counter.textContent = `Showing ${coupletsToRender.length} ${coupletsToRender.length === 1 ? 'couplet' : 'couplets'}`;
      }
    };

    renderList(cachedCouplets);

    if (searchInput) {
      searchInput.oninput = (e) => {
        const query = e.target.value.toLowerCase().trim();
        const filtered = cachedCouplets.filter(c =>
          (c.title || '').toLowerCase().includes(query) ||
          c.author_username.toLowerCase().includes(query) ||
          c.content.toLowerCase().includes(query)
        );
        renderList(filtered);
      };
    }
  } catch (err) {
    console.error('Error loading couplets:', err);
    if (counter) counter.textContent = 'Couplets unavailable';
    grid.innerHTML = renderErrorState({
      title: 'Could not load couplets',
      message: 'The couplets collection is currently unreachable. Please try again.',
      retryBtnId: 'retryCoupletsBtn'
    });
    document.getElementById('retryCoupletsBtn')?.addEventListener('click', loadCoupletsPage);
  }
}

/**
 * Open a Couplet Folio inside the shared literary #readingView reader
 * so Prose, Poetry, and Couplets share one cohesive reading experience.
 */
export async function openCoupletFolio(id) {
  const container = document.getElementById('readingPageContent');
  if (!container) return;

  document.getElementById('readerModal')?.classList.remove('open');
  activeCoupletFolioId = String(id);
  const seq = ++coupletFolioLoadSeq;

  switchView('readingView');

  const getActiveTheme = () => (document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light');
  const currentTheme = getActiveTheme();

  container.innerHTML = `
    <div class="reader-viewport book-theme-${currentTheme}" id="readerViewport">
      <nav class="reader-top-bar" aria-label="Reading Controls">
        <a href="#couplets" class="reader-shelf-link" id="readerBackLink">
          <span>← Back to Couplets</span>
        </a>
      </nav>
      <div class="book-reader density-compact book-font-times" id="bookReaderStand">
        <article class="book-page couplet-book-page" role="region" aria-label="Couplet Folio">
          <div class="book-spine-gutter" aria-hidden="true"></div>
          <div class="book-ribbon" aria-hidden="true"></div>
          <main class="book-page-body couplet-book-body">
            <div style="text-align: center; padding: 2.5rem 1rem; color: var(--text-muted); font-family: var(--font-serif); font-style: italic;">
              Opening couplet…
            </div>
          </main>
        </article>
      </div>
    </div>
  `;

  try {
    const writing = await API.getWritingById(id);
    if (seq !== coupletFolioLoadSeq) return;

    if (!writing || writing.type !== 'couplet') {
      container.innerHTML = `
        <div class="reader-viewport book-theme-${getActiveTheme()}" id="readerViewport">
          <nav class="reader-top-bar" aria-label="Reading Controls">
            <a href="#couplets" class="reader-shelf-link" id="readerBackLink"><span>← Back to Couplets</span></a>
          </nav>
          <div class="empty-state">
            <span class="empty-icon">✨</span>
            <h3>Couplet Not Found</h3>
            <p>This couplet may have been removed by its author.</p>
          </div>
        </div>
      `;
      return;
    }

    const [line1, line2] = parseCoupletLines(writing.content);
    const hasTitle = Boolean(writing.title && writing.title.trim());
    const dateFormatted = formatDate(writing.created_at);
    const currentUser = getCurrentUser();
    const isOwner = Boolean(currentUser && (currentUser.id === writing.user_id || currentUser.username === writing.author_username));
    const coupletLikesCount = Number(writing.likes_count) || 0;
    const coupletLiked = Boolean(writing.liked_by_me);
    const activeTheme = getActiveTheme();

    container.innerHTML = `
      <div class="reader-viewport book-theme-${activeTheme}" id="readerViewport">
        <nav class="reader-top-bar" aria-label="Reading Controls">
          <a href="#couplets" class="reader-shelf-link" id="readerBackLink">
            <span>← Back to Couplets</span>
          </a>

          <div class="reader-controls-cluster">
            <button id="coupletFolioThemeToggle" type="button" class="reader-btn" title="${activeTheme === 'light' ? 'Switch to Night Charcoal reading mode' : 'Switch to Warm Paper reading mode'}">
              ${activeTheme === 'light' ? '🌙 Night Mode' : '☀️ Paper Mode'}
            </button>

            <button
              type="button"
              class="btn-like-continuation reader-like-btn${coupletLiked ? ' liked' : ''}"
              id="coupletFolioLikeBtn"
              data-content-type="writing"
              data-id="${writing.id}"
              data-liked="${coupletLiked ? '1' : '0'}"
              aria-pressed="${coupletLiked ? 'true' : 'false'}"
              title="${coupletLiked ? 'Unlike this couplet' : 'Like this couplet'}"
              aria-label="${coupletLiked ? 'Unlike' : 'Like'} couplet"
            >
              <span class="like-heart" aria-hidden="true">${coupletLiked ? '♥' : '♡'}</span>
              <span
                class="like-count"
                data-action="view-likers"
                data-content-type="writing"
                data-id="${writing.id}"
                role="button"
                tabindex="0"
                title="View who liked this"
              >${coupletLikesCount}</span>
            </button>

            <button type="button" class="reader-btn" id="coupletFolioCopyBtn" title="Copy couplet">
              <span>📋 Copy</span>
            </button>
            <button type="button" class="reader-btn" id="coupletFolioShareBtn" title="Share this couplet">
              <span>🔗 Share</span>
            </button>

            ${isOwner ? `
              <div class="reader-divider-vert"></div>
              <button type="button" class="reader-btn" id="coupletFolioEditBtn" title="Edit this couplet" style="color: var(--accent); font-weight: 600;">
                <span>✏️ Edit</span>
              </button>
              <button type="button" class="reader-btn" id="coupletFolioDeleteBtn" title="Delete this couplet" style="color: #c0392b;">
                <span>🗑️ Delete</span>
              </button>
            ` : ''}
          </div>
        </nav>

        <div class="book-reader density-compact book-font-times" id="bookReaderStand">
          <article class="book-page couplet-book-page" role="region" aria-label="Couplet Folio">
            <div class="book-spine-gutter" aria-hidden="true"></div>
            <div class="book-ribbon" aria-hidden="true"></div>

            <header>
              <div class="book-cover-header couplet-cover-header">
                <span class="book-genre-badge">Two-Line Couplet</span>
                ${hasTitle ? `<h1 class="book-title couplet-book-title" dir="auto">${escapeHtml(writing.title)}</h1>` : ''}
                <div class="book-author-line">
                  <span class="book-author-label">Penned by:</span>
                  <button type="button" class="book-author-btn" data-writer="${escapeHtml(writing.author_username)}" title="View ${escapeHtml(writing.author_username)}'s profile">
                    <span class="book-author-avatar">${escapeHtml(writing.author_username.charAt(0).toUpperCase())}</span>
                    <span>@${escapeHtml(writing.author_username)}</span>
                  </button>
                  <span class="book-meta-details">• ${dateFormatted}</span>
                </div>
                <span class="book-fleuron" aria-hidden="true">❧</span>
              </div>
            </header>

            <main class="book-page-body couplet-book-body">
              <div class="couplet-folio-lines">
                <div class="couplet-folio-line couplet-folio-line-first" dir="auto">${escapeHtml(line1)}</div>
                <div class="couplet-folio-line couplet-folio-line-second" dir="auto">${escapeHtml(line2)}</div>
              </div>
            </main>

            <footer class="book-page-footer">
              <div class="book-progress-track">
                <div class="book-progress-bar" style="width: 100%;"></div>
              </div>
              <div class="book-page-number">Folio • Couplet</div>
            </footer>
          </article>
        </div>
      </div>
    `;

    document.getElementById('coupletFolioThemeToggle')?.addEventListener('click', () => {
      const nextTheme = getActiveTheme() === 'dark' ? 'light' : 'dark';
      applyTheme(nextTheme);
    });

    const coupletLikeBtn = document.getElementById('coupletFolioLikeBtn');
    bindLikersTrigger(coupletLikeBtn);
    coupletLikeBtn?.addEventListener('click', (e) => {
      handleLikeToggle(e.currentTarget);
    });

    document.getElementById('coupletFolioCopyBtn')?.addEventListener('click', async () => {
      const copyText = hasTitle ? `${writing.title}\n\n${line1}\n${line2}` : `${line1}\n${line2}`;
      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(copyText);
          showToast('Couplet copied to clipboard.', 'success');
        } else {
          showToast('Clipboard copy unavailable in this browser.', 'info');
        }
      } catch (err) {
        showToast('Could not copy to clipboard.', 'error');
      }
    });

    document.getElementById('coupletFolioShareBtn')?.addEventListener('click', () => {
      const shareUrl = `${window.location.origin}/share/writing/${encodeURIComponent(writing.id)}`;
      const shareTitle = hasTitle ? writing.title : 'A couplet';
      if (navigator.share && typeof navigator.share === 'function') {
        navigator.share({
          title: `${shareTitle} — The Hearth & Folio`,
          text: `${line1}\n${line2}`,
          url: shareUrl
        }).catch(err => {
          if (err && err.name !== 'AbortError') {
            navigator.clipboard?.writeText(shareUrl)
              .then(() => showToast('Couplet link copied!', 'success'))
              .catch(() => showToast('Copy the link: ' + shareUrl, 'info'));
          }
        });
      } else if (navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(shareUrl)
          .then(() => showToast('Couplet link copied!', 'success'))
          .catch(() => showToast('Copy the link: ' + shareUrl, 'info'));
      } else {
        showToast('Copy the link: ' + shareUrl, 'info');
      }
    });

    if (isOwner) {
      document.getElementById('coupletFolioEditBtn')?.addEventListener('click', () => {
        openWritingStudio({
          mode: 'edit',
          type: 'couplet',
          manuscript: { ...writing, kind: 'writing' },
          onSuccess: () => {
            if (homeLoadedOnce) loadHomeFeed();
            if (document.getElementById('coupletsView')?.classList.contains('active')) loadCoupletsPage();
            if (document.getElementById('readingView')?.classList.contains('active') && activeCoupletFolioId === String(writing.id)) {
              openCoupletFolio(writing.id);
            }
          }
        });
      });

      document.getElementById('coupletFolioDeleteBtn')?.addEventListener('click', () => {
        executeManuscriptDeletion(writing.id, 'writing', 'couplet', () => {
          activeCoupletFolioId = null;
          if (homeLoadedOnce) loadHomeFeed();
          navigateTo('couplets');
        });
      });
    }
  } catch (err) {
    if (seq !== coupletFolioLoadSeq) return;
    console.error('Error loading couplet folio:', err);
    container.innerHTML = `
      <div class="reader-viewport book-theme-${getActiveTheme()}" id="readerViewport">
        <nav class="reader-top-bar" aria-label="Reading Controls">
          <a href="#couplets" class="reader-shelf-link" id="readerBackLink"><span>← Back to Couplets</span></a>
        </nav>
        ${renderErrorState({
          title: 'Could not open couplet',
          message: 'Please try again in a moment.',
          retryBtnId: 'retryCoupletFolioBtn'
        })}
      </div>
    `;
    document.getElementById('retryCoupletFolioBtn')?.addEventListener('click', () => openCoupletFolio(id));
  }
}

// ==========================================================================
// 3b. Dedicated Unfinished Stories Page (Special Story Experience)
// ==========================================================================
async function loadUnfinishedPage() {
  const grid = document.getElementById('allUnfinishedGrid');
  const counter = document.getElementById('unfinishedResultsCounter');
  const searchInput = document.getElementById('unfinishedSearchInput');

  if (!grid) return;

  grid.innerHTML = renderSkeletonCards(6);
  if (counter) counter.textContent = 'Gathering unfinished stories...';

  try {
    cachedUnfinished = await API.getStories();

    const renderList = (storiesToRender) => {
      if (!storiesToRender || storiesToRender.length === 0) {
        grid.innerHTML = renderEmptyState({
          title: 'No unfinished stories found',
          message: searchInput?.value ? 'No unfinished stories match your search query.' : 'No stories waiting for endings yet. Pick up the quill and begin an open tale!',
          actionBtnHtml: '<button type="button" class="btn btn-primary btn-sm" id="emptyWriteUnfinishedBtn" data-action="open-write" data-type="unfinished">+ Start an Unfinished Tale</button>'
        });
        if (counter) counter.textContent = 'Showing 0 unfinished stories';
      } else {
        grid.innerHTML = storiesToRender.map(u => renderUnfinishedCard(u)).join('');
        if (counter) counter.textContent = `Showing ${storiesToRender.length} ${storiesToRender.length === 1 ? 'unfinished story' : 'unfinished stories'}`;
      }
    };

    renderList(cachedUnfinished);

    if (searchInput) {
      searchInput.oninput = (e) => {
        const query = e.target.value.toLowerCase().trim();
        const filtered = cachedUnfinished.filter(u =>
          u.title.toLowerCase().includes(query) ||
          u.author_username.toLowerCase().includes(query) ||
          u.content.toLowerCase().includes(query)
        );
        renderList(filtered);
      };
    }

  } catch (err) {
    console.error('Error loading unfinished stories:', err);
    grid.innerHTML = renderErrorState({
      title: 'Could not load unfinished stories',
      message: 'The shelf of unfinished tales is currently unreachable. Please try again.',
      retryBtnId: 'retryUnfinishedBtn'
    });
    document.getElementById('retryUnfinishedBtn')?.addEventListener('click', loadUnfinishedPage);
  }
}

// ==========================================================================
// 3c. Dedicated Writers Directory Page (All Registered Writers)
// ==========================================================================
async function loadWritersDirectoryPage() {
  const grid = document.getElementById('allWritersGrid');
  const counter = document.getElementById('writersResultsCounter');
  const badge = document.getElementById('writersDirectoryCountBadge');
  const searchInput = document.getElementById('writerSearchInput');

  if (!grid) return;

  grid.innerHTML = renderSkeletonCards(6);
  if (counter) counter.textContent = 'Gathering writers...';

  try {
    const { writers, total_count } = await API.getAllWriters();
    cachedWriters = writers || [];
    const totalCount = Number(total_count ?? cachedWriters.length) || 0;

    if (badge) {
      badge.textContent = `${totalCount} ${totalCount === 1 ? 'Writer' : 'Writers'} Joined`;
    }

    const renderList = (writersToRender) => {
      if (!writersToRender || writersToRender.length === 0) {
        grid.innerHTML = renderEmptyState({
          title: 'No writers found',
          message: searchInput?.value ? 'No writers match your search query.' : 'No registered writers yet. Be the first to join!',
          actionBtnHtml: '<button type="button" class="btn btn-primary btn-sm" data-action="open-register">Join Community</button>'
        });
        if (counter) counter.textContent = 'Showing 0 writers';
      } else {
        grid.innerHTML = writersToRender.map(w => renderWriterCard(w)).join('');
        if (counter) counter.textContent = `Showing ${writersToRender.length} of ${totalCount} ${totalCount === 1 ? 'writer' : 'writers'}`;
      }
    };

    renderList(cachedWriters);

    if (searchInput && !searchInput.dataset.bound) {
      searchInput.dataset.bound = 'true';
      searchInput.addEventListener('input', (e) => {
        const query = e.target.value.toLowerCase().trim();
        const filtered = cachedWriters.filter(w =>
          (w.username || '').toLowerCase().includes(query) ||
          (w.bio || '').toLowerCase().includes(query)
        );
        renderList(filtered);
      });
    }
  } catch (err) {
    console.error('Error loading writers directory:', err);
    if (counter) counter.textContent = 'Writers unavailable';
    grid.innerHTML = renderErrorState({
      title: 'Could not load writers directory',
      message: 'The writers directory is currently unreachable. Please try again.',
      retryBtnId: 'retryWritersDirectoryBtn'
    });
    document.getElementById('retryWritersDirectoryBtn')?.addEventListener('click', loadWritersDirectoryPage);
  }
}

// ==========================================================================
// 4. Dedicated Reading Page View
// ==========================================================================
async function openReadingPage(id) {
  return openBookReader(id);
}

// ==========================================================================
// 5. Global Actions & Modals
// ==========================================================================
function setupGlobalActions() {
  document.addEventListener('click', async (e) => {
    // 1. Author Pill / Profile Click
    const writerBtn = e.target.closest('[data-writer]');
    if (writerBtn) {
      e.preventDefault();
      document.getElementById('readerModal')?.classList.remove('open');
      document.getElementById('profileModal')?.classList.remove('open');
      const username = writerBtn.dataset.writer;
      openWriterProfile(username);
      return;
    }

    // 2. Open Couplet Folio (Unified #readingView reader)
    const openCoupletBtn = e.target.closest('[data-action="open-couplet"]');
    if (openCoupletBtn) {
      e.preventDefault();
      const id = openCoupletBtn.dataset.id;
      if (id) navigateTo(`couplet/${id}`);
      return;
    }

    // 2b. Read Short Story / Poem Click -> opens reading page
    const readWritingBtn = e.target.closest('[data-action="read-writing"]');
    if (readWritingBtn) {
      e.preventDefault();
      const id = readWritingBtn.dataset.id;
      navigateTo(`reading/${id}`);
      return;
    }

    // 3. Read Unfinished Story Click -> opens digital book reader
    const readStoryBtn = e.target.closest('[data-action="read-story"]');
    if (readStoryBtn) {
      e.preventDefault();
      const id = readStoryBtn.dataset.id;
      navigateTo(`story/${id}`);
      return;
    }

    // 3b. Card-level click fallback (clicking on card background/excerpt)
    const cardEl = e.target.closest('.writing-card, .story-card-dedicated, .poem-card-dedicated, .couplet-card-dedicated');
    if (cardEl && !e.target.closest('button, a, input, textarea, [data-writer]')) {
      const id = cardEl.dataset.id;
      const kind = cardEl.dataset.kind;
      if (id) {
        e.preventDefault();
        if (kind === 'couplet' || cardEl.classList.contains('card-couplet') || cardEl.classList.contains('couplet-card-dedicated')) {
          navigateTo(`couplet/${id}`);
        } else if (kind === 'story' || cardEl.classList.contains('card-unfinished')) {
          navigateTo(`story/${id}`);
        } else {
          navigateTo(`reading/${id}`);
        }
        return;
      }
    }

    // 4. Start Writing Hero / Nav Buttons
    if (e.target.closest('#startWritingHeroBtn') || e.target.closest('#navWriteBtn')) {
      e.preventDefault();
      document.getElementById('navLinks')?.classList.remove('open');
      document.getElementById('mobileMenuBtn')?.setAttribute('aria-expanded', 'false');
      openWriteModal();
      return;
    }

    // 4b. Dedicated Page Write Buttons
    if (e.target.closest('#storiesWriteBtn')) {
      e.preventDefault();
      openWriteModal('short_story');
      return;
    }
    if (e.target.closest('#poetryWriteBtn')) {
      e.preventDefault();
      openWriteModal('poetry');
      return;
    }
    if (e.target.closest('#coupletsWriteBtn')) {
      e.preventDefault();
      openWriteModal('couplet');
      return;
    }
    if (e.target.closest('#unfinishedWriteBtn')) {
      e.preventDefault();
      openWriteModal('unfinished');
      return;
    }

    // 4c. Quick Start Unfinished Tale Button
    if (e.target.closest('#newUnfinishedQuickBtn')) {
      e.preventDefault();
      openWriteModal('unfinished');
      return;
    }

    // 4c-2. Delegated Write / Register / Home Retry Triggers
    const openWriteBtn = e.target.closest('[data-action="open-write"]');
    if (openWriteBtn) {
      e.preventDefault();
      openWriteModal(openWriteBtn.dataset.type || 'short_story');
      return;
    }

    if (e.target.closest('[data-action="open-register"]')) {
      e.preventDefault();
      openAuthModal('register');
      return;
    }

    if (e.target.closest('[data-action="retry-home"]')) {
      e.preventDefault();
      loadHomeFeed();
      return;
    }

    // 4d. Explore Hero Button (stays on homepage and scrolls to writing exploration area)
    if (e.target.closest('#exploreHeroBtn')) {
      e.preventDefault();
      if (document.getElementById('homeView')?.classList.contains('active')) {
        scrollToSection('writingAreasIntro');
      } else {
        navigateTo('explore');
      }
      return;
    }

    // 4d-2. Homepage Category Jump Shortcuts
    const sectionLink = e.target.closest('[data-scroll-section]');
    if (sectionLink) {
      e.preventDefault();
      const targetId = sectionLink.dataset.scrollSection;
      if (targetId) {
        if (document.getElementById('homeView')?.classList.contains('active')) {
          scrollToSection(targetId);
        } else {
          switchView('homeView');
          await loadHomeFeed();
          setTimeout(() => scrollToSection(targetId), 60);
        }
      }
      return;
    }

    // 4d-3. Open Dedicated Writers Directory
    if (e.target.closest('[data-action="open-writers-directory"]')) {
      e.preventDefault();
      navigateTo('writers');
      return;
    }

    // 4e. Brand Logo Link
    if (e.target.closest('#brandLink')) {
      e.preventDefault();
      navigateTo('home');
      return;
    }

    // 5. Mobile Menu Toggle
    const mobileMenuBtn = e.target.closest('#mobileMenuBtn');
    if (mobileMenuBtn) {
      const navLinks = document.getElementById('navLinks');
      if (navLinks) {
        const isOpen = navLinks.classList.toggle('open');
        mobileMenuBtn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
      }
      return;
    }

    // Close open mobile menu when clicking outside the header
    if (!e.target.closest('.site-header')) {
      const navLinks = document.getElementById('navLinks');
      if (navLinks && navLinks.classList.contains('open')) {
        navLinks.classList.remove('open');
        document.getElementById('mobileMenuBtn')?.setAttribute('aria-expanded', 'false');
      }
    }

    // 6. Any Hash Link Click (Close Mobile Menu & Navigate via Router)
    const hashLink = e.target.closest('a[href^="#"]');
    if (hashLink) {
      const href = hashLink.getAttribute('href');
      // Ignore bare '#' placeholder links (such as authSwitchLink which has its own handler)
      if (href && href.startsWith('#') && href.length > 1) {
        e.preventDefault();
        const navLinks = document.getElementById('navLinks');
        if (navLinks) navLinks.classList.remove('open');
        document.getElementById('mobileMenuBtn')?.setAttribute('aria-expanded', 'false');
        navigateTo(href.slice(1));
        return;
      }
    }
  });
}

function scrollToSection(sectionId) {
  const el = document.getElementById(sectionId);
  if (!el) return;
  const headerEl = document.querySelector('.site-header');
  const headerHeight = headerEl ? headerEl.offsetHeight : 72;
  const rect = el.getBoundingClientRect();
  if (typeof window.scrollTo === 'function' && typeof window.scrollY === 'number') {
    const targetTop = Math.max(0, window.scrollY + rect.top - headerHeight - 16);
    window.scrollTo({ top: targetTop, behavior: 'smooth' });
  } else if (typeof el.scrollIntoView === 'function') {
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

// Open Story Reader (For Unfinished Tales & Endings)
async function openStoryReader(id) {
  navigateTo(`story/${id}`);
}

// Writer Profile Navigation
async function openWriterProfile(username) {
  navigateTo(`writer/${encodeURIComponent(username)}`);
}

// Write Modal (Open with preselected writing type)
export function openWriteModal(preselectedType = 'short_story') {
  openWritingStudio({ mode: 'create', type: preselectedType });
}

// Expose openWriteModal and openWritingStudio globally for inline onclicks
window.openWriteModal = openWriteModal;
window.openWritingStudio = openWritingStudio;

function setupModals() {
  // Close buttons on all modals
  document.querySelectorAll('.modal-close-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const parentBackdrop = btn.closest('.modal-backdrop');
      if (parentBackdrop) {
        parentBackdrop.classList.remove('open');
      } else {
        document.querySelectorAll('.modal-backdrop').forEach(m => m.classList.remove('open'));
      }
    });
  });

  // Click on backdrop to close (disabled for posting/writing modal so accidental taps never lose progress)
  document.querySelectorAll('.modal-backdrop').forEach(backdrop => {
    backdrop.addEventListener('click', (e) => {
      if (backdrop.id === 'writeModal' || backdrop.dataset.noBackdropClose === 'true') {
        return;
      }
      if (e.target === backdrop) {
        backdrop.classList.remove('open');
      }
    });
  });

  // Escape key closes non-protected open modals (never auto-closes #writeModal)
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      document.querySelectorAll('.modal-backdrop.open').forEach(m => {
        if (m.id === 'writeModal' || m.dataset.noBackdropClose === 'true') {
          return;
        }
        m.classList.remove('open');
      });
    }
  });
}

window.addEventListener('auth:change', () => {
  const readingView = document.getElementById('readingView');
  if (
    readingView?.classList.contains('active')
    && activeCoupletFolioId
    && window.location.hash.startsWith('#couplet/')
  ) {
    openCoupletFolio(activeCoupletFolioId);
  }
});

window.addEventListener('theme:change', (e) => {
  const nextTheme = e.detail?.theme === 'dark' ? 'dark' : 'light';
  const readingView = document.getElementById('readingView');
  const viewport = document.getElementById('readerViewport');
  const toggleBtn = document.getElementById('coupletFolioThemeToggle');
  if (readingView?.classList.contains('active') && toggleBtn && viewport) {
    viewport.classList.remove('book-theme-light', 'book-theme-dark');
    viewport.classList.add(`book-theme-${nextTheme}`);
    document.body.classList.toggle('reader-night-active', nextTheme === 'dark');
    toggleBtn.textContent = nextTheme === 'light' ? '🌙 Night Mode' : '☀️ Paper Mode';
    toggleBtn.title = nextTheme === 'light'
      ? 'Switch to Night Charcoal reading mode'
      : 'Switch to Warm Paper reading mode';
  }
});

function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
