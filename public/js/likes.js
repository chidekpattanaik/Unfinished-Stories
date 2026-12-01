import { API } from './api.js';
import { getCurrentUser, openAuthModal, showToast } from './auth.js';

let likersLoadSeq = 0;
let likersModalEventsBound = false;
let currentLikersTarget = null;

function escapeHtmlSafe(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderLikerRow(liker) {
  const username = liker?.username || 'writer';
  const initial = username.charAt(0).toUpperCase();
  const bioSnippet = liker?.bio && String(liker.bio).trim()
    ? String(liker.bio).trim()
    : 'Reader at the Hearth';
  return `
    <div class="friend-request-modal-item liker-modal-item">
      <button
        type="button"
        class="friend-request-sender-btn"
        data-action="open-liker-profile"
        data-username="${escapeHtmlSafe(username)}"
        title="Open @${escapeHtmlSafe(username)}'s profile"
      >
        <span class="friend-request-sender-avatar">${escapeHtmlSafe(initial)}</span>
        <span class="friend-request-sender-meta">
          <span class="friend-request-sender-name">@${escapeHtmlSafe(username)}</span>
          <span class="friend-request-sender-bio">${escapeHtmlSafe(bioSnippet)}</span>
        </span>
      </button>
    </div>
  `;
}

function bindLikersModalEvents() {
  if (likersModalEventsBound) return;
  const modal = document.getElementById('likersModal');
  const body = document.getElementById('likersModalBody');
  const closeHeaderBtn = document.getElementById('closeLikersModalBtn');
  const closeFooterBtn = document.getElementById('closeLikersFooterBtn');
  if (!modal || !body) return;

  likersModalEventsBound = true;
  const closeModal = () => modal.classList.remove('open');
  closeHeaderBtn?.addEventListener('click', closeModal);
  closeFooterBtn?.addEventListener('click', closeModal);

  body.addEventListener('click', (e) => {
    const profileBtn = e.target.closest('[data-action="open-liker-profile"]');
    if (profileBtn) {
      const username = profileBtn.dataset.username;
      closeModal();
      if (username) {
        window.location.hash = `#writer/${encodeURIComponent(username)}`;
      }
      return;
    }

    if (e.target.closest('#retryLikersModalBtn') && currentLikersTarget) {
      openLikersModal(currentLikersTarget.contentType, currentLikersTarget.contentId);
      return;
    }

    const loadMoreBtn = e.target.closest('#loadMoreLikersBtn');
    if (loadMoreBtn && currentLikersTarget) {
      const nextOffset = Number(loadMoreBtn.dataset.nextOffset) || 0;
      loadMoreLikers(currentLikersTarget.contentType, currentLikersTarget.contentId, nextOffset, loadMoreBtn);
    }
  });
}

async function loadMoreLikers(contentType, contentId, offset, btnEl) {
  const seq = likersLoadSeq;
  if (btnEl) {
    btnEl.disabled = true;
    btnEl.textContent = 'Loading…';
  }
  try {
    const data = await API.getLikers(contentType, contentId, { limit: 50, offset });
    if (seq !== likersLoadSeq) return;
    const listEl = document.getElementById('likersModalList');
    if (listEl && Array.isArray(data?.likers)) {
      listEl.insertAdjacentHTML('beforeend', data.likers.map(renderLikerRow).join(''));
    }
    if (btnEl) {
      if (data?.has_more) {
        btnEl.disabled = false;
        btnEl.textContent = 'Load more';
        btnEl.dataset.nextOffset = String(offset + data.likers.length);
      } else {
        btnEl.remove();
      }
    }
  } catch {
    if (btnEl) {
      btnEl.disabled = false;
      btnEl.textContent = 'Load more';
    }
    showToast('Could not load more likes.', 'error');
  }
}

/**
 * Open the Likers modal for any supported content item ('writing' | 'story' | 'ending').
 */
export async function openLikersModal(contentType, contentId) {
  const modal = document.getElementById('likersModal');
  const body = document.getElementById('likersModalBody');
  const titleEl = document.getElementById('likersModalTitle');
  if (!modal || !body || !contentType || !contentId) return;

  bindLikersModalEvents();
  const seq = ++likersLoadSeq;
  currentLikersTarget = { contentType, contentId };

  if (titleEl) titleEl.textContent = 'Liked by';
  body.innerHTML = `
    <div class="friend-requests-empty">
      <span class="friend-requests-empty-icon">♥</span>
      <h4>Gathering appreciations…</h4>
      <p>Checking readers who liked this piece.</p>
    </div>
  `;
  modal.classList.add('open');

  try {
    const data = await API.getLikers(contentType, contentId, { limit: 50, offset: 0 });
    if (seq !== likersLoadSeq) return;

    const likers = Array.isArray(data?.likers) ? data.likers : [];
    const total = Number(data?.total) || likers.length;
    if (titleEl) {
      titleEl.textContent = total > 0 ? `Liked by (${total})` : 'Liked by';
    }

    if (likers.length === 0) {
      body.innerHTML = `
        <div class="friend-requests-empty">
          <span class="friend-requests-empty-icon">🤍</span>
          <h4>No likes yet.</h4>
          <p>Be the first reader to leave an appreciation on this piece.</p>
        </div>
      `;
      return;
    }

    body.innerHTML = `
      <div class="friend-requests-modal-list likers-modal-list" id="likersModalList">
        ${likers.map(renderLikerRow).join('')}
      </div>
      ${data?.has_more ? `
        <div style="text-align: center; margin-top: 0.75rem;">
          <button type="button" class="btn btn-outline btn-sm" id="loadMoreLikersBtn" data-next-offset="${likers.length}">
            Load more
          </button>
        </div>
      ` : ''}
    `;
  } catch {
    if (seq !== likersLoadSeq) return;
    body.innerHTML = `
      <div class="friend-requests-empty">
        <span class="friend-requests-empty-icon">🕯️</span>
        <h4>Could not load likes</h4>
        <p>Please try again in a moment.</p>
        <button type="button" class="btn btn-secondary btn-sm" id="retryLikersModalBtn">↻ Try Again</button>
      </div>
    `;
  }
}

/**
 * Bind click & keyboard activation on the `.like-count` element inside a like button
 * so clicking the count opens the Likers modal without toggling the like itself.
 */
export function bindLikersTrigger(likeBtn) {
  if (!likeBtn) return;
  const countEl = likeBtn.querySelector('[data-action="view-likers"]');
  if (!countEl || countEl.dataset.likersBound === '1') return;

  countEl.dataset.likersBound = '1';
  const trigger = (e) => {
    e.preventDefault();
    e.stopPropagation();
    const contentType = countEl.dataset.contentType || likeBtn.dataset.contentType;
    const contentId = countEl.dataset.id || likeBtn.dataset.id;
    openLikersModal(contentType, contentId);
  };

  countEl.addEventListener('click', trigger);
  countEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      trigger(e);
    }
  });
}

/**
 * Shared like/unlike toggle handler for all literary content types:
 * 'writing' (prose, poetry, couplet), 'story' (unfinished story), 'ending' (continuation).
 * Uses optimistic UI update, per-button in-flight lock, heartPop animation, and server sync.
 */
export async function handleLikeToggle(btn, { onSuccess = null } = {}) {
  if (!btn || btn.dataset.inFlight === '1') return;

  const contentType = btn.dataset.contentType;
  const contentId = btn.dataset.id;
  if (!contentType || !contentId) return;

  const currentUser = getCurrentUser();
  if (!currentUser) {
    showToast('Please sign in to like this piece.', 'info');
    openAuthModal('login');
    return;
  }

  const wasLiked = btn.dataset.liked === '1';
  btn.dataset.inFlight = '1';

  const heartEl = btn.querySelector('.like-heart');
  const countEl = btn.querySelector('.like-count');
  const prevCount = parseInt(countEl?.textContent || '0', 10);

  const applyVisualState = (liked, count) => {
    if (heartEl) heartEl.textContent = liked ? '♥' : '♡';
    if (countEl) countEl.textContent = count;
    btn.classList.toggle('liked', Boolean(liked));
    btn.dataset.liked = liked ? '1' : '0';
    btn.title = liked ? 'Unlike this piece' : 'Like this piece';
    btn.setAttribute('aria-pressed', liked ? 'true' : 'false');
  };

  // Optimistic update
  applyVisualState(!wasLiked, wasLiked ? Math.max(0, prevCount - 1) : prevCount + 1);

  if (!wasLiked) {
    btn.classList.add('heart-pop');
    setTimeout(() => btn.classList.remove('heart-pop'), 400);
  }

  try {
    const result = wasLiked
      ? await API.unlikeContent(contentType, contentId)
      : await API.likeContent(contentType, contentId);

    if (result && result.success) {
      applyVisualState(Boolean(result.liked_by_me), Number(result.likes_count) || 0);
      if (typeof onSuccess === 'function') {
        onSuccess(result);
      }
    } else {
      applyVisualState(wasLiked, prevCount);
      showToast(result?.message || 'Could not update like. Please try again.', 'error');
    }
  } catch {
    applyVisualState(wasLiked, prevCount);
    showToast('Could not update like. Please try again.', 'error');
  } finally {
    btn.dataset.inFlight = '0';
  }
}
