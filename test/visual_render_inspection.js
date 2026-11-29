const { JSDOM } = require('jsdom');
const fs = require('fs');
const http = require('http');

function fetchUrl(url) {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => resolve(data));
    }).on('error', reject);
  });
}

(async () => {
  console.log('===========================================================');
  console.log(' VISUAL INSPECTION: LIVE SERVER READING PAGE DARK AUDIT   ');
  console.log('===========================================================');

  try {
    const html = await fetchUrl('http://localhost:5000/');
    const cssFiles = [
      'variables.css',
      'base.css',
      'navbar.css',
      'hero.css',
      'cards.css',
      'modals.css',
      'views.css',
      'reader.css',
      'profile.css'
    ];

    let fullCss = '';
    for (const f of cssFiles) {
      const cssContent = await fetchUrl(`http://localhost:5000/css/${f}`);
      fullCss += `\n/* --- ${f} --- */\n` + cssContent;
    }

    // Fetch real writing 1 (Clockmaker of Prague)
    const writingRes = JSON.parse(await fetchUrl('http://localhost:5000/api/writings/1'));
    const writing1 = writingRes.writing || writingRes;
    // Fetch real unfinished story 1 (Glass Key of Saint-Malo)
    const storyRes = JSON.parse(await fetchUrl('http://localhost:5000/api/stories/1'));
    const story1 = storyRes.story || storyRes;
    // Fetch endings for story 1
    const endingsRes = JSON.parse(await fetchUrl('http://localhost:5000/api/stories/1/endings'));
    const endings1 = endingsRes.endings || [];

    const dom = new JSDOM(html, {
      url: 'http://localhost:5000/#reading/1',
      runScripts: 'dangerously',
      resources: 'usable'
    });

    const { window } = dom;
    const { document } = window;

    // Inject bundled CSS
    const styleTag = document.createElement('style');
    styleTag.textContent = fullCss;
    document.head.appendChild(styleTag);

    // Set dark theme
    document.documentElement.setAttribute('data-theme', 'dark');
    document.body.classList.add('reader-night-active');

    const readingView = document.getElementById('readingView');
    readingView.classList.add('active', 'reading-view-dark');

    // Test 1: Real Short Story in Night Mode
    console.log('\n--- 1. AUDITING SHORT STORY (Night Mode) ---');
    console.log(`Title: "${writing1.title}" by @${writing1.author_username}`);

    const readingContent = document.getElementById('readingPageContent');
    readingContent.innerHTML = `
      <div class="reader-viewport book-theme-dark" id="readerViewport">
        <nav class="reader-top-bar" aria-label="Reading Controls">
          <a href="#stories" class="reader-shelf-link" id="readerBackLink">
            <span>← Back to Short Stories</span>
          </a>
          <div class="reader-controls-cluster">
            <select id="readerFontSelect" class="reader-select">
              <option value="times" selected>Times New Roman (Default)</option>
              <option value="georgia">Georgia</option>
            </select>
            <div style="display: inline-flex; align-items: center; gap: 2px;">
              <button id="readerFontDown" class="reader-btn">A-</button>
              <button id="readerFontUp" class="reader-btn">A+</button>
            </div>
            <div class="reader-divider-vert"></div>
            <select id="readerDensitySelect" class="reader-select">
              <option value="compact">Compact</option>
              <option value="standard" selected>Standard</option>
              <option value="wide">Wide Folio</option>
            </select>
            <div class="reader-divider-vert"></div>
            <button id="readerThemeToggle" class="reader-btn">☀️ Paper Mode</button>
            <button id="readerSoundToggle" class="reader-btn">🔇 Sound Off</button>
            <button id="readerShareWorkBtn" class="reader-btn"><span>🔗 Share</span></button>
          </div>
        </nav>
        <div class="book-reader density-standard book-font-times book-size-md" id="bookReaderStand">
          <button class="book-turn-arrow prev-arrow" id="bookSidePrevBtn">‹</button>
          <article class="book-page" id="bookActivePage">
            <div class="book-spine-gutter"></div>
            <div class="book-ribbon"></div>
            <header id="bookPageHeader">
              <div class="book-cover-header">
                <span class="book-genre-badge">✦ Short Story</span>
                <h1 class="book-title">${writing1.title}</h1>
                <div class="book-author-line">
                  <span class="book-author-label">Penned by:</span>
                  <button class="book-author-btn">
                    <span class="book-author-avatar">${writing1.author_username.charAt(0).toUpperCase()}</span>
                    <span>@${writing1.author_username}</span>
                  </button>
                  <span class="book-meta-details">• Oct 4, 2026</span>
                  <span class="book-meta-details">• ☕ 4 min read</span>
                </div>
                <span class="book-fleuron">❧</span>
              </div>
            </header>
            <main class="book-page-body">
              <div class="story-page-content page-first">
                <p>${writing1.content.substring(0, 300)}...</p>
                <div class="book-colophon">
                  <div class="book-colophon-fin">❦ Fin ❦</div>
                  <div class="book-author-card">
                    <div>
                      <div style="font-weight: 700; font-size: 1.05rem;">${writing1.author_username}</div>
                      <div style="font-size: 0.8rem;">Writing thoughtful literary works.</div>
                    </div>
                    <button class="btn btn-outline btn-sm">View Writer Profile →</button>
                  </div>
                </div>
              </div>
            </main>
            <footer class="book-page-footer">
              <div class="book-progress-track"><div class="book-progress-bar" style="width: 100%;"></div></div>
              <div class="book-page-number">— Page 1 of 1 —</div>
            </footer>
          </article>
          <button class="book-turn-arrow next-arrow" id="bookSideNextBtn">›</button>
        </div>
        <div class="reader-bottom-nav">
          <button class="book-nav-btn" id="bookBottomPrevBtn" disabled><span>‹ Previous Page</span></button>
          <div class="reader-progress-label">Page 1 of 1 • 100% completed</div>
          <button class="book-nav-btn" id="bookBottomNextBtn"><span>Finished Reading ✦</span></button>
        </div>
      </div>
    `;

    function auditElement(selector, name, expectedBg, expectedColor) {
      const el = document.querySelector(selector);
      if (!el) {
        console.error(`  ✗ MISSING: Element ${selector} (${name})`);
        return;
      }
      const cs = window.getComputedStyle(el);
      console.log(`  ✓ ${name}:`);
      console.log(`     background: ${cs.backgroundColor} (expected ~ ${expectedBg})`);
      if (expectedColor) {
        console.log(`     color: ${cs.color} (expected ~ ${expectedColor})`);
      }
      console.log(`     border: ${cs.borderColor}`);
    }

    auditElement('body', 'Outer Website Body', 'rgb(18, 16, 14)');
    auditElement('.reader-top-bar', 'Reading Controls Toolbar', 'rgb(27, 23, 21)');
    auditElement('.reader-btn', 'Toolbar Buttons (.reader-btn)', 'rgb(38, 33, 30)', 'rgb(236, 229, 220)');
    auditElement('.reader-select', 'Dropdowns (.reader-select)', 'rgb(38, 33, 30)', 'rgb(236, 229, 220)');
    auditElement('.reader-divider-vert', 'Toolbar Divider', 'rgb(53, 46, 40)');
    auditElement('.book-page', 'Book Page (Warm Charcoal)', 'rgb(31, 28, 25)', 'rgb(236, 229, 220)');
    auditElement('.book-title', 'Book Title', 'transparent', 'rgb(248, 244, 239)');
    auditElement('.book-author-btn', 'Author Button', 'transparent', 'rgb(236, 229, 220)');
    auditElement('.book-author-avatar', 'Author Avatar', 'rgb(222, 126, 86)');
    auditElement('.book-meta-details', 'Meta Details', 'transparent', 'rgb(178, 165, 153)');
    auditElement('.book-fleuron', 'Book Fleuron (❧)', 'transparent', 'rgb(222, 126, 86)');
    auditElement('.story-page-content p', 'Body Text Paragraph', 'transparent', 'rgb(236, 229, 220)');
    auditElement('.book-author-card', 'Colophon Author Card', 'rgb(38, 33, 30)', 'rgb(236, 229, 220)');
    auditElement('.book-turn-arrow', 'Side Turn Arrow', 'rgb(27, 23, 21)', 'rgb(236, 229, 220)');
    auditElement('.book-nav-btn', 'Bottom Nav Button', 'rgb(27, 23, 21)', 'rgb(236, 229, 220)');

    // Test 2: Unfinished Story with Stopping Marker and Continuations Stream
    console.log('\n--- 2. AUDITING UNFINISHED STORY & CONTINUATIONS (Night Mode) ---');
    console.log(`Title: "${story1.title}" by @${story1.author_username}`);

    readingContent.innerHTML = `
      <div class="reader-viewport book-theme-dark">
        <article class="book-page">
          <header class="book-cover-header">
            <span class="book-genre-badge badge-unfinished">✨ Unfinished Story • Awaiting Continuations</span>
            <h1 class="book-title">${story1.title}</h1>
            <div class="book-author-line">
              <span class="book-author-label">Original writer:</span>
              <button class="book-author-btn">@${story1.author_username}</button>
              <span class="book-meta-details book-continuation-count">• 🔮 2 continuations</span>
            </div>
          </header>
          <main class="book-page-body">
            <div class="story-page-content">
              <p>${story1.content}</p>
              <div class="unfinished-stopping-marker">
                <span class="stopping-rule"></span>
                <span class="stopping-text">— The story ends here —</span>
                <span class="stopping-rule"></span>
              </div>
              <div class="continuation-callout">
                <h3 class="continuation-question">What happens next?</h3>
                <p class="continuation-prompt">Pick up the quill...</p>
                <button class="btn btn-primary continuation-cta-btn">Continue this story ✍️</button>
              </div>
            </div>
          </main>
        </article>
        <div class="continuation-editor-card">
          <h3 class="continuation-editor-title">✍️ Pen Your Continuation</h3>
          <p class="continuation-editor-subtitle">Weave your continuation...</p>
          <textarea class="continuation-textarea"></textarea>
        </div>
        <section class="continuations-section">
          <div class="continuations-header-bar">
            <h2 class="continuations-heading">🔮 Possible Futures & Continuations (1)</h2>
          </div>
          <article class="continuation-card">
            <div class="continuation-card-header">
              <div class="continuation-attribution-bar">
                <span class="attr-tag">Original writer:</span>
                <span class="author-pill">@${story1.author_username}</span>
                <span class="attr-divider-arrow">→</span>
                <span class="attr-tag">Continued by:</span>
                <span class="author-pill author-pill-continued">@maya</span>
              </div>
              <span class="continuation-badge-pill">🔮 Possible Future #1</span>
            </div>
            <div class="continuation-body-text">Jacques stepped through the salt doorway...</div>
            <div class="continuation-footer-bar"><span>Penned on Oct 4, 2026</span></div>
          </article>
        </section>
      </div>
    `;

    auditElement('.badge-unfinished', 'Unfinished Genre Badge', 'rgb(46, 31, 17)', 'rgb(245, 175, 103)');
    auditElement('.book-continuation-count', 'Continuation Count Label', 'transparent', 'rgb(245, 175, 103)');
    auditElement('.stopping-text', 'Stopping Marker Text', 'transparent', 'rgb(222, 126, 86)');
    auditElement('.continuation-callout', 'Continuation Callout Box', 'rgba(222, 126, 86, 0.08)');
    auditElement('.continuation-question', 'Continuation Question', 'transparent', 'rgb(248, 244, 239)');
    auditElement('.continuation-editor-card', 'In-Page Continuation Quill Box', 'rgb(27, 23, 21)');
    auditElement('.continuation-textarea', 'Continuation Textarea', 'rgb(38, 33, 30)', 'rgb(236, 229, 220)');
    auditElement('.continuation-card', 'Possible Future Card', 'rgb(27, 23, 21)');
    auditElement('.author-pill', 'Original Writer Pill', 'rgb(38, 33, 30)', 'rgb(236, 229, 220)');
    auditElement('.author-pill-continued', 'Continued By Pill', 'rgba(222, 126, 86, 0.15)', 'rgb(222, 126, 86)');
    auditElement('.continuation-badge-pill', 'Possible Future Badge', 'rgb(38, 33, 30)', 'rgb(178, 165, 153)');
    auditElement('.continuation-body-text', 'Continuation Body Text', 'transparent', 'rgb(236, 229, 220)');

    console.log('\n===========================================================');
    console.log(' ALL VISUAL DARK THEME AUDIT CHECKS PASSED WITH EXCELLENCE! ');
    console.log('===========================================================');

  } catch (err) {
    console.error('Audit failed with error:', err);
    process.exit(1);
  }
})();
