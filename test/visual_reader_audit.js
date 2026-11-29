const { JSDOM } = require('jsdom');
const fs = require('fs');
const path = require('path');

const indexHtml = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');
const cssFiles = [
  'variables.css',
  'base.css',
  'navbar.css',
  'cards.css',
  'views.css',
  'reader.css'
];

let fullCss = '';
cssFiles.forEach(f => {
  fullCss += fs.readFileSync(path.join(__dirname, '../public/css', f), 'utf8') + '\n';
});

console.log('--- STARTING COMPREHENSIVE DARK THEME AUDIT ---');

const dom = new JSDOM(indexHtml, {
  runScripts: 'dangerously',
  resources: 'usable',
  url: 'http://localhost:5000/#reading/1'
});

const { window } = dom;
const { document } = window;

// Inject CSS
const styleEl = document.createElement('style');
styleEl.textContent = fullCss;
document.head.appendChild(styleEl);

// Mock API & storage
window.localStorage.setItem('ink_theme_preference', 'dark');
window.localStorage.setItem('folio_reader_settings', JSON.stringify({
  theme: 'dark',
  fontFamily: 'times',
  fontSize: 'md',
  density: 'standard',
  soundEnabled: false
}));

document.documentElement.setAttribute('data-theme', 'dark');

console.log('1. Testing Outer Page and Reading Container:');
// Simulate activating readingView in Dark Mode
document.body.classList.add('reader-night-active');
const readingView = document.getElementById('readingView');
readingView.classList.add('active', 'reading-view-dark');

// Build simulated reader HTML inside readingPageContent
const readingPageContent = document.getElementById('readingPageContent');
readingPageContent.innerHTML = `
  <div class="reader-viewport book-theme-dark" id="readerViewport">
    <nav class="reader-top-bar" aria-label="Reading Controls">
      <a href="#stories" class="reader-shelf-link" id="readerBackLink">
        <span>← Back to Short Stories</span>
      </a>
      <div class="reader-controls-cluster">
        <select id="readerFontSelect" class="reader-select">
          <option value="times" selected>Times New Roman</option>
        </select>
        <button id="readerFontDown" class="reader-btn">A-</button>
        <button id="readerFontUp" class="reader-btn">A+</button>
        <div class="reader-divider-vert"></div>
        <select id="readerDensitySelect" class="reader-select">
          <option value="standard" selected>Standard</option>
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
            <span class="book-genre-badge badge-unfinished">✨ Unfinished Story • Awaiting Continuations</span>
            <h1 class="book-title">The Glass Key of Saint-Malo</h1>
            <div class="book-author-line">
              <span class="book-author-label">Original writer:</span>
              <button class="book-author-btn">
                <span class="book-author-avatar">J</span>
                <span>@jacques</span>
              </button>
              <span class="book-meta-details">• Oct 4, 2026</span>
              <span class="book-meta-details">• ☕ 4 min read</span>
              <span class="book-meta-details book-continuation-count">• 🔮 2 continuations</span>
            </div>
            <span class="book-fleuron">❧</span>
          </div>
        </header>
        <main class="book-page-body" id="bookPageBody">
          <div class="story-page-content page-first">
            <p>Low tide revealed what the granite ramparts of Saint-Malo had concealed for three centuries.</p>
            <div class="unfinished-stopping-marker">
              <span class="stopping-rule"></span>
              <span class="stopping-text">— The story ends here —</span>
              <span class="stopping-rule"></span>
            </div>
            <div class="continuation-callout">
              <h3 class="continuation-question">What happens next?</h3>
              <p class="continuation-prompt">The original writer paused their quill here...</p>
              <button class="btn btn-primary continuation-cta-btn">Continue this story ✍️</button>
            </div>
          </div>
        </main>
        <footer class="book-page-footer">
          <div class="book-progress-track"><div class="book-progress-bar" style="width: 50%;"></div></div>
          <div class="book-page-number">— Page 1 of 2 —</div>
        </footer>
      </article>
      <button class="book-turn-arrow next-arrow" id="bookSideNextBtn">›</button>
    </div>
    <div class="reader-bottom-nav">
      <button class="book-nav-btn" id="bookBottomPrevBtn"><span>‹ Previous Page</span></button>
      <div class="reader-progress-label">Page 1 of 2 • 50% completed</div>
      <button class="book-nav-btn" id="bookBottomNextBtn"><span>Next Page ›</span></button>
    </div>
    <div class="continuation-editor-card" id="continuationEditorSection">
      <h3 class="continuation-editor-title">✍️ Pen Your Continuation</h3>
      <p class="continuation-editor-subtitle">Weave your continuation...</p>
      <textarea class="continuation-textarea" placeholder="Pick up the quill..."></textarea>
    </div>
    <section class="continuations-section" id="continuationsSection">
      <div class="continuations-header-bar">
        <h2 class="continuations-heading">🔮 Possible Futures & Continuations (1)</h2>
        <p class="continuations-subheading">Independent continuations woven by fellow writers.</p>
      </div>
      <div class="continuations-list">
        <article class="continuation-card">
          <div class="continuation-card-header">
            <div class="continuation-attribution-bar">
              <div class="attr-unit">
                <span class="attr-tag">Original writer:</span>
                <span class="author-pill"><span class="author-avatar">J</span>@jacques</span>
              </div>
              <span class="attr-divider-arrow">→</span>
              <div class="attr-unit">
                <span class="attr-tag">Continued by:</span>
                <span class="author-pill author-pill-continued"><span class="author-avatar">M</span>@maya</span>
              </div>
            </div>
            <span class="continuation-badge-pill">🔮 Possible Future #1</span>
          </div>
          <div class="continuation-body-text">The cavern was lined with phosphorescent algae...</div>
          <div class="continuation-footer-bar"><span>Penned on Oct 4, 2026</span></div>
        </article>
      </div>
    </section>
  </div>
`;

// Helper to get computed style
function getStyles(el) {
  return window.getComputedStyle(el);
}

// 1. Verify Outer Page
const bodyStyle = getStyles(document.body);
console.log('Body classes:', document.body.className);
console.log('Body background-color:', bodyStyle.backgroundColor);
console.log('Body background-image:', bodyStyle.backgroundImage);

if (bodyStyle.backgroundColor.toLowerCase().includes('18, 16, 14') || bodyStyle.backgroundColor.toLowerCase() === 'rgb(18, 16, 14)' || bodyStyle.backgroundColor.toLowerCase() === '#12100e') {
  console.log(' PASS: Outer page background is deep charcoal (#12100E)');
} else {
  console.warn(' FAIL: Outer page background color mismatch:', bodyStyle.backgroundColor);
}

if (bodyStyle.backgroundImage === 'none' || bodyStyle.backgroundImage === '') {
  console.log(' PASS: Light dotted/cream background successfully removed (none)');
} else {
  console.warn(' FAIL: Dotted background still present:', bodyStyle.backgroundImage);
}

// 2. Verify Reading Controls
const topBar = document.querySelector('.reader-top-bar');
const topBarStyle = getStyles(topBar);
console.log('\n2. Testing Reading Controls Toolbar:');
console.log('Top bar background-color:', topBarStyle.backgroundColor);
console.log('Top bar border-color:', topBarStyle.borderColor);

const readerBtn = document.querySelector('.reader-btn');
const readerBtnStyle = getStyles(readerBtn);
console.log('Reader button background-color:', readerBtnStyle.backgroundColor);
console.log('Reader button color:', readerBtnStyle.color);
console.log('Reader button border-color:', readerBtnStyle.borderColor);

const readerSelect = document.querySelector('.reader-select');
const readerSelectStyle = getStyles(readerSelect);
console.log('Reader select background-color:', readerSelectStyle.backgroundColor);
console.log('Reader select color:', readerSelectStyle.color);

const readerDivider = document.querySelector('.reader-divider-vert');
const readerDividerStyle = getStyles(readerDivider);
console.log('Reader divider background-color:', readerDividerStyle.backgroundColor);

const themeToggle = document.getElementById('readerThemeToggle');
console.log('Paper mode toggle text:', themeToggle.textContent.trim());

// 3. Verify Book / Page
const bookPage = document.querySelector('.book-page');
const bookPageStyle = getStyles(bookPage);
console.log('\n3. Testing Book / Page Container:');
console.log('Book page background-color:', bookPageStyle.backgroundColor);
console.log('Book page color:', bookPageStyle.color);
console.log('Book page border-color:', bookPageStyle.borderColor);

const bookTitle = document.querySelector('.book-title');
const bookTitleStyle = getStyles(bookTitle);
console.log('Book title color:', bookTitleStyle.color);

const authorLabel = document.querySelector('.book-author-label');
const authorLabelStyle = getStyles(authorLabel);
console.log('Author label color:', authorLabelStyle.color);

const authorBtn = document.querySelector('.book-author-btn');
const authorBtnStyle = getStyles(authorBtn);
console.log('Author btn color:', authorBtnStyle.color);

const metaDetails = document.querySelector('.book-meta-details');
const metaDetailsStyle = getStyles(metaDetails);
console.log('Meta details color:', metaDetailsStyle.color);

const countDetails = document.querySelector('.book-continuation-count');
const countDetailsStyle = getStyles(countDetails);
console.log('Continuation count color:', countDetailsStyle.color);

const pBody = document.querySelector('.story-page-content p');
const pBodyStyle = getStyles(pBody);
console.log('Body paragraph color:', pBodyStyle.color);

// 4. Verify Turn Arrows & Bottom Nav
const turnArrow = document.querySelector('.book-turn-arrow');
const turnArrowStyle = getStyles(turnArrow);
console.log('\n4. Testing Controls & Page Turn Arrows:');
console.log('Turn arrow background-color:', turnArrowStyle.backgroundColor);
console.log('Turn arrow color:', turnArrowStyle.color);

const navBtn = document.querySelector('.book-nav-btn');
const navBtnStyle = getStyles(navBtn);
console.log('Nav button background-color:', navBtnStyle.backgroundColor);
console.log('Nav button color:', navBtnStyle.color);

// 5. Verify Continuations Section & Editor
const contCard = document.querySelector('.continuation-card');
const contCardStyle = getStyles(contCard);
console.log('\n5. Testing Continuations Section:');
console.log('Continuation card background-color:', contCardStyle.backgroundColor);
console.log('Continuation card border-color:', contCardStyle.borderColor);

const authorPillContinued = document.querySelector('.author-pill-continued');
const authorPillContinuedStyle = getStyles(authorPillContinued);
console.log('Author pill continued background-color:', authorPillContinuedStyle.backgroundColor);
console.log('Author pill continued color:', authorPillContinuedStyle.color);

const contEditor = document.querySelector('.continuation-editor-card');
const contEditorStyle = getStyles(contEditor);
console.log('Continuation editor background-color:', contEditorStyle.backgroundColor);

const contTextarea = document.querySelector('.continuation-textarea');
const contTextareaStyle = getStyles(contTextarea);
console.log('Continuation textarea background-color:', contTextareaStyle.backgroundColor);
console.log('Continuation textarea color:', contTextareaStyle.color);

console.log('\n--- AUDIT COMPLETE ---');
