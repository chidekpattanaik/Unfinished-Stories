/**
 * Reusable Card Components & Template Builders
 */
export { showToast } from './auth.js';

export function renderShortStoryCard(item) {
  const readTime = estimateReadTime(item.content);
  const dateFormatted = formatDate(item.created_at);

  return `
    <article class="writing-card" data-id="${item.id}" data-kind="writing">
      <div class="card-header">
        <span class="badge badge-story">✦ Prose</span>
        <button class="author-pill" data-writer="${escapeHtml(item.author_username)}" title="View writer's profile">
          <span class="author-avatar">${item.author_username.charAt(0).toUpperCase()}</span>
          <span>${escapeHtml(item.author_username)}</span>
        </button>
      </div>

      <h3 class="card-title" data-action="read-writing" data-id="${item.id}">${escapeHtml(item.title)}</h3>
      <p class="card-excerpt">${escapeHtml(item.content)}</p>

      <div class="card-footer">
        <div class="card-meta">
          <span>☕ ${readTime} min read</span>
          <span>•</span>
          <span>${dateFormatted}</span>
        </div>
        <button class="btn btn-outline btn-sm" data-action="read-writing" data-id="${item.id}">
          Read Story →
        </button>
      </div>
    </article>
  `;
}

export function renderPoetryCard(item) {
  const dateFormatted = formatDate(item.created_at);

  return `
    <article class="writing-card card-poetry" data-id="${item.id}" data-kind="poetry">
      <div class="card-header">
        <span class="badge badge-poetry">✦ Poetry</span>
        <button class="author-pill" data-writer="${escapeHtml(item.author_username)}" title="View writer's profile">
          <span class="author-avatar">${item.author_username.charAt(0).toUpperCase()}</span>
          <span>${escapeHtml(item.author_username)}</span>
        </button>
      </div>

      <h3 class="card-title" data-action="read-writing" data-id="${item.id}" dir="auto">${escapeHtml(item.title)}</h3>
      <div class="card-excerpt" dir="auto">${escapeHtml(item.content)}</div>

      <div class="card-footer">
        <div class="card-meta">
          <span>🪶 Verse</span>
          <span>•</span>
          <span>${dateFormatted}</span>
        </div>
        <button class="btn btn-outline btn-sm" data-action="read-writing" data-id="${item.id}">
          Read Poem →
        </button>
      </div>
    </article>
  `;
}

export function parseCoupletLines(content) {
  const parts = String(content || '').trim().split(/\r?\n/);
  return [
    (parts[0] || '').trim(),
    (parts[1] || '').trim()
  ];
}

export function renderCoupletCard(item) {
  const dateFormatted = formatDate(item.created_at);
  const [line1, line2] = parseCoupletLines(item.content);
  const titleHtml = item.title && item.title.trim()
    ? `<h3 class="couplet-title-optional" data-action="open-couplet" data-id="${item.id}" dir="auto">${escapeHtml(item.title)}</h3>`
    : '';

  return `
    <article class="writing-card card-couplet" data-id="${item.id}" data-kind="couplet">
      <div class="card-header">
        <span class="badge badge-couplet">✨ Couplet</span>
        <button class="author-pill" data-writer="${escapeHtml(item.author_username)}" title="View writer's profile">
          <span class="author-avatar">${item.author_username.charAt(0).toUpperCase()}</span>
          <span>${escapeHtml(item.author_username)}</span>
        </button>
      </div>

      ${titleHtml}

      <div class="couplet-stanza" data-action="open-couplet" data-id="${item.id}">
        <div class="couplet-line couplet-line-first" dir="auto">${escapeHtml(line1)}</div>
        <div class="couplet-line couplet-line-second" dir="auto">${escapeHtml(line2)}</div>
      </div>

      <div class="card-footer">
        <div class="card-meta">
          <span>✨ 2 lines</span>
          <span>•</span>
          <span>${dateFormatted}</span>
        </div>
        <button class="btn btn-outline btn-sm" data-action="open-couplet" data-id="${item.id}">
          View Folio →
        </button>
      </div>
    </article>
  `;
}

export function renderDedicatedCoupletCard(item) {
  const dateFormatted = formatDate(item.created_at);
  const [line1, line2] = parseCoupletLines(item.content);
  const titleHtml = item.title && item.title.trim()
    ? `<h3 class="couplet-title-optional" data-action="open-couplet" data-id="${item.id}" dir="auto">${escapeHtml(item.title)}</h3>`
    : '';

  return `
    <article class="couplet-card-dedicated" data-id="${item.id}" data-kind="couplet">
      <div class="poem-card-header" style="margin-bottom: var(--space-3);">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.5rem; gap: 0.5rem; flex-wrap: wrap;">
          <span class="badge badge-couplet">✨ Couplet</span>
          <span style="font-family: var(--font-mono); font-size: 0.75rem; color: var(--text-muted);">${dateFormatted}</span>
        </div>
        ${titleHtml}
        <button class="author-pill" data-writer="${escapeHtml(item.author_username)}" title="View writer's profile" style="padding-left: 0;">
          <span class="author-avatar" style="width: 20px; height: 20px; font-size: 0.65rem;">${item.author_username.charAt(0).toUpperCase()}</span>
          <span style="font-size: 0.85rem;">by ${escapeHtml(item.author_username)}</span>
        </button>
      </div>

      <div class="couplet-stanza" data-action="open-couplet" data-id="${item.id}">
        <div class="couplet-line couplet-line-first" dir="auto">${escapeHtml(line1)}</div>
        <div class="couplet-line couplet-line-second" dir="auto">${escapeHtml(line2)}</div>
      </div>

      <div class="poem-card-footer">
        <span style="font-family: var(--font-serif); font-style: italic; font-size: 0.85rem; color: var(--text-muted);">
          ✨ Paired Two-Line Verse
        </span>
        <button class="btn btn-secondary btn-sm" data-action="open-couplet" data-id="${item.id}">
          View Folio →
        </button>
      </div>
    </article>
  `;
}

export function renderDedicatedStoryCard(item) {
  const readTime = estimateReadTime(item.content);
  const dateFormatted = formatDate(item.created_at);

  return `
    <article class="story-card-dedicated" data-id="${item.id}">
      <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.75rem;">
        <span class="badge badge-story">✦ Prose</span>
        <button class="author-pill" data-writer="${escapeHtml(item.author_username)}" title="View writer's profile">
          <span class="author-avatar">${item.author_username.charAt(0).toUpperCase()}</span>
          <span>${escapeHtml(item.author_username)}</span>
        </button>
      </div>

      <h3 class="story-title-link" data-action="read-writing" data-id="${item.id}">
        ${escapeHtml(item.title)}
      </h3>

      <p class="story-card-excerpt">
        ${escapeHtml(item.content)}
      </p>

      <div class="card-footer">
        <div class="card-meta">
          <span>☕ ${readTime} min read</span>
          <span>•</span>
          <span>${dateFormatted}</span>
        </div>
        <button class="btn btn-outline btn-sm" data-action="read-writing" data-id="${item.id}">
          Read Story →
        </button>
      </div>
    </article>
  `;
}

export function renderDedicatedPoemCard(item) {
  const dateFormatted = formatDate(item.created_at);

  return `
    <article class="poem-card-dedicated" data-id="${item.id}">
      <div class="poem-card-header">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.5rem;">
          <span class="badge badge-poetry">✦ Poetry</span>
          <span style="font-family: var(--font-mono); font-size: 0.75rem; color: var(--text-muted);">${dateFormatted}</span>
        </div>
        <h3 class="poem-title-link" data-action="read-writing" data-id="${item.id}" dir="auto">
          ${escapeHtml(item.title)}
        </h3>
        <button class="author-pill" data-writer="${escapeHtml(item.author_username)}" title="View writer's profile" style="padding-left: 0;">
          <span class="author-avatar" style="width: 20px; height: 20px; font-size: 0.65rem;">${item.author_username.charAt(0).toUpperCase()}</span>
          <span style="font-size: 0.85rem;">by ${escapeHtml(item.author_username)}</span>
        </button>
      </div>

      <div class="poem-stanza-preview" dir="auto">
        ${escapeHtml(item.content)}
      </div>

      <div class="poem-card-footer">
        <span style="font-family: var(--font-serif); font-style: italic; font-size: 0.85rem; color: var(--text-muted);">
          🪶 Stanzas &amp; Rhyme
        </span>
        <button class="btn btn-secondary btn-sm" data-action="read-writing" data-id="${item.id}">
          Read Full Verse →
        </button>
      </div>
    </article>
  `;
}

export function renderSkeletonCards(count = 3) {
  return Array.from({ length: count }).map(() => `
    <div class="skeleton-card">
      <div class="skeleton-line skeleton-badge"></div>
      <div class="skeleton-line skeleton-title"></div>
      <div class="skeleton-line" style="width: 100%;"></div>
      <div class="skeleton-line" style="width: 90%;"></div>
      <div class="skeleton-line" style="width: 60%; margin-top: 1rem;"></div>
    </div>
  `).join('');
}

export function renderEmptyState({ icon = '📖', title = 'No items found', message = 'Check back soon or share your own words!', actionBtnHtml = '' } = {}) {
  return `
    <div class="empty-state" style="grid-column: 1 / -1;">
      <span class="empty-icon">${icon}</span>
      <h3 style="font-size: 1.35rem; margin-bottom: 0.5rem;">${escapeHtml(title)}</h3>
      <p style="margin-bottom: 1.25rem;">${escapeHtml(message)}</p>
      ${actionBtnHtml}
    </div>
  `;
}

export function renderErrorState({ title = 'Unable to open shelves', message = 'We could not reach the literary library. Please try again.', retryBtnId = 'retryBtn' } = {}) {
  return `
    <div class="error-state" style="grid-column: 1 / -1;">
      <span class="error-icon">🕯️</span>
      <h3>${escapeHtml(title)}</h3>
      <p>${escapeHtml(message)}</p>
      <button class="btn btn-secondary btn-sm" id="${retryBtnId}">
        ↻ Try Again
      </button>
    </div>
  `;
}

export function renderUnfinishedCard(story) {
  const endingsCount = story.endings_count || 0;
  const dateFormatted = formatDate(story.created_at);

  return `
    <article class="writing-card card-unfinished" data-id="${story.id}" data-kind="story">
      <div class="card-header">
        <span class="badge badge-unfinished">✦ Unfinished Tale</span>
        <span class="endings-count-tag">
          ${endingsCount === 0 ? 'Waiting for ending' : `${endingsCount} ${endingsCount === 1 ? 'ending' : 'endings'}`}
        </span>
      </div>

      <h3 class="card-title" data-action="read-story" data-id="${story.id}">${escapeHtml(story.title)}</h3>
      <p class="card-excerpt">${escapeHtml(story.content)}</p>

      <div class="card-footer">
        <button class="author-pill" data-writer="${escapeHtml(story.author_username)}" title="View writer's profile">
          <span class="author-avatar">${story.author_username.charAt(0).toUpperCase()}</span>
          <span>${escapeHtml(story.author_username)}</span>
        </button>
        <button class="btn btn-primary btn-sm" data-action="read-story" data-id="${story.id}">
          Continue Story →
        </button>
      </div>
    </article>
  `;
}

export function renderWriterCard(writer) {
  const shortStories = writer.short_stories_count || 0;
  const poems = writer.poems_count || 0;
  const couplets = writer.couplets_count || 0;
  const unfinished = writer.unfinished_stories_count || 0;

  return `
    <div class="writer-card">
      <div class="writer-card-avatar">${writer.username.charAt(0).toUpperCase()}</div>
      <div class="writer-card-name" data-writer="${escapeHtml(writer.username)}">${escapeHtml(writer.username)}</div>
      <p class="writer-card-bio">${writer.bio ? escapeHtml(writer.bio) : 'Writing quiet thoughts in the digital corner.'}</p>
      
      <div class="writer-stats-row">
        <span>📖 ${shortStories} stories</span>
        <span>🪶 ${poems} poems</span>
        <span>✨ ${couplets} couplets</span>
        <span>⏳ ${unfinished} unfinished</span>
      </div>

      <button class="btn btn-secondary btn-sm" style="margin-top: 1rem; width: 100%;" data-writer="${escapeHtml(writer.username)}">
        Explore Profile
      </button>
    </div>
  `;
}

export function normalizeInstagramHandle(raw) {
  if (raw === undefined || raw === null) return { value: null, error: null };
  if (typeof raw !== 'string') return { value: null, error: 'Instagram username must be text.' };

  let clean = raw.trim();
  if (!clean) return { value: null, error: null };

  if (clean.startsWith('@')) clean = clean.slice(1).trim();
  if (!clean) {
    return { value: null, error: 'Please enter a valid Instagram username or leave it blank.' };
  }

  if (
    clean.length > 30 ||
    !/^[A-Za-z0-9._]+$/.test(clean) ||
    clean.startsWith('.') ||
    clean.endsWith('.') ||
    clean.includes('..')
  ) {
    return {
      value: null,
      error: 'Instagram username must be 1–30 characters using only letters, numbers, periods, and underscores (no URLs or spaces).'
    };
  }

  return { value: clean, error: null };
}

export function buildInstagramProfileUrl(handle) {
  const checked = normalizeInstagramHandle(handle);
  if (checked.error || !checked.value) return null;
  return `https://www.instagram.com/${encodeURIComponent(checked.value)}/`;
}

export function renderInstagramProfileLink(handle) {
  const checked = normalizeInstagramHandle(handle);
  const url = checked.error || !checked.value
    ? null
    : `https://www.instagram.com/${encodeURIComponent(checked.value)}/`;
  if (!url) return '';

  return `
    <a class="writer-instagram-link" href="${url}" target="_blank" rel="noopener noreferrer nofollow" aria-label="Instagram profile @${escapeHtml(checked.value)}">
      <svg class="writer-instagram-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <rect x="2" y="2" width="20" height="20" rx="5" ry="5"></rect>
        <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z"></path>
        <line x1="17.5" y1="6.5" x2="17.51" y2="6.5"></line>
      </svg>
      <span>@${escapeHtml(checked.value)}</span>
    </a>
  `;
}

export function renderProfileModalContent(profile) {
  const shortStories = profile.short_stories || [];
  const poems = profile.poems || [];
  const couplets = profile.couplets || [];
  const unfinished = profile.unfinished_stories || [];
  const endings = profile.submitted_endings || [];
  const instagramLinkHtml = renderInstagramProfileLink(profile.instagram_username);

  return `
    <div class="profile-header-view" style="display: flex; gap: 1.5rem; align-items: center; margin-bottom: 2rem; padding-bottom: 1.5rem; border-bottom: 1px solid var(--border-subtle);">
      <div class="writer-card-avatar" style="width: 72px; height: 72px; font-size: 2rem;">
        ${profile.username.charAt(0).toUpperCase()}
      </div>
      <div>
        <h3 style="font-size: 1.8rem; margin-bottom: 0.25rem;">${escapeHtml(profile.username)}</h3>
        <p style="font-size: 0.95rem; font-style: italic; color: var(--text-secondary); margin-bottom: 0.5rem;">
          ${profile.bio ? escapeHtml(profile.bio) : 'A quiet voice in our literary community.'}
        </p>
        <span style="font-family: var(--font-mono); font-size: 0.75rem; color: var(--text-muted);">
          Member since ${formatDate(profile.created_at)}
        </span>
        ${instagramLinkHtml ? `<div style="margin-top: 0.45rem;">${instagramLinkHtml}</div>` : ''}
      </div>
    </div>

    <div class="profile-sections">
      <h4 style="font-size: 1.25rem; margin-bottom: 1rem;">Published Works</h4>
      
      <div style="display: grid; gap: 1rem; margin-bottom: 2rem;">
        ${shortStories.length === 0 && poems.length === 0 && couplets.length === 0 && unfinished.length === 0 ? `
          <p style="color: var(--text-muted); font-style: italic;">No writings published yet.</p>
        ` : ''}

        ${shortStories.map(s => `
          <div style="background: var(--bg-surface-elevated); padding: 1rem; border-radius: var(--radius-md); border: 1px solid var(--border-subtle);">
            <span class="badge badge-story" style="font-size: 0.65rem;">Short Story</span>
            <h5 style="margin-top: 0.35rem; cursor: pointer;" data-action="read-writing" data-id="${s.id}">${escapeHtml(s.title)}</h5>
            <p style="font-size: 0.85rem; margin-top: 0.25rem; color: var(--text-secondary);">${escapeHtml(s.content.slice(0, 140))}...</p>
          </div>
        `).join('')}

        ${poems.map(p => `
          <div style="background: var(--bg-surface-elevated); padding: 1rem; border-radius: var(--radius-md); border: 1px solid var(--border-subtle);">
            <span class="badge badge-poetry" style="font-size: 0.65rem;">Poem</span>
            <h5 style="margin-top: 0.35rem; cursor: pointer;" data-action="read-writing" data-id="${p.id}">${escapeHtml(p.title)}</h5>
            <p style="font-size: 0.85rem; margin-top: 0.25rem; font-style: italic; color: var(--text-secondary);">${escapeHtml(p.content.slice(0, 140))}...</p>
          </div>
        `).join('')}

        ${couplets.map(c => {
          const [l1, l2] = parseCoupletLines(c.content);
          return `
            <div style="background: var(--bg-surface-elevated); padding: 1rem; border-radius: var(--radius-md); border: 1px solid var(--border-subtle);">
              <span class="badge badge-couplet" style="font-size: 0.65rem;">Couplet</span>
              ${c.title && c.title.trim() ? `<h5 style="margin-top: 0.35rem; cursor: pointer;" data-action="open-couplet" data-id="${c.id}">${escapeHtml(c.title)}</h5>` : ''}
              <p style="font-size: 0.9rem; margin-top: 0.35rem; font-family: var(--font-serif); cursor: pointer;" data-action="open-couplet" data-id="${c.id}">
                <span>${escapeHtml(l1)}</span><br><em style="color: var(--text-secondary);">${escapeHtml(l2)}</em>
              </p>
            </div>
          `;
        }).join('')}

        ${unfinished.map(u => `
          <div style="background: var(--bg-surface-elevated); padding: 1rem; border-radius: var(--radius-md); border: 1px solid var(--border-subtle);">
            <span class="badge badge-unfinished" style="font-size: 0.65rem;">Unfinished Story • ${u.endings_count || 0} endings</span>
            <h5 style="margin-top: 0.35rem; cursor: pointer;" data-action="read-story" data-id="${u.id}">${escapeHtml(u.title)}</h5>
            <p style="font-size: 0.85rem; margin-top: 0.25rem; color: var(--text-secondary);">${escapeHtml(u.content.slice(0, 140))}...</p>
          </div>
        `).join('')}
      </div>

      ${endings.length > 0 ? `
        <h4 style="font-size: 1.15rem; margin-bottom: 0.75rem;">Contributed Endings (${endings.length})</h4>
        <div style="display: grid; gap: 0.75rem;">
          ${endings.map(e => `
            <div class="ending-item">
              <span style="font-family: var(--font-mono); font-size: 0.75rem; color: var(--accent);">Ending to: ${escapeHtml(e.story_title || 'Story')}</span>
              <p style="margin-top: 0.35rem; font-size: 0.9rem;">"${escapeHtml(e.content)}"</p>
            </div>
          `).join('')}
        </div>
      ` : ''}
    </div>
  `;
}

export function estimateReadTime(content) {
  if (!content) return 1;
  const words = content.trim().split(/\s+/).length;
  return Math.max(1, Math.ceil(words / 180));
}

export function formatDate(dateStr) {
  if (!dateStr) return '';
  const date = new Date(dateStr);
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

export function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
