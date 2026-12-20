/**
 * Folio Writing Studio Controller
 * Handles creating, editing, live previewing, and deleting manuscripts:
 * - Short Stories (POST/PUT/DELETE /api/writings with type='short_story')
 * - Poetry (POST/PUT/DELETE /api/writings with type='poetry')
 * - Unfinished Stories (POST/PUT/DELETE /api/stories)
 * Strictly enforces ownership checks and displays literary guidance.
 */

import { API } from './api.js';
import { getCurrentUser, openAuthModal, showToast } from './auth.js';
import { escapeHtml, estimateReadTime, parseCoupletLines } from './components.js';
import { navigateTo } from './router.js';

let studioSuccessCallback = null;
let currentMode = 'create'; // 'create' | 'edit'
let activeCoupletInput = null;

export function initWritingStudio() {
  const writeModal = document.getElementById('writeModal');
  const writeForm = document.getElementById('writeForm');
  if (!writeModal || !writeForm) return;

  // Prevent accidental taps/clicks inside or around the writing dialog from closing it
  const dialogEl = writeModal.querySelector('.modal-dialog');
  dialogEl?.addEventListener('click', (e) => e.stopPropagation());
  dialogEl?.addEventListener('touchend', (e) => e.stopPropagation(), { passive: true });

  // 1. Type Selector Pills
  const typePills = document.querySelectorAll('.type-pill-btn');
  typePills.forEach(pill => {
    pill.addEventListener('click', () => {
      // In edit mode between story and writing, prevent converting between the two
      const kind = document.getElementById('editManuscriptKind')?.value;
      const targetType = pill.dataset.type;

      if (currentMode === 'edit') {
        if (kind === 'story' && targetType !== 'unfinished') {
          showToast('An unfinished story cannot be changed into a short story or poem.', 'info');
          return;
        }
        if (kind === 'writing' && targetType === 'unfinished') {
          showToast('Completed writings cannot be changed into an unfinished story.', 'info');
          return;
        }
      }

      setWritingType(targetType);
    });
  });

  // 2. View Tabs (Write vs Folio Preview)
  const tabWriteBtn = document.getElementById('tabWriteBtn');
  const tabPreviewBtn = document.getElementById('tabPreviewBtn');
  const writePane = document.getElementById('studioWritePane');
  const previewPane = document.getElementById('studioPreviewPane');

  tabWriteBtn?.addEventListener('click', () => {
    tabWriteBtn.classList.add('active');
    tabPreviewBtn?.classList.remove('active');
    if (writePane) writePane.style.display = 'flex';
    if (previewPane) previewPane.style.display = 'none';
  });

  tabPreviewBtn?.addEventListener('click', () => {
    tabPreviewBtn.classList.add('active');
    tabWriteBtn?.classList.remove('active');
    if (writePane) writePane.style.display = 'none';
    if (previewPane) {
      previewPane.style.display = 'flex';
      renderStudioPreview();
    }
  });

  // 3. Typographical Insert Tools
  const formatButtons = document.querySelectorAll('.format-tool-btn');
  const textarea = document.getElementById('writeContent');
  const line1Input = document.getElementById('coupletLine1');
  const line2Input = document.getElementById('coupletLine2');

  [line1Input, line2Input].forEach(input => {
    if (!input) return;
    input.addEventListener('focus', () => {
      activeCoupletInput = input;
    });
    input.addEventListener('input', () => {
      if (/[\r\n]/.test(input.value)) {
        input.value = input.value.replace(/[\r\n]+/g, ' ');
      }
      updateStudioStats();
      if (previewPane && previewPane.style.display !== 'none') {
        renderStudioPreview();
      }
    });
  });

  formatButtons.forEach(btn => {
    btn.addEventListener('click', () => {
      const currentType = document.getElementById('selectedWritingType')?.value || 'short_story';
      const targetEl = currentType === 'couplet' ? (activeCoupletInput || line1Input) : textarea;
      if (!targetEl) return;

      const insertText = btn.dataset.insert || '';
      const closeText = btn.dataset.close || '';

      const start = targetEl.selectionStart ?? targetEl.value.length;
      const end = targetEl.selectionEnd ?? targetEl.value.length;
      const selected = targetEl.value.substring(start, end);
      const replacement = closeText ? `${insertText}${selected}${closeText}` : insertText;

      targetEl.setRangeText(replacement, start, end, 'end');
      targetEl.focus();
      updateStudioStats();
      if (previewPane && previewPane.style.display !== 'none') {
        renderStudioPreview();
      }
    });
  });

  // 4. Live Stats on Input
  const titleInput = document.getElementById('writeTitle');
  textarea?.addEventListener('input', () => {
    updateStudioStats();
    if (previewPane && previewPane.style.display !== 'none') {
      renderStudioPreview();
    }
  });

  titleInput?.addEventListener('input', () => {
    if (previewPane && previewPane.style.display !== 'none') {
      renderStudioPreview();
    }
  });

  // 5. Delete Button inside Studio
  const deleteBtn = document.getElementById('studioDeleteBtn');
  deleteBtn?.addEventListener('click', async () => {
    const id = document.getElementById('editManuscriptId')?.value;
    const kind = document.getElementById('editManuscriptKind')?.value;
    const type = document.getElementById('selectedWritingType')?.value;

    if (!id) return;
    await executeManuscriptDeletion(id, kind, type);
  });

  // 6. Cancel Button
  document.getElementById('studioCancelBtn')?.addEventListener('click', closeWritingStudio);

  // 7. Form Submission (Create or Update)
  writeForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const currentUser = getCurrentUser();
    if (!currentUser) {
      showToast('Please sign in to publish your work.', 'error');
      openAuthModal('login');
      return;
    }

    const title = titleInput?.value.trim() || '';
    const type = document.getElementById('selectedWritingType')?.value || 'short_story';
    const isCouplet = type === 'couplet';
    const line1 = line1Input?.value.trim() || '';
    const line2 = line2Input?.value.trim() || '';
    const content = isCouplet ? `${line1}\n${line2}` : (textarea?.value.trim() || '');
    const id = document.getElementById('editManuscriptId')?.value;
    const kind = document.getElementById('editManuscriptKind')?.value;
    const publishBtn = document.getElementById('publishBtn');

    if (!isCouplet && !title) {
      showToast('Please provide a title for your manuscript.', 'error');
      titleInput?.focus();
      return;
    }

    if (isCouplet) {
      if (!line1) {
        showToast('Please write the first line of your couplet.', 'error');
        line1Input?.focus();
        return;
      }
      if (!line2) {
        showToast('Please write the second line of your couplet.', 'error');
        line2Input?.focus();
        return;
      }
      if (/[\r\n]/.test(line1) || /[\r\n]/.test(line2)) {
        showToast('A couplet must have exactly two lines — keep each input on a single line.', 'error');
        return;
      }
    } else if (!content) {
      showToast('Please write some content before publishing.', 'error');
      textarea?.focus();
      return;
    }

    publishBtn.disabled = true;
    publishBtn.textContent = currentMode === 'edit' ? 'Saving changes…' : 'Publishing…';

    try {
      const coupletExtra = isCouplet ? { line1, line2 } : {};

      if (currentMode === 'edit' && id) {
        // --- EDIT EXISTING MANUSCRIPT ---
        let res;
        if (kind === 'story' || type === 'unfinished') {
          res = await API.updateStory(id, title, content);
        } else {
          res = await API.updateWriting(id, title, content, type, coupletExtra);
        }

        if (res.success) {
          showToast(res.message || 'Manuscript updated successfully! ✦', 'success');
          closeWritingStudio();

          if (typeof studioSuccessCallback === 'function') {
            studioSuccessCallback(res);
          } else {
            // Default reload based on kind
            if (kind === 'story' || type === 'unfinished') {
              navigateTo(`story/${id}`);
            } else if (type === 'couplet') {
              navigateTo('couplets');
            } else {
              navigateTo(`reading/${id}`);
            }
          }
        } else {
          showToast(res.message || 'Could not update manuscript.', 'error');
        }

      } else {
        // --- CREATE NEW MANUSCRIPT ---
        let res;
        if (type === 'unfinished') {
          res = await API.createStory(title, content);
        } else {
          res = await API.createWriting(title, content, type, coupletExtra);
        }

        if (res.success) {
          showToast(res.message || 'Published successfully to the Hearth! ✦', 'success');
          closeWritingStudio();
          writeForm.reset();
          if (line1Input) line1Input.value = '';
          if (line2Input) line2Input.value = '';

          if (typeof studioSuccessCallback === 'function') {
            studioSuccessCallback(res);
          } else {
            // Open the new manuscript in the appropriate presentation!
            if (type === 'unfinished' && res.story) {
              navigateTo(`story/${res.story.id}`);
            } else if (type === 'couplet') {
              navigateTo('couplets');
            } else if (res.writing) {
              navigateTo(`reading/${res.writing.id}`);
            } else {
              navigateTo('home');
            }
          }
        } else {
          showToast(res.message || 'Could not publish manuscript.', 'error');
        }
      }
    } catch (err) {
      console.error('Error saving manuscript:', err);
      showToast('Server error while saving manuscript. Please try again.', 'error');
    } finally {
      publishBtn.disabled = false;
      publishBtn.textContent = currentMode === 'edit' ? 'Save Changes ✦' : 'Publish Manuscript ✦';
    }
  });
}

/**
 * Open the writing studio in Create or Edit mode
 */
export function openWritingStudio({
  mode = 'create',
  type = 'short_story',
  manuscript = null,
  onSuccess = null
} = {}) {
  const currentUser = getCurrentUser();
  if (!currentUser) {
    showToast('Please sign in to write or edit your manuscripts.', 'info');
    openAuthModal('login');
    return;
  }

  currentMode = mode;
  studioSuccessCallback = onSuccess;

  const modal = document.getElementById('writeModal');
  const writeForm = document.getElementById('writeForm');
  const titleInput = document.getElementById('writeTitle');
  const textarea = document.getElementById('writeContent');
  const line1Input = document.getElementById('coupletLine1');
  const line2Input = document.getElementById('coupletLine2');
  const idInput = document.getElementById('editManuscriptId');
  const kindInput = document.getElementById('editManuscriptKind');
  const modalTitle = document.getElementById('writeStudioModalTitle');
  const modalSubtitle = document.getElementById('studioSubtitle');
  const modeBadge = document.getElementById('writeModeBadge');
  const publishBtn = document.getElementById('publishBtn');
  const deleteBtn = document.getElementById('studioDeleteBtn');

  activeCoupletInput = line1Input || null;

  // Reset view tab to Write pane
  document.getElementById('tabWriteBtn')?.click();

  if (mode === 'edit' && manuscript) {
    // Check ownership defensively on frontend as well
    const isOwner = (currentUser.id === manuscript.user_id) || (currentUser.username === manuscript.author_username);
    if (!isOwner) {
      showToast('You are not authorized to edit another writer\'s manuscript.', 'error');
      return;
    }

    const isUnfinished = manuscript.type === 'unfinished' || manuscript.isUnfinished || manuscript.kind === 'story';
    const effectiveType = isUnfinished ? 'unfinished' : (manuscript.type || 'short_story');
    const effectiveKind = isUnfinished ? 'story' : 'writing';

    if (idInput) idInput.value = manuscript.id;
    if (kindInput) kindInput.value = effectiveKind;
    if (titleInput) titleInput.value = manuscript.title || '';

    if (effectiveType === 'couplet') {
      const [l1, l2] = parseCoupletLines(manuscript.content);
      if (line1Input) line1Input.value = l1;
      if (line2Input) line2Input.value = l2;
      if (textarea) textarea.value = '';
    } else {
      if (textarea) textarea.value = manuscript.content || '';
      if (line1Input) line1Input.value = '';
      if (line2Input) line2Input.value = '';
    }

    setWritingType(effectiveType);

    if (modalTitle) modalTitle.textContent = effectiveType === 'couplet' ? 'Edit Couplet' : 'Edit Manuscript';
    if (modalSubtitle) {
      modalSubtitle.textContent = manuscript.title
        ? `Polishing “${manuscript.title}”`
        : 'Polishing your couplet';
    }
    if (modeBadge) {
      modeBadge.textContent = effectiveType === 'couplet' ? '✏️ Editing Couplet' : '✏️ Editing Manuscript';
      modeBadge.classList.add('mode-edit');
    }
    if (publishBtn) publishBtn.textContent = 'Save Changes ✦';
    if (deleteBtn) deleteBtn.style.display = 'inline-flex';

  } else {
    // Mode: Create
    if (idInput) idInput.value = '';
    if (kindInput) kindInput.value = 'new';
    if (titleInput) titleInput.value = '';
    if (textarea) textarea.value = '';
    if (line1Input) line1Input.value = '';
    if (line2Input) line2Input.value = '';

    setWritingType(type);

    if (modalTitle) modalTitle.textContent = 'Folio Writing Desk';
    if (modalSubtitle) modalSubtitle.textContent = 'A quiet space for words in progress';
    if (modeBadge) {
      modeBadge.textContent = 'Drafting New Manuscript';
      modeBadge.classList.remove('mode-edit');
    }
    if (publishBtn) publishBtn.textContent = 'Publish Manuscript ✦';
    if (deleteBtn) deleteBtn.style.display = 'none';
  }

  updateStudioStats();
  modal?.classList.add('open');
  if ((document.getElementById('selectedWritingType')?.value || type) === 'couplet') {
    line1Input?.focus();
  } else {
    titleInput?.focus();
  }
}

/**
 * Close the writing studio modal
 */
export function closeWritingStudio() {
  const modal = document.getElementById('writeModal');
  modal?.classList.remove('open');
}

/**
 * Set writing type and update guidance banners, placeholders, and active pill
 */
function setWritingType(type) {
  const typeInput = document.getElementById('selectedWritingType');
  if (typeInput) typeInput.value = type;

  // Update pills
  document.querySelectorAll('.type-pill-btn').forEach(pill => {
    if (pill.dataset.type === type) {
      pill.classList.add('active');
    } else {
      pill.classList.remove('active');
    }
  });

  // Guidance banners
  const bannerStory = document.getElementById('guidanceStory');
  const bannerPoetry = document.getElementById('guidancePoetry');
  const bannerCouplet = document.getElementById('guidanceCouplet');
  const bannerUnfinished = document.getElementById('guidanceUnfinished');

  if (bannerStory) bannerStory.style.display = type === 'short_story' ? 'flex' : 'none';
  if (bannerPoetry) bannerPoetry.style.display = type === 'poetry' ? 'flex' : 'none';
  if (bannerCouplet) bannerCouplet.style.display = type === 'couplet' ? 'flex' : 'none';
  if (bannerUnfinished) bannerUnfinished.style.display = type === 'unfinished' ? 'flex' : 'none';

  // Contextual Placeholders & Inputs
  const titleInput = document.getElementById('writeTitle');
  const titleOptionalHint = document.getElementById('writeTitleOptionalHint');
  const contentInput = document.getElementById('writeContent');
  const coupletGroup = document.getElementById('coupletLinesGroup');
  const isCouplet = type === 'couplet';

  if (titleOptionalHint) titleOptionalHint.style.display = isCouplet ? 'block' : 'none';
  if (titleInput) titleInput.required = !isCouplet;
  if (contentInput) {
    contentInput.style.display = isCouplet ? 'none' : 'block';
    contentInput.required = !isCouplet;
  }
  if (coupletGroup) {
    coupletGroup.style.display = isCouplet ? 'flex' : 'none';
  }

  if (type === 'unfinished') {
    if (titleInput && !titleInput.value) titleInput.placeholder = 'Opening Title…';
    if (contentInput && !contentInput.value) contentInput.placeholder = 'Set the scene, introduce the dilemma, and pause at the crossroads. Leave the future open for fellow writers to continue…';
  } else if (type === 'poetry') {
    if (titleInput && !titleInput.value) titleInput.placeholder = 'Title of Verse…';
    if (contentInput && !contentInput.value) contentInput.placeholder = 'Write your verse here.\nLine breaks and stanza spacing\nare preserved exactly as typed…';
  } else if (type === 'couplet') {
    if (titleInput && !titleInput.value) titleInput.placeholder = 'Optional Couplet Title…';
  } else {
    if (titleInput && !titleInput.value) titleInput.placeholder = 'Manuscript Title…';
    if (contentInput && !contentInput.value) contentInput.placeholder = 'Begin your prose narrative here. Words flow best when unhurried...';
  }

  updateStudioStats();
}

/**
 * Calculate live statistics (word count, chars, read time, lines/stanzas)
 */
function updateStudioStats() {
  const type = document.getElementById('selectedWritingType')?.value || 'short_story';
  const line1 = document.getElementById('coupletLine1')?.value || '';
  const line2 = document.getElementById('coupletLine2')?.value || '';
  const content = type === 'couplet'
    ? [line1, line2].filter(Boolean).join('\n')
    : (document.getElementById('writeContent')?.value || '');

  const words = content.trim() ? content.trim().split(/\s+/).length : 0;
  const chars = type === 'couplet' ? (line1.length + line2.length) : content.length;

  const wordEl = document.getElementById('statWordCount');
  const charEl = document.getElementById('statCharCount');
  const readEl = document.getElementById('statReadTime');

  if (wordEl) {
    if (type === 'poetry') {
      const stanzas = content.split(/\n\s*\n/).filter(s => s.trim().length > 0).length;
      wordEl.textContent = `${words} words • ${stanzas} ${stanzas === 1 ? 'stanza' : 'stanzas'}`;
    } else if (type === 'couplet') {
      const filledLines = (line1.trim() ? 1 : 0) + (line2.trim() ? 1 : 0);
      wordEl.textContent = `${filledLines}/2 lines • ${words} ${words === 1 ? 'word' : 'words'}`;
    } else {
      wordEl.textContent = `${words} ${words === 1 ? 'word' : 'words'}`;
    }
  }

  if (charEl) charEl.textContent = `${chars} chars`;

  if (readEl) {
    if (type === 'poetry') {
      readEl.textContent = 'Verse';
    } else if (type === 'couplet') {
      readEl.textContent = 'Couplet';
    } else {
      const readMin = estimateReadTime(content);
      readEl.textContent = `~${readMin} min read`;
    }
  }
}

/**
 * Render Live Folio Preview tab inside Writing Studio
 */
function renderStudioPreview() {
  const previewContainer = document.getElementById('studioPreviewContent');
  if (!previewContainer) return;

  const type = document.getElementById('selectedWritingType')?.value || 'short_story';
  const rawTitle = document.getElementById('writeTitle')?.value.trim() || '';
  const title = rawTitle || (type === 'couplet' ? '' : 'Untitled Manuscript');
  const content = document.getElementById('writeContent')?.value.trim() || 'No manuscript text entered yet…';
  const line1 = document.getElementById('coupletLine1')?.value.trim() || 'First poetic line…';
  const line2 = document.getElementById('coupletLine2')?.value.trim() || 'Second poetic line…';
  const currentUser = getCurrentUser();
  const authorName = currentUser?.username || 'Writer';

  let genreBadge = '✦ Short Story';
  if (type === 'poetry') genreBadge = '🪶 Poetry & Verse';
  if (type === 'couplet') genreBadge = '✨ Two-Line Couplet';
  if (type === 'unfinished') genreBadge = '⏳ Unfinished Story • Open Invitation';

  let bodyHtml = '';
  if (type === 'couplet') {
    bodyHtml = `
      <div class="preview-couplet">
        <div class="preview-couplet-line preview-couplet-line-1">${escapeHtml(line1)}</div>
        <div class="preview-couplet-line preview-couplet-line-2">${escapeHtml(line2)}</div>
      </div>
    `;
  } else if (type === 'poetry') {
    const stanzas = content.split(/\n\s*\n/).filter(s => s.trim().length > 0);
    bodyHtml = `
      <div class="preview-verse">
        ${stanzas.map(st => `<div style="margin-bottom: 1.5rem;">${escapeHtml(st)}</div>`).join('')}
      </div>
    `;
  } else {
    const paragraphs = content.split(/\n\s*\n/).filter(p => p.trim().length > 0);
    bodyHtml = `
      <div class="preview-prose">
        ${paragraphs.map(p => `<p>${escapeHtml(p)}</p>`).join('')}
      </div>
    `;
  }

  const stoppingMarkerHtml = type === 'unfinished' ? `
    <div class="preview-stopping-marker">
      <span class="preview-stopping-rule"></span>
      <span class="preview-stopping-text">— The scene pauses here —</span>
      <span class="preview-stopping-rule"></span>
    </div>

    <div class="preview-continue-callout">
      <h4 style="font-family: var(--font-serif); font-size: 1.15rem; margin-bottom: 0.35rem;">What happens next?</h4>
      <p style="font-size: 0.85rem; color: var(--text-muted); margin-bottom: 0.75rem;">
        Fellow writers will be invited to pen independent continuations from this crossroads.
      </p>
      <button type="button" class="btn btn-primary btn-sm" disabled style="opacity: 0.75; cursor: default;">
        Continue this story ✍️ (Community Action)
      </button>
    </div>
  ` : '';

  const previewBadgeClass = type === 'unfinished'
    ? 'badge-unfinished'
    : (type === 'poetry' ? 'badge-poetry' : (type === 'couplet' ? 'badge-couplet' : 'badge-story'));

  previewContainer.innerHTML = `
    <div class="preview-cover-box">
      <span class="preview-genre-badge badge ${previewBadgeClass}">
        ${genreBadge}
      </span>
      ${title ? `<h2 class="preview-title">${escapeHtml(title)}</h2>` : ''}
      <div class="preview-author">
        <span>by</span>
        <strong>@${escapeHtml(authorName)}</strong>
      </div>
      <span class="preview-fleuron">❧</span>
    </div>

    ${bodyHtml}
    ${stoppingMarkerHtml}
  `;
}

/**
 * Shared deletion prompt and API invocation
 */
export async function executeManuscriptDeletion(id, kind, type, onSuccess = null) {
  const isUnfinished = kind === 'story' || type === 'unfinished';
  const label = isUnfinished
    ? 'unfinished story'
    : (type === 'poetry' ? 'poem' : (type === 'couplet' ? 'couplet' : 'short story'));

  const confirmed = confirm(
    `Are you sure you wish to permanently remove this ${label} from the library?\n\nThis action cannot be undone.`
  );
  if (!confirmed) return;

  try {
    let res;
    if (isUnfinished) {
      res = await API.deleteStory(id);
    } else {
      res = await API.deleteWriting(id);
    }

    if (res.success) {
      showToast(res.message || 'Manuscript removed from the library.', 'info');
      closeWritingStudio();

      if (typeof onSuccess === 'function') {
        onSuccess(res);
      } else if (typeof studioSuccessCallback === 'function') {
        studioSuccessCallback(res);
      } else {
        // Route back to appropriate shelf
        if (type === 'poetry') navigateTo('poetry');
        else if (type === 'couplet') navigateTo('couplets');
        else if (isUnfinished) navigateTo('unfinished');
        else navigateTo('prose');
      }
    } else {
      showToast(res.message || 'Could not delete manuscript.', 'error');
    }
  } catch (err) {
    console.error('Error deleting manuscript:', err);
    showToast('Failed to delete manuscript. Please check your connection.', 'error');
  }
}
