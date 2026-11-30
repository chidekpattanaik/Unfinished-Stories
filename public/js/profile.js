/**
 * Writer's Personal Profile & Companions in Ink (Friendship) Engine
 * Displays:
 * - Username, join date, writer avatar seal
 * - Dust-jacket biography / author statement with inline editing for owner
 * - Works shelves: Short Stories, Poetry, Unfinished Tales, and Continuations Written
 * - Friendship interactions: Add Friend, Request Sent, Accept/Reject, Remove Friend
 * - Literary atelier presentation (not generic social-media)
 */

import { API } from './api.js';
import { getCurrentUser, openAuthModal, showToast, updateCurrentUserSession, clearAuthenticatedSession, refreshPendingFriendRequests } from './auth.js';
import {
  escapeHtml,
  formatDate,
  estimateReadTime,
  parseCoupletLines,
  normalizeInstagramHandle,
  renderInstagramProfileLink,
  renderErrorState
} from './components.js';
import { navigateTo } from './router.js';
import { openWritingStudio, executeManuscriptDeletion } from './editor.js';

let currentProfile = null;
let currentFriendship = null;
let activeTab = 'all';
let pendingNextProfileTab = null;
let deleteAccountModalInitialized = false;
let isDeletingAccount = false;

function openDeleteAccountModal(profile) {
  const modal = document.getElementById('deleteAccountModal');
  const confirmInput = document.getElementById('deleteAccountConfirmInput');
  const confirmBtn = document.getElementById('confirmDeleteAccountBtn');
  const cancelBtn = document.getElementById('cancelDeleteAccountBtn');
  const errorEl = document.getElementById('deleteAccountError');
  const usernameLabel = document.getElementById('deleteAccountUsernameLabel');
  if (!modal) return;

  isDeletingAccount = false;
  if (usernameLabel) {
    usernameLabel.textContent = profile?.username ? `@${profile.username}` : 'your account';
  }
  if (confirmInput) confirmInput.value = '';
  if (confirmBtn) {
    confirmBtn.disabled = true;
    confirmBtn.textContent = 'Permanently Delete Account';
  }
  if (cancelBtn) cancelBtn.disabled = false;
  if (errorEl) {
    errorEl.textContent = '';
    errorEl.style.display = 'none';
  }

  bindDeleteAccountModalEvents();
  modal.classList.add('open');
  confirmInput?.focus();
}

function closeDeleteAccountModal() {
  if (isDeletingAccount) return;
  const modal = document.getElementById('deleteAccountModal');
  modal?.classList.remove('open');
}

function bindDeleteAccountModalEvents() {
  if (deleteAccountModalInitialized) return;
  const modal = document.getElementById('deleteAccountModal');
  const form = document.getElementById('deleteAccountForm');
  const confirmInput = document.getElementById('deleteAccountConfirmInput');
  const confirmBtn = document.getElementById('confirmDeleteAccountBtn');
  const cancelBtn = document.getElementById('cancelDeleteAccountBtn');
  const closeBtn = document.getElementById('closeDeleteAccountModalBtn');
  const errorEl = document.getElementById('deleteAccountError');
  if (!modal || !form || !confirmInput || !confirmBtn) return;

  deleteAccountModalInitialized = true;

  confirmInput.addEventListener('input', () => {
    if (isDeletingAccount) return;
    confirmBtn.disabled = confirmInput.value.trim() !== 'DELETE';
    if (errorEl) {
      errorEl.style.display = 'none';
    }
  });

  cancelBtn?.addEventListener('click', closeDeleteAccountModal);
  closeBtn?.addEventListener('click', closeDeleteAccountModal);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (isDeletingAccount) return;

    const confirmation = confirmInput.value.trim();
    if (confirmation !== 'DELETE') {
      if (errorEl) {
        errorEl.textContent = 'Please type DELETE exactly to confirm permanent account deletion.';
        errorEl.style.display = 'block';
      }
      confirmInput.focus();
      return;
    }

    isDeletingAccount = true;
    confirmBtn.disabled = true;
    confirmBtn.textContent = 'Deleting Account…';
    if (cancelBtn) cancelBtn.disabled = true;
    if (closeBtn) closeBtn.disabled = true;
    if (errorEl) {
      errorEl.textContent = '';
      errorEl.style.display = 'none';
    }

    try {
      const res = await API.deleteAccount('DELETE');
      if (res && res.success) {
        isDeletingAccount = false;
        modal.classList.remove('open');
        currentProfile = null;
        currentFriendship = null;
        confirmInput.value = '';
        clearAuthenticatedSession('Your account has been permanently deleted.', 'success');
        navigateTo('home');
        return;
      }

      if (res && res.status === 401) {
        isDeletingAccount = false;
        modal.classList.remove('open');
        currentProfile = null;
        currentFriendship = null;
        clearAuthenticatedSession('Your session has expired. Please sign in again.', 'error');
        navigateTo('home');
        return;
      }

      if (errorEl) {
        errorEl.textContent = res?.message || 'Could not delete your account. Please try again.';
        errorEl.style.display = 'block';
      }
    } catch {
      if (errorEl) {
        errorEl.textContent = 'Network or server error while deleting your account. Please try again.';
        errorEl.style.display = 'block';
      }
    } finally {
      isDeletingAccount = false;
      if (cancelBtn) cancelBtn.disabled = false;
      if (closeBtn) closeBtn.disabled = false;
      confirmBtn.textContent = 'Permanently Delete Account';
      confirmBtn.disabled = confirmInput.value.trim() !== 'DELETE';
    }
  });
}

/**
 * Main entry point: Loads and renders a writer's personal study page
 */
export async function openWriterProfilePage(username) {
  const container = document.getElementById('profilePageContent');
  if (!container) return;

  container.innerHTML = `
    <div style="text-align: center; padding: 5rem 1rem;">
      <span class="empty-icon" style="font-size: 2.2rem; display: block; margin-bottom: 1rem; animation: pulse 2s infinite ease-in-out;">🪶</span>
      <p style="font-family: var(--font-serif); font-size: 1.15rem; color: var(--text-muted); font-style: italic;">
        Visiting the study of @${escapeHtml(username)}...
      </p>
    </div>
  `;

  try {
    const profile = await API.getUserProfile(username);
    if (!profile) throw new Error('Writer not found');

    currentProfile = profile;
    activeTab = pendingNextProfileTab || 'all';
    pendingNextProfileTab = null;

    const currentUser = getCurrentUser();
    let friendshipStatus = { status: 'none', is_friend: false };
    let friendsData = [];
    let requestsData = { received: [], sent: [] };

    if (currentUser) {
      if (currentUser.id === profile.id || currentUser.username === profile.username) {
        friendshipStatus = { status: 'self', is_friend: false };
        // If viewing own desk, load friends and pending requests
        try {
          friendsData = await API.getFriends();
          requestsData = await API.getFriendRequests();
        } catch (e) {
          console.warn('Could not load friends data:', e);
        }
      } else {
        friendshipStatus = await API.getFriendshipStatus(profile.id);
      }
    }

    currentFriendship = friendshipStatus;
    renderProfileView(profile, friendshipStatus, friendsData, requestsData);

  } catch (err) {
    console.error('Error opening writer profile:', err);
    if (err && (err.isServerError || !err.message?.includes('not found'))) {
      container.innerHTML = `
        <div class="error-state" style="max-width: 560px; margin: 4rem auto; text-align: center;">
          <span class="error-icon">🕯️</span>
          <h3>Could not open writer's study</h3>
          <p>The library is temporarily unreachable. Please try again.</p>
          <button type="button" class="btn btn-secondary btn-sm" id="retryProfileBtn">↻ Try Again</button>
        </div>
      `;
      document.getElementById('retryProfileBtn')?.addEventListener('click', () => openWriterProfilePage(username));
      return;
    }
    container.innerHTML = `
      <div class="empty-state" style="padding: 4rem 1rem; text-align: center;">
        <span class="empty-icon" style="font-size: 2.5rem;">🥀</span>
        <h3 style="font-family: var(--font-serif); font-size: 1.5rem; margin: 1rem 0 0.5rem;">Writer's Study Not Found</h3>
        <p style="color: var(--text-secondary); max-width: 440px; margin: 0 auto 1.5rem;">
          No writer by the name of "@${escapeHtml(username)}" has been recorded in the community register.
        </p>
        <a href="#discover" class="btn btn-primary btn-sm">Explore Other Writers</a>
      </div>
    `;
  }
}

/**
 * Renders the full writer's personal study layout
 */
function renderProfileView(profile, friendship, friends = [], requests = { received: [], sent: [] }) {
  const container = document.getElementById('profilePageContent');
  if (!container) return;

  const currentUser = getCurrentUser();
  const isSelf = currentUser && (currentUser.id === profile.id || currentUser.username === profile.username);

  const shortStories = profile.short_stories || [];
  const poems = profile.poems || [];
  const couplets = profile.couplets || [];
  const unfinishedStories = profile.unfinished_stories || [];
  const submittedEndings = profile.submitted_endings || [];
  const totalWorks = shortStories.length + poems.length + couplets.length + unfinishedStories.length + submittedEndings.length;

  const memberSince = profile.created_at ? formatDate(profile.created_at) : 'Recently';
  const initial = (profile.username || 'W').charAt(0).toUpperCase();
  const instagramLinkHtml = renderInstagramProfileLink(profile.instagram_username);

  container.innerHTML = `
    <div class="profile-page-viewport">
      
      <!-- Back Navigation Bar -->
      <div style="margin-bottom: var(--space-4);">
        <button class="btn btn-ghost btn-sm" id="profileBackBtn" style="padding-left: 0; color: var(--text-secondary);">
          ← Return to Library
        </button>
      </div>

      <!-- Atelier Header Card -->
      <section class="writer-study-header">
        
        <div class="writer-study-top">
          <!-- Monogram & Pen Name -->
          <div class="writer-identity-cluster">
            <div class="writer-avatar-seal" id="profileAvatarSeal">
              ${initial}
            </div>

            <div class="writer-names-wrap">
              <h1 class="writer-username-title" id="profileUsernameHeading">@${escapeHtml(profile.username)}</h1>
              <span class="writer-joined-date">Companion of the Quill • Joined ${memberSince}</span>
              <div class="writer-social-links" id="profileSocialLinks" ${instagramLinkHtml ? '' : 'style="display: none;"'}>${instagramLinkHtml}</div>
            </div>
          </div>

          <!-- Friendship Status / Actions Bar -->
          <div class="friendship-actions-bar" id="friendshipActionBar">
            ${renderFriendshipControls(friendship, profile, isSelf)}
          </div>
        </div>

        <!-- Dust-Jacket Author Biography -->
        <div class="writer-bio-container" id="bioDisplayContainer">
          ${profile.bio ? `
            <blockquote class="writer-bio-quote">“${escapeHtml(profile.bio)}”</blockquote>
          ` : `
            <p class="writer-bio-empty">
              ${isSelf ? 'You have not written your dust-jacket biography yet. Pen a few lines about your inspirations.' : 'This writer has not added a biography yet.'}
            </p>
          `}
        </div>

        <!-- Inline Profile Settings Form (Hidden by default, for owner) -->
        ${isSelf ? `
          <div class="bio-edit-form" id="bioEditForm" style="display: none;">
            <div class="profile-edit-row">
              <div class="profile-edit-field">
                <label class="profile-edit-label" for="profileUsernameInput">Pen Name / Username</label>
                <input type="text" id="profileUsernameInput" class="profile-edit-input" value="${escapeHtml(profile.username || '')}" minlength="3" maxlength="30" placeholder="Your pen name">
                <span class="profile-edit-hint">3–30 characters; shown on your stories and profile link.</span>
              </div>
              <div class="profile-edit-field">
                <label class="profile-edit-label" for="instagramInput">Instagram Username (Optional)</label>
                <input type="text" id="instagramInput" class="profile-edit-input" value="${escapeHtml(profile.instagram_username || '')}" maxlength="31" placeholder="e.g. jane.writes (username only)">
                <span class="profile-edit-hint">Optional — enter username only (no URLs); leave blank to remove.</span>
              </div>
            </div>
            <div class="profile-edit-field">
              <label class="profile-edit-label" for="bioInput">Author Statement / Bio</label>
              <textarea id="bioInput" class="bio-edit-textarea" rows="3" placeholder="Share a short author bio or personal statement about your writing...">${escapeHtml(profile.bio || '')}</textarea>
            </div>
            <div style="display: flex; justify-content: flex-end; gap: var(--space-2); flex-wrap: wrap;">
              <button type="button" class="btn btn-outline btn-sm" id="cancelBioBtn">Cancel</button>
              <button type="button" class="btn btn-primary btn-sm" id="saveBioBtn">Save Profile ✦</button>
            </div>
            <div class="profile-danger-zone">
              <div class="profile-danger-copy">
                <span class="profile-danger-title">Account Management</span>
                <p class="profile-danger-text">Permanently delete your account, profile, and published works.</p>
              </div>
              <button type="button" class="btn btn-danger-outline btn-sm" id="openDeleteAccountBtn">Delete Account</button>
            </div>
          </div>
        ` : ''}

        <!-- Pulse Statistics Ribbon -->
        <div class="writer-stats-ribbon">
          <span class="writer-stat-pill">
            <span>📖</span>
            <span><strong>${shortStories.length}</strong> Short ${shortStories.length === 1 ? 'Story' : 'Stories'}</span>
          </span>
          <span class="writer-stat-pill">
            <span>🪶</span>
            <span><strong>${poems.length}</strong> ${poems.length === 1 ? 'Poem' : 'Poems'}</span>
          </span>
          <span class="writer-stat-pill">
            <span>✨</span>
            <span><strong>${couplets.length}</strong> ${couplets.length === 1 ? 'Couplet' : 'Couplets'}</span>
          </span>
          <span class="writer-stat-pill">
            <span>⏳</span>
            <span><strong>${unfinishedStories.length}</strong> Unfinished ${unfinishedStories.length === 1 ? 'Tale' : 'Tales'}</span>
          </span>
          <span class="writer-stat-pill">
            <span>🔮</span>
            <span><strong>${submittedEndings.length}</strong> ${submittedEndings.length === 1 ? 'Continuation' : 'Continuations'}</span>
          </span>
          ${isSelf ? `
            <span class="writer-stat-pill">
              <span>🤝</span>
              <span><strong>${friends.length}</strong> Companions</span>
            </span>
          ` : ''}
        </div>

      </section>

      <!-- Works Navigation Tabs -->
      <nav class="profile-shelf-nav" aria-label="Writer Works Shelves">
        <button class="profile-tab-btn ${activeTab === 'all' ? 'active' : ''}" data-tab="all">
          <span>All Works</span>
          <span class="tab-counter">${totalWorks}</span>
        </button>

        <button class="profile-tab-btn ${activeTab === 'stories' ? 'active' : ''}" data-tab="stories">
          <span>Short Stories</span>
          <span class="tab-counter">${shortStories.length}</span>
        </button>

        <button class="profile-tab-btn ${activeTab === 'poetry' ? 'active' : ''}" data-tab="poetry">
          <span>Poetry</span>
          <span class="tab-counter">${poems.length}</span>
        </button>

        <button class="profile-tab-btn ${activeTab === 'couplets' ? 'active' : ''}" data-tab="couplets">
          <span>Couplets</span>
          <span class="tab-counter">${couplets.length}</span>
        </button>

        <button class="profile-tab-btn ${activeTab === 'unfinished' ? 'active' : ''}" data-tab="unfinished">
          <span>Unfinished Tales</span>
          <span class="tab-counter">${unfinishedStories.length}</span>
        </button>

        <button class="profile-tab-btn ${activeTab === 'continuations' ? 'active' : ''}" data-tab="continuations">
          <span>Continuations Penned</span>
          <span class="tab-counter">${submittedEndings.length}</span>
        </button>

        ${isSelf ? `
          <button class="profile-tab-btn ${activeTab === 'friends' ? 'active' : ''}" data-tab="friends">
            <span>Companions &amp; Requests</span>
            <span class="tab-counter">${friends.length + (requests.received ? requests.received.length : 0)}</span>
          </button>
        ` : ''}
      </nav>

      <!-- Works Content Container -->
      <div id="profileTabContent">
        <!-- Rendered by renderTabContent -->
      </div>

    </div>
  `;

  // Attach event handlers
  bindProfileEvents(profile, isSelf, friends, requests);
  renderTabContent(profile, isSelf, friends, requests);
}

/**
 * Renders the friendship action button according to the relationship status
 */
function renderFriendshipControls(friendship, profile, isSelf) {
  if (isSelf) {
    return `
      <div style="display: flex; gap: var(--space-2); align-items: center;">
        <span class="friendship-badge">✍️ Your Desk</span>
        <button class="btn btn-outline btn-sm" id="editBioBtn">Edit Profile</button>
      </div>
    `;
  }

  const currentUser = getCurrentUser();
  if (!currentUser) {
    return `
      <button class="btn btn-primary btn-sm btn-friend-action" id="guestAddFriendBtn">
        <span>🤝 Add Friend</span>
      </button>
    `;
  }

  const status = friendship?.status || 'none';

  switch (status) {
    case 'friends':
      return `
        <div style="display: flex; align-items: center; gap: var(--space-2);">
          <span class="friendship-badge friends-active">✓ Companions in Ink</span>
          <button class="btn btn-ghost btn-sm" id="removeFriendBtn" style="color: var(--text-muted); font-size: 0.8rem;" title="Remove this friend">
            ✕ Remove
          </button>
        </div>
      `;

    case 'pending_sent':
      return `
        <span class="friendship-badge request-pending" title="Friend request is awaiting their approval">
          ⏳ Request Sent
        </span>
      `;

    case 'pending_received':
      return `
        <div style="display: flex; align-items: center; gap: var(--space-2);">
          <button class="btn btn-primary btn-sm" id="acceptFriendBtn" data-request-id="${friendship.request_id}">
            ✓ Accept Request
          </button>
          <button class="btn btn-outline btn-sm" id="rejectFriendBtn" data-request-id="${friendship.request_id}">
            ✕ Decline
          </button>
        </div>
      `;

    case 'none':
    default:
      return `
        <button class="btn btn-primary btn-sm btn-friend-action" id="sendFriendRequestBtn">
          <span>🤝 Add Friend</span>
        </button>
      `;
  }
}

/**
 * Renders the active tab's literary shelf content
 */
function renderTabContent(profile, isSelf, friends, requests) {
  const container = document.getElementById('profileTabContent');
  if (!container) return;

  const shortStories = profile.short_stories || [];
  const poems = profile.poems || [];
  const couplets = profile.couplets || [];
  const unfinishedStories = profile.unfinished_stories || [];
  const submittedEndings = profile.submitted_endings || [];

  if (activeTab === 'friends' && isSelf) {
    container.innerHTML = renderFriendsManagementShelf(friends, requests);
    bindFriendsShelfEvents(profile);
    return;
  }

  let itemsToRender = [];

  if (activeTab === 'all') {
    // Combine all works
    const allWorks = [
      ...shortStories.map(s => ({ ...s, kind: 'short_story' })),
      ...poems.map(p => ({ ...p, kind: 'poetry' })),
      ...couplets.map(c => ({ ...c, kind: 'couplet' })),
      ...unfinishedStories.map(u => ({ ...u, kind: 'unfinished' })),
      ...submittedEndings.map(e => ({ ...e, kind: 'continuation' }))
    ].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));

    if (allWorks.length === 0) {
      container.innerHTML = renderEmptyShelf('No works published yet', 'This author has not yet placed any manuscripts on their shelves.');
      return;
    }

    container.innerHTML = `
      <div class="profile-works-grid">
        ${allWorks.map(item => renderWorkCard(item, profile, isSelf)).join('')}
      </div>
    `;
    bindWorkCardActions(container, profile);
    return;
  }

  if (activeTab === 'stories') {
    if (shortStories.length === 0) {
      container.innerHTML = renderEmptyShelf('No prose stories yet', 'No completed prose stories have been shelved by this writer.');
      return;
    }
    container.innerHTML = `
      <div class="profile-works-grid">
        ${shortStories.map(s => renderWorkCard({ ...s, kind: 'short_story' }, profile, isSelf)).join('')}
      </div>
    `;
    bindWorkCardActions(container, profile);
    return;
  }

  if (activeTab === 'poetry') {
    if (poems.length === 0) {
      container.innerHTML = renderEmptyShelf('No poetry yet', 'This poet has not yet published verse in their alcove.');
      return;
    }
    container.innerHTML = `
      <div class="profile-works-grid">
        ${poems.map(p => renderWorkCard({ ...p, kind: 'poetry' }, profile, isSelf)).join('')}
      </div>
    `;
    bindWorkCardActions(container, profile);
    return;
  }

  if (activeTab === 'couplets') {
    if (couplets.length === 0) {
      container.innerHTML = renderEmptyShelf('No couplets yet', 'No two-line couplets have been penned on this desk yet.');
      return;
    }
    container.innerHTML = `
      <div class="profile-works-grid">
        ${couplets.map(c => renderWorkCard({ ...c, kind: 'couplet' }, profile, isSelf)).join('')}
      </div>
    `;
    bindWorkCardActions(container, profile);
    return;
  }

  if (activeTab === 'unfinished') {
    if (unfinishedStories.length === 0) {
      container.innerHTML = renderEmptyShelf('No unfinished tales yet', 'No unfinished stories have been started by this writer.');
      return;
    }
    container.innerHTML = `
      <div class="profile-works-grid">
        ${unfinishedStories.map(u => renderWorkCard({ ...u, kind: 'unfinished' }, profile, isSelf)).join('')}
      </div>
    `;
    bindWorkCardActions(container, profile);
    return;
  }

  if (activeTab === 'continuations') {
    if (submittedEndings.length === 0) {
      container.innerHTML = renderEmptyShelf('No continuations penned yet', 'This writer has not yet submitted continuations to any unfinished tales.');
      return;
    }
    container.innerHTML = `
      <div class="profile-works-grid">
        ${submittedEndings.map(e => renderWorkCard({ ...e, kind: 'continuation' }, profile, isSelf)).join('')}
      </div>
    `;
    bindWorkCardActions(container, profile);
    return;
  }
}

/**
 * Individual work card builder with Owner Edit & Delete actions
 */
function renderWorkCard(item, profile, isSelf = false) {
  const dateFormatted = formatDate(item.created_at);

  if (item.kind === 'short_story') {
    const readTime = estimateReadTime(item.content);
    return `
      <article class="writing-card" data-id="${item.id}" data-kind="writing">
        <div class="card-header">
          <span class="badge badge-story">✦ Short Story</span>
          <span style="font-family: var(--font-mono); font-size: 0.75rem; color: var(--text-muted);">${dateFormatted}</span>
        </div>
        <h3 class="card-title" data-action="read-writing" data-id="${item.id}">${escapeHtml(item.title)}</h3>
        <p class="card-excerpt">${escapeHtml(item.content)}</p>
        <div class="card-footer">
          <span style="font-family: var(--font-mono); font-size: 0.8rem; color: var(--text-muted);">☕ ${readTime} min read</span>
          <div style="display: flex; gap: 0.4rem; align-items: center;">
            ${isSelf ? `
              <button class="btn btn-outline btn-sm" data-action="edit-manuscript" data-kind="writing" data-type="short_story" data-id="${item.id}" title="Edit manuscript">
                ✏️ Edit
              </button>
              <button class="btn btn-outline btn-sm" data-action="delete-manuscript" data-kind="writing" data-type="short_story" data-id="${item.id}" title="Delete manuscript" style="color: #c0392b; border-color: rgba(192,57,43,0.3);">
                🗑️
              </button>
            ` : ''}
            <button class="btn btn-outline btn-sm" data-action="read-writing" data-id="${item.id}">Read Story →</button>
          </div>
        </div>
      </article>
    `;
  }

  if (item.kind === 'poetry') {
    return `
      <article class="writing-card card-poetry" data-id="${item.id}" data-kind="poetry">
        <div class="card-header">
          <span class="badge badge-poetry">✦ Poetry</span>
          <span style="font-family: var(--font-mono); font-size: 0.75rem; color: var(--text-muted);">${dateFormatted}</span>
        </div>
        <h3 class="card-title" data-action="read-writing" data-id="${item.id}">${escapeHtml(item.title)}</h3>
        <div class="card-excerpt" style="font-style: italic;">${escapeHtml(item.content)}</div>
        <div class="card-footer">
          <span style="font-family: var(--font-mono); font-size: 0.8rem; color: var(--text-muted);">🪶 Verse</span>
          <div style="display: flex; gap: 0.4rem; align-items: center;">
            ${isSelf ? `
              <button class="btn btn-outline btn-sm" data-action="edit-manuscript" data-kind="writing" data-type="poetry" data-id="${item.id}" title="Edit verse">
                ✏️ Edit
              </button>
              <button class="btn btn-outline btn-sm" data-action="delete-manuscript" data-kind="writing" data-type="poetry" data-id="${item.id}" title="Delete verse" style="color: #c0392b; border-color: rgba(192,57,43,0.3);">
                🗑️
              </button>
            ` : ''}
            <button class="btn btn-outline btn-sm" data-action="read-writing" data-id="${item.id}">Read Poem ✦</button>
          </div>
        </div>
      </article>
    `;
  }

  if (item.kind === 'couplet') {
    const [line1, line2] = parseCoupletLines(item.content);
    const titleHtml = item.title && item.title.trim()
      ? `<h3 class="couplet-title-optional" data-action="open-couplet" data-id="${item.id}">${escapeHtml(item.title)}</h3>`
      : '';

    return `
      <article class="writing-card card-couplet" data-id="${item.id}" data-kind="couplet">
        <div class="card-header">
          <span class="badge badge-couplet">✨ Couplet</span>
          <span style="font-family: var(--font-mono); font-size: 0.75rem; color: var(--text-muted);">${dateFormatted}</span>
        </div>
        ${titleHtml}
        <div class="couplet-stanza" data-action="open-couplet" data-id="${item.id}">
          <div class="couplet-line couplet-line-first">${escapeHtml(line1)}</div>
          <div class="couplet-line couplet-line-second">${escapeHtml(line2)}</div>
        </div>
        <div class="card-footer">
          <span style="font-family: var(--font-mono); font-size: 0.8rem; color: var(--text-muted);">✨ 2 lines</span>
          <div style="display: flex; gap: 0.4rem; align-items: center;">
            ${isSelf ? `
              <button class="btn btn-outline btn-sm" data-action="edit-manuscript" data-kind="writing" data-type="couplet" data-id="${item.id}" title="Edit couplet">
                ✏️ Edit
              </button>
              <button class="btn btn-outline btn-sm" data-action="delete-manuscript" data-kind="writing" data-type="couplet" data-id="${item.id}" title="Delete couplet" style="color: #c0392b; border-color: rgba(192,57,43,0.3);">
                🗑️
              </button>
            ` : ''}
            <button class="btn btn-outline btn-sm" data-action="open-couplet" data-id="${item.id}">View Folio →</button>
          </div>
        </div>
      </article>
    `;
  }

  if (item.kind === 'unfinished') {
    const endingsCount = item.endings_count || 0;
    return `
      <article class="writing-card card-unfinished" data-id="${item.id}" data-kind="story">
        <div class="card-header">
          <span class="badge badge-unfinished">⏳ Unfinished Tale</span>
          <span style="font-family: var(--font-mono); font-size: 0.75rem; color: var(--text-muted);">${dateFormatted}</span>
        </div>
        <h3 class="card-title" data-action="read-story" data-id="${item.id}">${escapeHtml(item.title)}</h3>
        <p class="card-excerpt">${escapeHtml(item.content)}</p>
        <div class="card-footer">
          <span style="font-family: var(--font-mono); font-size: 0.8rem; color: var(--text-muted);">🔮 ${endingsCount} ${endingsCount === 1 ? 'continuation' : 'continuations'}</span>
          <div style="display: flex; gap: 0.4rem; align-items: center;">
            ${isSelf ? `
              <button class="btn btn-outline btn-sm" data-action="edit-manuscript" data-kind="story" data-type="unfinished" data-id="${item.id}" title="Edit unfinished story">
                ✏️ Edit
              </button>
              <button class="btn btn-outline btn-sm" data-action="delete-manuscript" data-kind="story" data-type="unfinished" data-id="${item.id}" title="Delete story" style="color: #c0392b; border-color: rgba(192,57,43,0.3);">
                🗑️
              </button>
            ` : ''}
            <button class="btn btn-primary btn-sm" data-action="read-story" data-id="${item.id}">Read &amp; Continue ✍️</button>
          </div>
        </div>
      </article>
    `;
  }

  if (item.kind === 'continuation') {
    return `
      <article class="profile-continuation-card">
        <div>
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.75rem;">
            <span class="badge badge-unfinished">🔮 Possible Future</span>
            <span style="font-family: var(--font-mono); font-size: 0.75rem; color: var(--text-muted);">${dateFormatted}</span>
          </div>
          <div class="continuation-story-ref">
            Tale: "${escapeHtml(item.story_title || 'Unfinished Tale')}"
          </div>
          <div class="continuation-snippet">
            "${escapeHtml(item.content)}"
          </div>
        </div>
        <div style="display: flex; justify-content: space-between; align-items: center; margin-top: 1rem; flex-wrap: wrap; gap: 0.5rem;">
          ${isSelf ? `
            <div style="display: flex; gap: 0.4rem;">
              <button class="btn btn-outline btn-sm" data-action="edit-profile-continuation" data-story-id="${item.story_id}" data-id="${item.id}">
                ✏️ Edit
              </button>
              <button class="btn btn-outline btn-sm" data-action="delete-profile-continuation" data-story-id="${item.story_id}" data-id="${item.id}" style="color: #c0392b; border-color: rgba(192,57,43,0.3);">
                🗑️ Delete
              </button>
            </div>
          ` : '<div></div>'}
          <button class="btn btn-outline btn-sm" data-action="read-story" data-id="${item.story_id}">
            Read in Context →
          </button>
        </div>
      </article>
    `;
  }

  return '';
}

/**
 * Bind Edit and Delete handlers for work cards on the user's personal shelf
 */
function bindWorkCardActions(container, profile) {
  if (!container) return;

  // 1. Edit Manuscript
  container.querySelectorAll('[data-action="edit-manuscript"]').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const id = btn.dataset.id;
      const kind = btn.dataset.kind;
      const type = btn.dataset.type;

      let manuscript = null;
      if (kind === 'story') {
        manuscript = (profile.unfinished_stories || []).find(s => String(s.id) === String(id));
      } else {
        manuscript = [
          ...(profile.short_stories || []),
          ...(profile.poems || profile.poetry || []),
          ...(profile.couplets || [])
        ].find(w => String(w.id) === String(id));
      }

      if (!manuscript) return;

      openWritingStudio({
        mode: 'edit',
        type: type,
        manuscript: {
          ...manuscript,
          user_id: manuscript.user_id ?? profile.id,
          author_username: manuscript.author_username ?? profile.username,
          kind: kind === 'story' ? 'story' : 'writing'
        },
        onSuccess: () => {
          openWriterProfilePage(profile.username);
        }
      });
    });
  });

  // 2. Delete Manuscript
  container.querySelectorAll('[data-action="delete-manuscript"]').forEach(btn => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const id = btn.dataset.id;
      const kind = btn.dataset.kind;
      const type = btn.dataset.type;

      await executeManuscriptDeletion(id, kind, type, () => {
        openWriterProfilePage(profile.username);
      });
    });
  });

  // 3. Edit Continuation
  container.querySelectorAll('[data-action="edit-profile-continuation"]').forEach(btn => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const storyId = btn.dataset.storyId;
      const endingId = btn.dataset.id;
      const ending = (profile.submitted_endings || []).find(ed => String(ed.id) === String(endingId));
      if (!ending) return;

      const newContent = prompt('Edit your continuation to this tale:', ending.content);
      if (newContent === null) return;
      if (!newContent.trim()) {
        showToast('Continuation text cannot be empty.', 'error');
        return;
      }

      try {
        const res = await API.updateEnding(storyId, endingId, newContent.trim());
        if (res.success || res.ending) {
          showToast('Continuation updated successfully! ✦', 'success');
          openWriterProfilePage(profile.username);
        } else {
          showToast(res.message || 'Could not update continuation.', 'error');
        }
      } catch (err) {
        showToast('Server error updating continuation.', 'error');
      }
    });
  });

  // 4. Delete Continuation
  container.querySelectorAll('[data-action="delete-profile-continuation"]').forEach(btn => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const storyId = btn.dataset.storyId;
      const endingId = btn.dataset.id;

      if (!confirm('Are you sure you wish to delete this continuation from the story?')) return;

      try {
        const res = await API.deleteEnding(storyId, endingId);
        if (res.success) {
          showToast('Continuation removed.', 'info');
          openWriterProfilePage(profile.username);
        } else {
          showToast(res.message || 'Could not delete continuation.', 'error');
        }
      } catch (err) {
        showToast('Server error deleting continuation.', 'error');
      }
    });
  });
}

/**
 * Companions (Friends) and Pending Inquiries Manager
 */
function renderFriendsManagementShelf(friends, requests) {
  const received = requests?.received || [];
  const sent = requests?.sent || [];

  return `
    <div class="friends-shelf-container">
      
      <!-- Pending Inquiries Section -->
      ${received.length > 0 ? `
        <div class="friends-inquiries-box">
          <div class="friends-inquiries-title">
            <span>📬</span>
            <span>Friend Requests Awaiting Your Reply (${received.length})</span>
          </div>

          <div class="friends-grid">
            ${received.map(r => `
              <div class="friend-card">
                <div class="friend-info" data-writer="${escapeHtml(r.requester_username)}">
                  <div class="friend-avatar">${r.requester_username.charAt(0).toUpperCase()}</div>
                  <div>
                    <div class="friend-username">@${escapeHtml(r.requester_username)}</div>
                    <div class="friend-bio-snippet">${r.requester_bio ? escapeHtml(r.requester_bio) : 'Writer'}</div>
                  </div>
                </div>
                <div style="display: flex; gap: 0.35rem;">
                  <button class="btn btn-primary btn-sm" data-action="shelf-accept" data-id="${r.request_id}">✓ Accept</button>
                  <button class="btn btn-outline btn-sm" data-action="shelf-reject" data-id="${r.request_id}">✕</button>
                </div>
              </div>
            `).join('')}
          </div>
        </div>
      ` : ''}

      <!-- Accepted Friends Section -->
      <div>
        <h3 style="font-family: var(--font-serif); font-size: 1.35rem; margin-bottom: var(--space-4);">
          Companions in Ink (${friends.length})
        </h3>

        ${friends.length === 0 ? `
          <div class="empty-state" style="padding: 3rem 1rem; text-align: center; background: var(--bg-surface); border: 1px dashed var(--border-color); border-radius: var(--radius-lg);">
            <span class="empty-icon" style="font-size: 2.2rem; display: block; margin-bottom: 0.5rem;">🤝</span>
            <h4 style="font-family: var(--font-serif); font-size: 1.25rem; margin-bottom: 0.5rem;">Your circle is quiet</h4>
            <p style="color: var(--text-secondary); max-width: 420px; margin: 0 auto 1.5rem; font-size: 0.95rem;">
              You have not added any writing companions yet. Explore other writers to form friendships and share inspirations.
            </p>
            <a href="#discover" class="btn btn-outline btn-sm">Discover Writers</a>
          </div>
        ` : `
          <div class="friends-grid">
            ${friends.map(f => `
              <div class="friend-card">
                <div class="friend-info" data-writer="${escapeHtml(f.username)}">
                  <div class="friend-avatar">${f.username.charAt(0).toUpperCase()}</div>
                  <div>
                    <div class="friend-username">@${escapeHtml(f.username)}</div>
                    <div class="friend-bio-snippet">${f.bio ? escapeHtml(f.bio) : 'Writing quiet works.'}</div>
                  </div>
                </div>
                <button class="btn btn-ghost btn-sm" data-action="shelf-remove" data-id="${f.id}" title="Remove companion" style="color: var(--text-muted);">
                  ✕
                </button>
              </div>
            `).join('')}
          </div>
        `}
      </div>

    </div>
  `;
}

function renderEmptyShelf(title, message) {
  return `
    <div class="empty-state" style="padding: 4rem 1rem; text-align: center; background: var(--bg-surface); border: 1px dashed var(--border-color); border-radius: var(--radius-lg);">
      <span class="empty-icon" style="font-size: 2.2rem; display: block; margin-bottom: 0.5rem;">🪶</span>
      <h4 style="font-family: var(--font-serif); font-size: 1.25rem; margin-bottom: 0.5rem;">${escapeHtml(title)}</h4>
      <p style="color: var(--text-secondary); max-width: 420px; margin: 0 auto; font-size: 0.95rem;">
        ${escapeHtml(message)}
      </p>
    </div>
  `;
}

/**
 * Event bindings for profile interactions
 */
function bindFriendshipBarEvents(profile, isSelf) {
  // Guest Add Friend
  document.getElementById('guestAddFriendBtn')?.addEventListener('click', () => {
    showToast(`Please sign in to add @${profile.username} as a friend.`, 'info');
    openAuthModal('login');
  });

  // Send Friend Request
  document.getElementById('sendFriendRequestBtn')?.addEventListener('click', async () => {
    const btn = document.getElementById('sendFriendRequestBtn');
    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Sending...';
    }

    try {
      const res = await API.sendFriendRequest(profile.id);
      if (res.success) {
        showToast(`Friend request sent to @${profile.username}!`, 'success');
        currentFriendship = { status: 'pending_sent', is_friend: false };
        updateFriendshipBar(profile, isSelf);
      } else {
        showToast(res.message || 'Could not send friend request.', 'error');
        if (btn) {
          btn.disabled = false;
          btn.innerHTML = '<span>🤝 Add Friend</span>';
        }
      }
    } catch (err) {
      showToast('Error connecting to server.', 'error');
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = '<span>🤝 Add Friend</span>';
      }
    }
  });

  // Accept Friend Request from Header
  document.getElementById('acceptFriendBtn')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const reqId = btn.dataset.requestId;
    try {
      const res = await API.acceptFriendRequest(reqId);
      if (res.success) {
        showToast(`You and @${profile.username} are now companions in ink!`, 'success');
        currentFriendship = { status: 'friends', is_friend: true };
        updateFriendshipBar(profile, isSelf);
        refreshPendingFriendRequests();
      } else {
        showToast(res.message || 'Could not accept friend request.', 'error');
      }
    } catch {
      showToast('Error accepting request.', 'error');
    }
  });

  // Reject Friend Request from Header
  document.getElementById('rejectFriendBtn')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const reqId = btn.dataset.requestId;
    try {
      const res = await API.rejectFriendRequest(reqId);
      if (res.success) {
        showToast('Friend request declined.', 'info');
        currentFriendship = { status: 'none', is_friend: false };
        updateFriendshipBar(profile, isSelf);
        refreshPendingFriendRequests();
      } else {
        showToast(res.message || 'Could not decline request.', 'error');
      }
    } catch {
      showToast('Error declining request.', 'error');
    }
  });

  // Remove Friend from Header
  document.getElementById('removeFriendBtn')?.addEventListener('click', async () => {
    if (!confirm(`Are you sure you want to remove @${profile.username} from your circle of companions?`)) return;

    try {
      const res = await API.removeFriend(profile.id);
      if (res.success) {
        showToast(`Removed @${profile.username} from your circle.`, 'info');
        currentFriendship = { status: 'none', is_friend: false };
        updateFriendshipBar(profile, isSelf);
      } else {
        showToast(res.message || 'Could not remove friend.', 'error');
      }
    } catch {
      showToast('Error removing friend.', 'error');
    }
  });

  // Bio Editing toggle inside friendship bar (Owner only)
  if (isSelf) {
    document.getElementById('editBioBtn')?.addEventListener('click', () => {
      const form = document.getElementById('bioEditForm');
      const display = document.getElementById('bioDisplayContainer');
      const input = document.getElementById('bioInput');
      if (display) display.style.display = 'none';
      if (form) form.style.display = 'flex';
      input?.focus();
    });
  }
}

function bindProfileEvents(profile, isSelf, friends, requests) {
  // Back button
  document.getElementById('profileBackBtn')?.addEventListener('click', () => {
    if (window.history.length > 1) {
      window.history.back();
    } else {
      navigateTo('home');
    }
  });

  // Tab switching
  document.querySelectorAll('.profile-tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.profile-tab-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      activeTab = btn.dataset.tab;
      renderTabContent(profile, isSelf, friends, requests);
    });
  });

  bindFriendshipBarEvents(profile, isSelf);

  // Profile Settings form controls (Owner only: username, optional Instagram, bio)
  if (isSelf) {
    const form = document.getElementById('bioEditForm');
    const display = document.getElementById('bioDisplayContainer');
    const socialWrap = document.getElementById('profileSocialLinks');
    const headingEl = document.getElementById('profileUsernameHeading');
    const avatarEl = document.getElementById('profileAvatarSeal');
    const cancelBtn = document.getElementById('cancelBioBtn');
    const saveBtn = document.getElementById('saveBioBtn');
    const input = document.getElementById('bioInput');
    const instagramInput = document.getElementById('instagramInput');
    const usernameInput = document.getElementById('profileUsernameInput');

    cancelBtn?.addEventListener('click', () => {
      if (input) input.value = profile.bio || '';
      if (instagramInput) instagramInput.value = profile.instagram_username || '';
      if (usernameInput) usernameInput.value = profile.username || '';
      form.style.display = 'none';
      display.style.display = 'block';
    });

    saveBtn?.addEventListener('click', async () => {
      const newBio = (input?.value || '').trim();
      const igCheck = normalizeInstagramHandle(instagramInput?.value || '');
      if (igCheck.error) {
        showToast(igCheck.error, 'error');
        instagramInput?.focus();
        return;
      }

      const rawUsername = (usernameInput?.value || '').trim();
      if (rawUsername.length < 3 || rawUsername.length > 30 || /[\s@<>/"'\\]/.test(rawUsername)) {
        showToast('Username must be 3–30 characters without spaces, @, or quotes/slashes.', 'error');
        usernameInput?.focus();
        return;
      }

      saveBtn.disabled = true;
      saveBtn.textContent = 'Saving...';

      try {
        const previousUsername = profile.username;
        const res = await API.updateProfile({
          bio: newBio,
          instagram_username: igCheck.value,
          username: rawUsername
        });
        if (res.success && res.user) {
          const expectedIg = igCheck.value ?? null;
          const savedIg = res.user.instagram_username ?? null;
          if (!('instagram_username' in res.user) || savedIg !== expectedIg) {
            showToast('Could not confirm Instagram username was saved. Ensure the server is updated and database schema migrated.', 'error');
            return;
          }

          profile.bio = res.user.bio ?? newBio;
          profile.instagram_username = savedIg;
          profile.username = res.user.username || rawUsername;

          if (instagramInput) instagramInput.value = profile.instagram_username || '';
          if (usernameInput) usernameInput.value = profile.username || '';

          updateCurrentUserSession(res.user, res.token || null);

          if (headingEl) headingEl.textContent = `@${profile.username}`;
          if (avatarEl) avatarEl.textContent = profile.username.charAt(0).toUpperCase();

          if (socialWrap) {
            const badgeHtml = renderInstagramProfileLink(profile.instagram_username);
            socialWrap.innerHTML = badgeHtml;
            socialWrap.style.display = badgeHtml ? 'flex' : 'none';
          }

          display.innerHTML = profile.bio ? `
            <blockquote class="writer-bio-quote">“${escapeHtml(profile.bio)}”</blockquote>
          ` : `
            <p class="writer-bio-empty">You have not written your dust-jacket biography yet. Pen a few lines about your inspirations.</p>
          `;
          form.style.display = 'none';
          display.style.display = 'block';
          showToast('Profile updated successfully! ✦', 'success');

          if (profile.username !== previousUsername) {
            window.location.hash = `#writer/${encodeURIComponent(profile.username)}`;
          }
        } else {
          showToast(res.message || 'Could not update profile.', 'error');
        }
      } catch {
        showToast('Error updating profile.', 'error');
      } finally {
        saveBtn.disabled = false;
        saveBtn.textContent = 'Save Profile ✦';
      }
    });

    document.getElementById('openDeleteAccountBtn')?.addEventListener('click', () => {
      openDeleteAccountModal(profile);
    });
  }
}

function updateFriendshipBar(profile, isSelf) {
  const bar = document.getElementById('friendshipActionBar');
  if (bar) {
    bar.innerHTML = renderFriendshipControls(currentFriendship, profile, isSelf);
    bindFriendshipBarEvents(profile, isSelf);
  }
}

function bindFriendsShelfEvents(profile) {
  // Shelf Accept
  document.querySelectorAll('[data-action="shelf-accept"]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.id;
      try {
        const res = await API.acceptFriendRequest(id);
        if (res.success) {
          showToast('Companion welcomed to your circle! ✦', 'success');
          refreshPendingFriendRequests();
          openWriterProfilePage(profile.username);
        } else {
          showToast(res.message || 'Could not accept.', 'error');
        }
      } catch {
        showToast('Error accepting request.', 'error');
      }
    });
  });

  // Shelf Reject
  document.querySelectorAll('[data-action="shelf-reject"]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.id;
      try {
        const res = await API.rejectFriendRequest(id);
        if (res.success) {
          showToast('Request declined.', 'info');
          refreshPendingFriendRequests();
          openWriterProfilePage(profile.username);
        } else {
          showToast(res.message || 'Could not decline.', 'error');
        }
      } catch {
        showToast('Error declining request.', 'error');
      }
    });
  });

  // Shelf Remove
  document.querySelectorAll('[data-action="shelf-remove"]').forEach(btn => {
    btn.addEventListener('click', async () => {
      if (!confirm('Remove this writer from your companions?')) return;
      const id = btn.dataset.id;
      try {
        const res = await API.removeFriend(id);
        if (res.success) {
          showToast('Companion removed.', 'info');
          openWriterProfilePage(profile.username);
        } else {
          showToast(res.message || 'Could not remove.', 'error');
        }
      } catch {
        showToast('Error removing friend.', 'error');
      }
    });
  });
}

window.addEventListener('profile:open-friends', () => {
  pendingNextProfileTab = 'friends';
});

window.addEventListener('friends:change', (e) => {
  if (e?.detail?.source !== 'navbar') return;
  const profileView = document.getElementById('profileView');
  if (profileView && profileView.classList.contains('active') && currentProfile) {
    openWriterProfilePage(currentProfile.username);
  }
});

// React to login/logout state changes
window.addEventListener('auth:change', () => {
  const profileView = document.getElementById('profileView');
  if (profileView && profileView.classList.contains('active') && currentProfile) {
    openWriterProfilePage(currentProfile.username);
  }
});

