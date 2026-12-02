/**
 * Auth State Manager & Modal Handlers
 */
import { API } from './api.js';

let currentUser = null;
let authConfig = { googleEnabled: false, googleClientId: null };
let gsiScriptPromise = null;
let gsiInitializedClientId = null;
let syncRenderSeq = 0;
let pendingGoogleLink = null;
let pendingFriendRequests = [];
let likeNotifications = [];
let unreadLikeNotificationsCount = 0;
let friendRequestsLoading = false;
let friendRequestsError = false;
let friendRequestsSyncBound = false;
let friendRequestsModalEventsBound = false;
let refreshFriendRequestsPromise = null;

function isDarkThemeActive() {
  return document.documentElement?.getAttribute('data-theme') === 'dark';
}

function loadGoogleIdentityScript() {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.resolve(false);
  }
  if (window.google?.accounts?.id) {
    return Promise.resolve(true);
  }
  if (gsiScriptPromise) return gsiScriptPromise;

  gsiScriptPromise = new Promise((resolve) => {
    const existing = document.querySelector('script[src="https://accounts.google.com/gsi/client"]');
    if (existing) {
      existing.addEventListener('load', () => resolve(Boolean(window.google?.accounts?.id)), { once: true });
      existing.addEventListener('error', () => resolve(false), { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = () => resolve(Boolean(window.google?.accounts?.id));
    script.onerror = () => resolve(false);
    document.head.appendChild(script);
  });

  return gsiScriptPromise;
}

function completeAuthenticatedSession(res, successMessage) {
  if (!res || !res.success || !res.token || !res.user) return false;
  localStorage.setItem('token', res.token);
  currentUser = res.user;
  pendingGoogleLink = null;
  renderAuthNavbar();
  closeAuthModal();
  showToast(successMessage || res.message || `Welcome to the Hearth, ${currentUser.username}!`, 'success');
  window.dispatchEvent(new CustomEvent('auth:change', { detail: { user: currentUser } }));
  return true;
}

async function handleGoogleCredentialResponse(response) {
  const errorBox = document.getElementById('authError');
  const fallbackBtn = document.getElementById('googleAuthFallbackBtn');
  if (!response?.credential) {
    if (errorBox) {
      errorBox.textContent = 'Google sign-in was cancelled or returned no credential.';
      errorBox.style.display = 'block';
    }
    return;
  }

  if (errorBox) errorBox.style.display = 'none';
  if (fallbackBtn) fallbackBtn.disabled = true;

  try {
    const res = await API.googleAuth(response.credential);
    if (res.success && res.token) {
      completeAuthenticatedSession(res, res.isNewUser
        ? `Welcome to the Hearth, ${res.user.username}!`
        : `Welcome back, ${res.user.username}!`);
      return;
    }

    if (res.requiresLinking && res.linkToken) {
      pendingGoogleLink = { linkToken: res.linkToken, email: res.email || '' };
      setAuthModalMode('link');
      return;
    }

    if (errorBox) {
      errorBox.textContent = res.message || 'Google authentication failed.';
      errorBox.style.display = 'block';
    }
  } catch {
    if (errorBox) {
      errorBox.textContent = 'Network or server error during Google sign-in.';
      errorBox.style.display = 'block';
    }
  } finally {
    if (fallbackBtn) fallbackBtn.disabled = false;
  }
}

let themeChangeListenerBound = false;

async function syncGoogleAuthButton(mode = 'login') {
  const renderSeq = ++syncRenderSeq;
  const host = document.getElementById('googleGsiButtonHost');
  const fallbackBtn = document.getElementById('googleAuthFallbackBtn');
  const labelEl = document.getElementById('googleAuthBtnLabel');

  if (labelEl) {
    labelEl.textContent = mode === 'register' ? 'Sign up with Google' : 'Continue with Google';
  }

  if (!authConfig.googleEnabled || !authConfig.googleClientId) {
    if (host) {
      host.style.display = 'none';
      host.innerHTML = '';
    }
    if (fallbackBtn) fallbackBtn.style.display = 'inline-flex';
    return;
  }

  const loaded = await loadGoogleIdentityScript();
  if (renderSeq !== syncRenderSeq) return;
  if (!loaded || !window.google?.accounts?.id || !host) {
    if (host) host.style.display = 'none';
    if (fallbackBtn) fallbackBtn.style.display = 'inline-flex';
    return;
  }

  try {
    if (gsiInitializedClientId !== authConfig.googleClientId) {
      window.google.accounts.id.initialize({
        client_id: authConfig.googleClientId,
        callback: handleGoogleCredentialResponse,
        cancel_on_tap_outside: true
      });
      gsiInitializedClientId = authConfig.googleClientId;
    }

    host.style.display = 'flex';
    const measuredWidth = host.clientWidth || host.parentElement?.clientWidth || 360;
    const buttonWidth = Math.min(400, Math.max(220, Math.floor(measuredWidth)));

    host.innerHTML = '';
    window.google.accounts.id.renderButton(host, {
      type: 'standard',
      theme: isDarkThemeActive() ? 'filled_black' : 'outline',
      size: 'large',
      text: mode === 'register' ? 'signup_with' : 'continue_with',
      shape: 'pill',
      width: buttonWidth
    });
    if (fallbackBtn) fallbackBtn.style.display = 'none';
  } catch {
    if (host) {
      host.style.display = 'none';
      host.innerHTML = '';
    }
    if (fallbackBtn) fallbackBtn.style.display = 'inline-flex';
  }
}

export async function initAuth() {
  const [me, config] = await Promise.all([
    API.getMe(),
    API.getAuthConfig()
  ]);
  currentUser = me;
  authConfig = config || { googleEnabled: false, googleClientId: null };
  renderAuthNavbar();

  if (!friendRequestsSyncBound) {
    friendRequestsSyncBound = true;
    window.addEventListener('auth:change', (e) => {
      if (e?.detail?.user) {
        refreshPendingFriendRequests();
      } else {
        pendingFriendRequests = [];
        friendRequestsError = false;
        updateFriendRequestBadge();
        document.getElementById('friendRequestsModal')?.classList.remove('open');
      }
    });
    window.addEventListener('friends:change', () => {
      refreshPendingFriendRequests();
    });
  }

  if (currentUser) {
    refreshPendingFriendRequests();
  }

  if (!themeChangeListenerBound) {
    themeChangeListenerBound = true;
    window.addEventListener('theme:change', () => {
      const modal = document.getElementById('authModal');
      if (!modal || modal.dataset.mode === 'link') return;
      syncGoogleAuthButton(modal.dataset.mode === 'register' ? 'register' : 'login');
    });
  }

  // Setup event listeners for auth modal forms
  const authModal = document.getElementById('authModal');
  const authForm = document.getElementById('authForm');
  const authLinkForm = document.getElementById('authLinkForm');
  const authSwitchLink = document.getElementById('authSwitchLink');
  const fallbackGoogleBtn = document.getElementById('googleAuthFallbackBtn');
  const cancelLinkBtn = document.getElementById('authLinkCancelBtn');

  if (authSwitchLink) {
    authSwitchLink.addEventListener('click', (e) => {
      e.preventDefault();
      const mode = authModal.dataset.mode === 'login' ? 'register' : 'login';
      setAuthModalMode(mode);
    });
  }

  cancelLinkBtn?.addEventListener('click', () => {
    pendingGoogleLink = null;
    setAuthModalMode('login');
  });

  fallbackGoogleBtn?.addEventListener('click', () => {
    const errorBox = document.getElementById('authError');
    if (authConfig.googleEnabled && window.google?.accounts?.id) {
      if (errorBox) errorBox.style.display = 'none';
      window.google.accounts.id.prompt();
      return;
    }
    if (errorBox) {
      errorBox.textContent = authConfig.googleEnabled
        ? 'Google Sign-In script is still loading or blocked by your browser.'
        : 'Google Sign-In is not configured on this server yet. Use email/username and password, or set GOOGLE_CLIENT_ID.';
      errorBox.style.display = 'block';
    }
  });

  if (authLinkForm) {
    authLinkForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const errorBox = document.getElementById('authError');
      const pwInput = document.getElementById('authLinkPassword');
      const submitBtn = document.getElementById('authLinkSubmitBtn');
      if (errorBox) errorBox.style.display = 'none';

      if (!pendingGoogleLink?.linkToken) {
        setAuthModalMode('login');
        return;
      }

      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Linking Account…';
      }

      try {
        const res = await API.linkGoogleAccount(pendingGoogleLink.linkToken, pwInput?.value || '');
        if (res.success && res.token) {
          if (pwInput) pwInput.value = '';
          completeAuthenticatedSession(res, 'Google Sign-In linked to your account! ✦');
        } else if (errorBox) {
          errorBox.textContent = res.message || 'Could not link Google account.';
          errorBox.style.display = 'block';
        }
      } catch {
        if (errorBox) {
          errorBox.textContent = 'Network or server error while linking account.';
          errorBox.style.display = 'block';
        }
      } finally {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = 'Verify Password & Link Google';
        }
      }
    });
  }

  if (authForm) {
    authForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const mode = authModal.dataset.mode;
      const usernameInput = document.getElementById('authUsername');
      const emailInput = document.getElementById('authEmail');
      const passwordInput = document.getElementById('authPassword');
      const errorBox = document.getElementById('authError');

      errorBox.style.display = 'none';

      try {
        let res;
        if (mode === 'login') {
          res = await API.login(usernameInput.value.trim(), passwordInput.value);
        } else {
          res = await API.register(usernameInput.value.trim(), emailInput.value.trim(), passwordInput.value);
        }

        if (res.success && res.token) {
          localStorage.setItem('token', res.token);
          currentUser = res.user;
          renderAuthNavbar();
          closeAuthModal();
          showToast(`Welcome to the Hearth, ${currentUser.username}!`, 'success');
          window.dispatchEvent(new CustomEvent('auth:change', { detail: { user: currentUser } }));
        } else {
          errorBox.textContent = res.message || 'Authentication failed.';
          errorBox.style.display = 'block';
        }
      } catch (err) {
        errorBox.textContent = 'Network or server error.';
        errorBox.style.display = 'block';
      }
    });
  }
}

export function getCurrentUser() {
  return currentUser;
}

export function updateCurrentUserSession(user, newToken = null) {
  if (newToken) {
    localStorage.setItem('token', newToken);
  }
  currentUser = user || null;
  renderAuthNavbar();
}

export function clearAuthenticatedSession(message = null, toastType = 'success') {
  localStorage.removeItem('token');
  currentUser = null;
  pendingGoogleLink = null;
  renderAuthNavbar();
  if (message) {
    showToast(message, toastType);
  }
  window.dispatchEvent(new CustomEvent('auth:change', { detail: { user: null } }));
}

export function openAuthModal(mode = 'login') {
  const modal = document.getElementById('authModal');
  if (!modal) return;
  pendingGoogleLink = null;
  setAuthModalMode(mode);
  modal.classList.add('open');
}

export function closeAuthModal() {
  const modal = document.getElementById('authModal');
  if (modal) modal.classList.remove('open');
}

function setAuthModalMode(mode) {
  const modal = document.getElementById('authModal');
  const modalTitle = document.getElementById('authModalTitle');
  const authForm = document.getElementById('authForm');
  const authLinkForm = document.getElementById('authLinkForm');
  const authLinkNotice = document.getElementById('authLinkNotice');
  const googleSection = document.getElementById('googleAuthSection');
  const emailGroup = document.getElementById('authEmailGroup');
  const emailInput = document.getElementById('authEmail');
  const submitBtn = document.getElementById('authSubmitBtn');
  const switchPrompt = document.getElementById('authSwitchPrompt');
  const switchLink = document.getElementById('authSwitchLink');
  const switchContainer = document.getElementById('authSwitchContainer');
  const errorBox = document.getElementById('authError');

  modal.dataset.mode = mode;
  errorBox.style.display = 'none';

  if (mode === 'link') {
    modalTitle.textContent = 'Link Your Google Account';
    if (authForm) authForm.style.display = 'none';
    if (googleSection) googleSection.style.display = 'none';
    if (switchContainer) switchContainer.style.display = 'none';
    if (authLinkForm) authLinkForm.style.display = 'block';
    if (authLinkNotice) {
      const emailDisplay = pendingGoogleLink?.email ? ` (${pendingGoogleLink.email})` : '';
      authLinkNotice.textContent = `An existing account already uses this email${emailDisplay}. Confirm your existing password once to link Google Sign-In without altering your works or username.`;
    }
    return;
  }

  if (authForm) authForm.style.display = 'block';
  if (googleSection) googleSection.style.display = 'block';
  if (switchContainer) switchContainer.style.display = 'block';
  if (authLinkForm) authLinkForm.style.display = 'none';

  if (mode === 'register') {
    modalTitle.textContent = 'Join the Library Circle';
    emailGroup.style.display = 'block';
    if (emailInput) emailInput.required = true;
    submitBtn.textContent = 'Create Writer Account';
    switchPrompt.textContent = 'Already have an account?';
    switchLink.textContent = 'Sign In';
  } else {
    modalTitle.textContent = 'Welcome to the Writing Corner';
    emailGroup.style.display = 'none';
    if (emailInput) {
      emailInput.required = false;
      emailInput.value = '';
    }
    submitBtn.textContent = 'Sign In';
    switchPrompt.textContent = 'New to the community?';
    switchLink.textContent = 'Join as a Writer';
  }

  syncGoogleAuthButton(mode);
}

function getLikeNotificationHash(notif) {
  if (!notif) return '#home';
  if (notif.content_subtype === 'couplet') {
    return `#couplet/${encodeURIComponent(notif.content_id)}`;
  }
  if (notif.content_subtype === 'unfinished_story') {
    return `#story/${encodeURIComponent(notif.content_id)}`;
  }
  if (notif.content_subtype === 'continuation') {
    const storyId = notif.parent_story_id || notif.content_id;
    return `#story/${encodeURIComponent(storyId)}/continuation/${encodeURIComponent(notif.content_id)}`;
  }
  return `#reading/${encodeURIComponent(notif.content_id)}`;
}

function updateFriendRequestBadge() {
  const badge = document.getElementById('friendRequestsBadge');
  const btn = document.getElementById('friendRequestsNavBtn');
  const count = pendingFriendRequests.length + unreadLikeNotificationsCount;

  if (badge) {
    badge.textContent = count > 99 ? '99+' : String(count);
    badge.style.display = count > 0 ? 'inline-flex' : 'none';
  }
  if (btn) {
    btn.classList.toggle('has-pending', count > 0);
    btn.setAttribute(
      'aria-label',
      count > 0
        ? `Notifications (${count})`
        : 'Notifications'
    );
    btn.setAttribute(
      'title',
      count > 0
        ? `${count} unread ${count === 1 ? 'notification' : 'notifications'}`
        : 'Notifications'
    );
  }
}

function renderFriendRequestsModalBody() {
  const body = document.getElementById('friendRequestsModalBody');
  if (!body) return;

  if (friendRequestsLoading && pendingFriendRequests.length === 0 && likeNotifications.length === 0) {
    body.innerHTML = `
      <div class="friend-requests-empty">
        <span class="friend-requests-empty-icon">🕊️</span>
        <h4>Checking your circle…</h4>
        <p>Gathering incoming invitations and likes.</p>
      </div>
    `;
    return;
  }

  if (friendRequestsError && pendingFriendRequests.length === 0 && likeNotifications.length === 0) {
    body.innerHTML = `
      <div class="friend-requests-empty">
        <span class="friend-requests-empty-icon">🕯️</span>
        <h4>Could not load notifications</h4>
        <p>Your notifications are temporarily unreachable.</p>
        <button type="button" class="btn btn-secondary btn-sm" id="retryFriendRequestsModalBtn">↻ Try Again</button>
      </div>
    `;
    return;
  }

  if (pendingFriendRequests.length === 0 && likeNotifications.length === 0) {
    body.innerHTML = `
      <div class="friend-requests-empty">
        <span class="friend-requests-empty-icon">📬</span>
        <h4>No pending friend requests or notifications</h4>
        <p>You are all caught up. Companion invitations and likes on your writing will appear here.</p>
        <button type="button" class="btn btn-outline btn-sm" id="discoverWritersFromRequestsBtn">Explore Writers</button>
      </div>
    `;
    return;
  }

  const requestsHtml = pendingFriendRequests.length > 0 ? `
    <div class="notifications-section-heading">Friend Requests (${pendingFriendRequests.length})</div>
    <div class="friend-requests-modal-list">
      ${pendingFriendRequests.map((req) => {
        const username = req.requester_username || 'writer';
        const initial = username.charAt(0).toUpperCase();
        const bioSnippet = req.requester_bio && req.requester_bio.trim()
          ? req.requester_bio.trim()
          : 'Companion of the Quill';
        return `
          <div class="friend-request-modal-item" data-request-id="${req.request_id}">
            <button
              type="button"
              class="friend-request-sender-btn"
              data-action="nav-open-requester"
              data-username="${escapeHtml(username)}"
              title="Open @${escapeHtml(username)}'s profile"
            >
              <span class="friend-request-sender-avatar">${escapeHtml(initial)}</span>
              <span class="friend-request-sender-meta">
                <span class="friend-request-sender-name">@${escapeHtml(username)}</span>
                <span class="friend-request-sender-bio">${escapeHtml(bioSnippet)}</span>
              </span>
            </button>
            <div class="friend-request-modal-actions">
              <button type="button" class="btn btn-primary btn-sm" data-action="nav-accept-request" data-id="${req.request_id}">
                ✓ Accept
              </button>
              <button type="button" class="btn btn-outline btn-sm" data-action="nav-reject-request" data-id="${req.request_id}">
                ✕ Decline
              </button>
            </div>
          </div>
        `;
      }).join('')}
    </div>
  ` : '';

  const likesHtml = likeNotifications.length > 0 ? `
    <div class="notifications-section-heading">Writing Activity</div>
    <div class="friend-requests-modal-list">
      ${likeNotifications.map((notif) => {
        const targetHash = getLikeNotificationHash(notif);
        const unreadClass = notif.is_read ? '' : ' unread';
        const isContinuationEvent = notif.type === 'continuation';
        const iconGlyph = isContinuationEvent ? '✍️' : '♥';
        const titleSnippet = !isContinuationEvent && notif.content_title && notif.content_title.trim()
          ? notif.content_title.trim()
          : '';
        return `
          <button
            type="button"
            class="notification-like-item${unreadClass}"
            data-action="open-like-notification"
            data-id="${notif.id}"
            data-hash="${escapeHtml(targetHash)}"
          >
            <span class="notification-like-main">
              <span class="notification-like-icon${isContinuationEvent ? ' is-continuation' : ''}" aria-hidden="true">${iconGlyph}</span>
              <span class="notification-like-text">
                <span class="notification-like-message">${escapeHtml(notif.message)}</span>
                ${titleSnippet ? `<span class="notification-like-title">“${escapeHtml(titleSnippet)}”</span>` : ''}
              </span>
            </span>
            ${notif.is_read ? '' : '<span class="notification-unread-dot" aria-label="Unread"></span>'}
          </button>
        `;
      }).join('')}
    </div>
  ` : '';

  body.innerHTML = `${requestsHtml}${likesHtml}`;
}

function bindFriendRequestsModalEvents() {
  if (friendRequestsModalEventsBound) return;
  const modal = document.getElementById('friendRequestsModal');
  const body = document.getElementById('friendRequestsModalBody');
  const viewCompanionsBtn = document.getElementById('viewCompanionsProfileBtn');
  const closeFooterBtn = document.getElementById('closeFriendRequestsFooterBtn');
  const closeHeaderBtn = document.getElementById('closeFriendRequestsModalBtn');
  if (!modal || !body) return;

  friendRequestsModalEventsBound = true;

  const closeModal = () => modal.classList.remove('open');
  closeHeaderBtn?.addEventListener('click', closeModal);
  closeFooterBtn?.addEventListener('click', closeModal);

  viewCompanionsBtn?.addEventListener('click', () => {
    closeModal();
    if (!currentUser) {
      openAuthModal('login');
      return;
    }
    window.dispatchEvent(new CustomEvent('profile:open-friends'));
    window.location.hash = `#writer/${encodeURIComponent(currentUser.username)}`;
  });

  body.addEventListener('click', async (e) => {
    if (e.target.closest('#retryFriendRequestsModalBtn')) {
      await refreshPendingFriendRequests({ renderModalIfOpen: true });
      return;
    }

    if (e.target.closest('#discoverWritersFromRequestsBtn')) {
      closeModal();
      window.location.hash = '#discover';
      return;
    }

    const senderBtn = e.target.closest('[data-action="nav-open-requester"]');
    if (senderBtn) {
      const targetUsername = senderBtn.dataset.username;
      closeModal();
      if (targetUsername) {
        window.location.hash = `#writer/${encodeURIComponent(targetUsername)}`;
      }
      return;
    }

    const likeNotifBtn = e.target.closest('[data-action="open-like-notification"]');
    if (likeNotifBtn) {
      const notifId = likeNotifBtn.dataset.id;
      const targetHash = likeNotifBtn.dataset.hash;
      const targetItem = likeNotifications.find((n) => String(n.id) === String(notifId));
      if (targetItem && !targetItem.is_read) {
        targetItem.is_read = true;
        unreadLikeNotificationsCount = Math.max(0, unreadLikeNotificationsCount - 1);
        updateFriendRequestBadge();
        API.markNotificationRead(notifId).catch(() => {});
      }
      closeModal();
      if (targetHash) {
        if (window.location.hash === targetHash) {
          window.dispatchEvent(new HashChangeEvent('hashchange'));
        } else {
          window.location.hash = targetHash;
        }
      }
      return;
    }

    const actionBtn = e.target.closest('[data-action="nav-accept-request"], [data-action="nav-reject-request"]');
    if (!actionBtn) return;

    const requestId = actionBtn.dataset.id;
    const isAccept = actionBtn.dataset.action === 'nav-accept-request';
    const row = actionBtn.closest('.friend-request-modal-item');
    const rowButtons = row ? Array.from(row.querySelectorAll('button[data-id]')) : [actionBtn];

    if (actionBtn.disabled) return;
    rowButtons.forEach((btn) => { btn.disabled = true; });
    actionBtn.textContent = isAccept ? 'Accepting…' : 'Declining…';

    try {
      const res = isAccept
        ? await API.acceptFriendRequest(requestId)
        : await API.rejectFriendRequest(requestId);

      if (res && res.success) {
        pendingFriendRequests = pendingFriendRequests.filter(
          (item) => String(item.request_id) !== String(requestId)
        );
        updateFriendRequestBadge();
        renderFriendRequestsModalBody();
        showToast(
          isAccept ? 'Companion welcomed to your circle! ✦' : 'Friend request declined.',
          isAccept ? 'success' : 'info'
        );
        window.dispatchEvent(new CustomEvent('friends:change', {
          detail: { action: isAccept ? 'accepted' : 'rejected', requestId, source: 'navbar' }
        }));
      } else {
        showToast(res?.message || 'Could not process friend request.', 'error');
        rowButtons.forEach((btn) => { btn.disabled = false; });
        renderFriendRequestsModalBody();
      }
    } catch {
      showToast('Error communicating with server.', 'error');
      rowButtons.forEach((btn) => { btn.disabled = false; });
      renderFriendRequestsModalBody();
    }
  });
}

export async function refreshPendingFriendRequests({ renderModalIfOpen = true } = {}) {
  const token = localStorage.getItem('token');
  if (!currentUser || !token) {
    pendingFriendRequests = [];
    likeNotifications = [];
    unreadLikeNotificationsCount = 0;
    friendRequestsLoading = false;
    friendRequestsError = false;
    updateFriendRequestBadge();
    return [];
  }

  if (refreshFriendRequestsPromise) {
    return refreshFriendRequestsPromise;
  }

  friendRequestsLoading = true;
  friendRequestsError = false;
  const modal = document.getElementById('friendRequestsModal');
  if (renderModalIfOpen && modal?.classList.contains('open')) {
    renderFriendRequestsModalBody();
  }

  refreshFriendRequestsPromise = (async () => {
    try {
      const [friendData, notifData] = await Promise.all([
        API.getFriendRequests(),
        API.getNotifications().catch(() => ({ notifications: [], unread_count: 0 }))
      ]);
      pendingFriendRequests = Array.isArray(friendData?.received) ? friendData.received : [];
      likeNotifications = Array.isArray(notifData?.notifications) ? notifData.notifications : [];
      unreadLikeNotificationsCount = Number(notifData?.unread_count) || 0;
      friendRequestsError = false;
      updateFriendRequestBadge();
      return pendingFriendRequests;
    } catch (err) {
      if (err && err.status === 401) {
        localStorage.removeItem('token');
        pendingFriendRequests = [];
        likeNotifications = [];
        unreadLikeNotificationsCount = 0;
        friendRequestsError = false;
        updateFriendRequestBadge();
      } else {
        friendRequestsError = true;
      }
      return pendingFriendRequests;
    } finally {
      friendRequestsLoading = false;
      refreshFriendRequestsPromise = null;
      if (renderModalIfOpen && modal?.classList.contains('open')) {
        renderFriendRequestsModalBody();
      }
    }
  })();

  return refreshFriendRequestsPromise;
}

export function openFriendRequestsModal() {
  if (!currentUser) {
    openAuthModal('login');
    return;
  }
  const modal = document.getElementById('friendRequestsModal');
  if (!modal) return;
  bindFriendRequestsModalEvents();
  renderFriendRequestsModalBody();
  modal.classList.add('open');
  refreshPendingFriendRequests({ renderModalIfOpen: true }).then(() => {
    if (unreadLikeNotificationsCount > 0) {
      unreadLikeNotificationsCount = 0;
      updateFriendRequestBadge();
      API.markNotificationsRead().catch(() => {});
    }
  });
}

export function renderAuthNavbar() {
  const authContainer = document.getElementById('authNavContainer');
  const mobileAuthContainer = document.getElementById('navMobileAuth');
  const closeMobileMenu = () => {
    document.getElementById('navLinks')?.classList.remove('open');
    document.getElementById('mobileMenuBtn')?.setAttribute('aria-expanded', 'false');
  };

  if (authContainer) {
    if (currentUser) {
      authContainer.innerHTML = `
        <div class="auth-nav-cluster">
          <button
            type="button"
            class="nav-requests-btn"
            id="friendRequestsNavBtn"
            aria-label="Friend requests"
            title="Friend requests"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/>
              <path d="M13.73 21a2 2 0 0 1-3.46 0"/>
            </svg>
            <span class="nav-requests-badge" id="friendRequestsBadge" style="display: none;">0</span>
          </button>
          <div class="user-menu-btn" id="userMenuBtn" title="${escapeHtml(currentUser.username)}">
            <span class="author-avatar">${currentUser.username.charAt(0).toUpperCase()}</span>
            <span>${escapeHtml(currentUser.username)}</span>
            <button class="btn btn-ghost btn-sm" id="logoutBtn" style="padding: 0.2rem 0.4rem; font-size: 0.75rem;" title="Sign Out">✕</button>
          </div>
        </div>
      `;

      updateFriendRequestBadge();

      document.getElementById('friendRequestsNavBtn')?.addEventListener('click', (e) => {
        e.stopPropagation();
        closeMobileMenu();
        openFriendRequestsModal();
      });

      document.getElementById('logoutBtn')?.addEventListener('click', (e) => {
        e.stopPropagation();
        clearAuthenticatedSession('You have signed out.', 'success');
      });

      document.getElementById('userMenuBtn')?.addEventListener('click', () => {
        window.location.hash = `#writer/${encodeURIComponent(currentUser.username)}`;
      });
    } else {
      authContainer.innerHTML = `
        <div class="auth-guest-actions">
          <button class="btn btn-ghost btn-sm" id="signInBtn">
            <span>Sign In</span>
          </button>
          <button class="btn btn-secondary btn-sm" id="registerNavBtn">
            <span>Register</span>
          </button>
        </div>
      `;

      document.getElementById('signInBtn')?.addEventListener('click', () => {
        openAuthModal('login');
      });

      document.getElementById('registerNavBtn')?.addEventListener('click', () => {
        openAuthModal('register');
      });
    }
  }

  if (mobileAuthContainer) {
    if (currentUser) {
      mobileAuthContainer.innerHTML = `
        <div class="nav-mobile-auth-inner">
          <button type="button" class="nav-mobile-profile-btn" id="mobileUserProfileBtn">
            <span class="author-avatar">${currentUser.username.charAt(0).toUpperCase()}</span>
            <span>@${escapeHtml(currentUser.username)}</span>
          </button>
          <button type="button" class="btn btn-outline btn-sm" id="mobileLogoutBtn">Sign Out</button>
        </div>
      `;

      document.getElementById('mobileUserProfileBtn')?.addEventListener('click', () => {
        closeMobileMenu();
        window.location.hash = `#writer/${encodeURIComponent(currentUser.username)}`;
      });

      document.getElementById('mobileLogoutBtn')?.addEventListener('click', () => {
        closeMobileMenu();
        clearAuthenticatedSession('You have signed out.', 'success');
      });
    } else {
      mobileAuthContainer.innerHTML = `
        <div class="nav-mobile-auth-inner">
          <button type="button" class="btn btn-outline btn-sm" id="mobileSignInBtn">Sign In</button>
          <button type="button" class="btn btn-primary btn-sm" id="mobileRegisterBtn">Register</button>
        </div>
      `;

      document.getElementById('mobileSignInBtn')?.addEventListener('click', () => {
        closeMobileMenu();
        openAuthModal('login');
      });

      document.getElementById('mobileRegisterBtn')?.addEventListener('click', () => {
        closeMobileMenu();
        openAuthModal('register');
      });
    }
  }
}

export function showToast(message, type = 'success') {
  const container = document.getElementById('toastContainer');
  if (!container) return;

  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.innerHTML = `
    <span>${type === 'success' ? '✦' : '⚠'}</span>
    <span>${escapeHtml(message)}</span>
  `;

  container.appendChild(toast);
  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateY(10px)';
    toast.style.transition = 'all 0.3s ease';
    setTimeout(() => toast.remove(), 300);
  }, 3500);
}

function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
