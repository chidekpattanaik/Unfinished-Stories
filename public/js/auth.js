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

export function renderAuthNavbar() {
  const authContainer = document.getElementById('authNavContainer');
  if (!authContainer) return;

  if (currentUser) {
    authContainer.innerHTML = `
      <div class="user-menu-btn" id="userMenuBtn" title="${currentUser.username}">
        <span class="author-avatar">${currentUser.username.charAt(0).toUpperCase()}</span>
        <span>${escapeHtml(currentUser.username)}</span>
        <button class="btn btn-ghost btn-sm" id="logoutBtn" style="padding: 0.2rem 0.4rem; font-size: 0.75rem;" title="Sign Out">✕</button>
      </div>
    `;

    document.getElementById('logoutBtn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      clearAuthenticatedSession('You have signed out.', 'success');
    });

    document.getElementById('userMenuBtn')?.addEventListener('click', () => {
      window.location.hash = `#writer/${encodeURIComponent(currentUser.username)}`;
    });
  } else {
    authContainer.innerHTML = `
      <div style="display: inline-flex; gap: 0.35rem; align-items: center;">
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
