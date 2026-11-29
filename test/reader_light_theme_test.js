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

console.log('--- STARTING LIGHT / PAPER MODE AUDIT ---');

const dom = new JSDOM(indexHtml, {
  runScripts: 'dangerously',
  resources: 'usable',
  url: 'http://localhost:5000/#reading/1'
});

const { window } = dom;
const { document } = window;

const styleEl = document.createElement('style');
styleEl.textContent = fullCss;
document.head.appendChild(styleEl);

window.localStorage.setItem('ink_theme_preference', 'light');
document.documentElement.setAttribute('data-theme', 'light');

// In light mode:
document.body.classList.remove('reader-night-active');
const readingView = document.getElementById('readingView');
readingView.classList.add('active');

const readingPageContent = document.getElementById('readingPageContent');
readingPageContent.innerHTML = `
  <div class="reader-viewport book-theme-light" id="readerViewport">
    <nav class="reader-top-bar">
      <div class="reader-controls-cluster">
        <button id="readerThemeToggle" class="reader-btn">🌙 Night Mode</button>
      </div>
    </nav>
    <div class="book-reader density-standard book-font-times book-size-md">
      <article class="book-page" id="bookActivePage">
        <header id="bookPageHeader">
          <div class="book-cover-header">
            <h1 class="book-title">The Glass Key of Saint-Malo</h1>
          </div>
        </header>
        <main class="book-page-body">
          <div class="story-page-content page-first">
            <p>Low tide revealed what the granite ramparts of Saint-Malo had concealed.</p>
          </div>
        </main>
      </article>
    </div>
  </div>
`;

function getStyles(el) {
  return window.getComputedStyle(el);
}

const bodyStyle = getStyles(document.body);
console.log('Body background-color:', bodyStyle.backgroundColor);
console.log('Body background-image contains radial-gradient:', bodyStyle.backgroundImage.includes('radial-gradient'));

const topBarStyle = getStyles(document.querySelector('.reader-top-bar'));
console.log('Top bar background-color:', topBarStyle.backgroundColor);

const pageStyle = getStyles(document.querySelector('.book-page'));
console.log('Book page background-color:', pageStyle.backgroundColor);
console.log('Book page color:', pageStyle.color);

const themeToggle = document.getElementById('readerThemeToggle');
console.log('Reader theme toggle text:', themeToggle.textContent.trim());

if (pageStyle.backgroundColor.toLowerCase() === 'rgb(250, 246, 239)' || pageStyle.backgroundColor.toLowerCase() === '#faf6ef') {
  console.log(' PASS: Book page is warm paper (#FAF6EF) in Light Mode');
} else {
  console.warn(' FAIL: Book page background in Light Mode:', pageStyle.backgroundColor);
}

if (topBarStyle.backgroundColor.toLowerCase() === 'rgb(255, 255, 255)' || topBarStyle.backgroundColor.toLowerCase() === '#ffffff') {
  console.log(' PASS: Top bar is white (#FFFFFF) in Light Mode');
}

console.log('--- LIGHT MODE AUDIT COMPLETE ---');
