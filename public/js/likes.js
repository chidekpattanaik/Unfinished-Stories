import { API } from './api.js';
import { getCurrentUser, openAuthModal, showToast } from './auth.js';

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
