/**
 * Comprehensive Interactive UI Verification Test
 * Tests every navbar link, card click, button handler, theme toggle,
 * writing desk opening, auth modal, and reader controls without external dependencies.
 */
const fs = require('fs');
const path = require('path');

// 1. Minimal robust DOM Element simulation
class MockClassList {
  constructor(el) {
    this.el = el;
    this.classes = new Set();
  }
  add(...names) { names.forEach(n => this.classes.add(n)); }
  remove(...names) { names.forEach(n => this.classes.delete(n)); }
  contains(name) { return this.classes.has(name); }
  toggle(name) {
    if (this.classes.has(name)) this.classes.delete(name);
    else this.classes.add(name);
  }
}

class MockElement {
  constructor(tagName, id = '', className = '') {
    this.tagName = tagName.toUpperCase();
    this.id = id;
    this.className = className;
    this.classList = new MockClassList(this);
    if (className) {
      className.split(/\s+/).filter(Boolean).forEach(c => this.classList.add(c));
    }
    this.attributes = {};
    this.dataset = {};
    this.children = [];
    this.parentElement = null;
    this.listeners = {};
    this.style = {};
    this.value = '';
    this.innerHTMLText = '';
    this.textContentText = '';
  }

  get innerHTML() { return this.innerHTMLText; }
  set innerHTML(val) {
    this.innerHTMLText = val;
    this.children = [];
    // Parse child elements if any
    parseChildrenFromHtml(this, val);
  }

  get textContent() { return this.textContentText || this.innerHTMLText; }
  set textContent(val) {
    this.textContentText = val;
    this.innerHTMLText = val;
    this.children = [];
  }

  setAttribute(name, val) {
    this.attributes[name] = String(val);
    if (name.startsWith('data-')) {
      const camel = name.slice(5).replace(/-([a-z])/g, (_, g) => g.toUpperCase());
      this.dataset[camel] = String(val);
    }
    if (name === 'id') this.id = val;
    if (name === 'class') {
      this.className = val;
      this.classList = new MockClassList(this);
      val.split(/\s+/).filter(Boolean).forEach(c => this.classList.add(c));
    }
  }

  getAttribute(name) {
    return this.attributes[name] !== undefined ? this.attributes[name] : null;
  }

  removeAttribute(name) {
    delete this.attributes[name];
  }

  appendChild(child) {
    child.parentElement = this;
    this.children.push(child);
    return child;
  }

  remove() {
    if (this.parentElement) {
      const idx = this.parentElement.children.indexOf(this);
      if (idx !== -1) this.parentElement.children.splice(idx, 1);
      this.parentElement = null;
    }
  }

  addEventListener(event, handler) {
    if (!this.listeners[event]) this.listeners[event] = [];
    this.listeners[event].push(handler);
  }

  removeEventListener(event, handler) {
    if (this.listeners[event]) {
      this.listeners[event] = this.listeners[event].filter(h => h !== handler);
    }
  }

  dispatchEvent(event) {
    let curr = this;
    event.target = this;
    while (curr) {
      if (curr.listeners[event.type]) {
        for (const handler of curr.listeners[event.type]) {
          handler.call(curr, event);
          if (event._propagationStopped) return;
        }
      }
      curr = curr.parentElement;
    }
  }

  click() {
    const event = {
      type: 'click',
      target: this,
      defaultPrevented: false,
      _propagationStopped: false,
      preventDefault: function() { this.defaultPrevented = true; },
      stopPropagation: function() { this._propagationStopped = true; }
    };
    this.dispatchEvent(event);
  }

  closest(selector) {
    let curr = this;
    while (curr) {
      if (matchesSelector(curr, selector)) return curr;
      curr = curr.parentElement;
    }
    return null;
  }

  querySelector(selector) {
    return querySelectorInternal(this, selector);
  }

  querySelectorAll(selector) {
    const results = [];
    querySelectorAllInternal(this, selector, results);
    return results;
  }

  scrollIntoView() {
    this._scrolledIntoView = true;
  }

  focus() {
    this._focused = true;
  }

  reset() {
    this.querySelectorAll('input, textarea').forEach(inp => inp.value = '');
  }

  setRangeText(replacement, start, end, mode) {
    this.value = this.value.substring(0, start) + replacement + this.value.substring(end);
  }
}

function matchesSelector(el, selector) {
  if (!el || !el.tagName) return false;
  selector = selector.trim();

  // Comma separated selectors
  if (selector.includes(',')) {
    return selector.split(',').some(sub => matchesSelector(el, sub.trim()));
  }

  // Compound selectors like "button.author-pill" or ".nav-item a"
  if (selector.includes(' ')) {
    const parts = selector.split(/\s+/);
    if (!matchesSelector(el, parts[parts.length - 1])) return false;
    let curr = el.parentElement;
    for (let i = parts.length - 2; i >= 0; i--) {
      while (curr && !matchesSelector(curr, parts[i])) {
        curr = curr.parentElement;
      }
      if (!curr) return false;
      curr = curr.parentElement;
    }
    return true;
  }

  // Tag + attribute selector like a[href^="#"] or button[data-writer]
  const tagAttrMatch = selector.match(/^([a-zA-Z0-9\-]+)(\[[^\]]+\])$/);
  if (tagAttrMatch) {
    return el.tagName.toLowerCase() === tagAttrMatch[1].toLowerCase() && matchesSelector(el, tagAttrMatch[2]);
  }

  // Tag + class selector like button.author-pill or article.writing-card
  const tagClassMatch = selector.match(/^([a-zA-Z0-9\-]+)\.([a-zA-Z0-9\-_]+)$/);
  if (tagClassMatch) {
    return el.tagName.toLowerCase() === tagClassMatch[1].toLowerCase() && el.classList.contains(tagClassMatch[2]);
  }

  // ID selector
  if (selector.startsWith('#')) {
    return el.id === selector.slice(1);
  }

  // Class selector
  if (selector.startsWith('.')) {
    return el.classList.contains(selector.slice(1));
  }

  // Attribute selector [data-action="read-writing"] or [data-writer] or [href^="#"]
  if (selector.startsWith('[') && selector.endsWith(']')) {
    const inside = selector.slice(1, -1);
    if (inside.includes('^=')) {
      const [attr, val] = inside.split('^=').map(s => s.replace(/['"]/g, '').trim());
      const attrVal = el.getAttribute(attr);
      return attrVal !== null && attrVal.startsWith(val);
    }
    if (inside.includes('=')) {
      const [attr, val] = inside.split('=').map(s => s.replace(/['"]/g, '').trim());
      return el.getAttribute(attr) === val;
    }
    return el.getAttribute(inside) !== null;
  }

  // Tag name
  return el.tagName.toLowerCase() === selector.toLowerCase();
}

function querySelectorInternal(root, selector) {
  for (const child of root.children) {
    if (matchesSelector(child, selector)) return child;
    const found = querySelectorInternal(child, selector);
    if (found) return found;
  }
  return null;
}

function querySelectorAllInternal(root, selector, results) {
  for (const child of root.children) {
    if (matchesSelector(child, selector)) results.push(child);
    querySelectorAllInternal(child, selector, results);
  }
}

function parseChildrenFromHtml(parent, html) {
  // Regex tag parser for basic elements
  const tagRegex = /<([a-zA-Z0-9\-]+)([^>]*)>(?:([\s\S]*?)<\/\1>)?/g;
  let match;
  while ((match = tagRegex.exec(html)) !== null) {
    const tagName = match[1];
    const attrsStr = match[2];
    const inner = match[3] || '';

    const el = new MockElement(tagName);
    const attrRegex = /([a-zA-Z0-9\-]+)(?:=['"]([^'"]*)['"])?/g;
    let attrMatch;
    while ((attrMatch = attrRegex.exec(attrsStr)) !== null) {
      if (attrMatch[1]) {
        el.setAttribute(attrMatch[1], attrMatch[2] !== undefined ? attrMatch[2] : '');
      }
    }
    el.innerHTMLText = inner;
    parent.appendChild(el);
    if (inner && inner.includes('<')) {
      parseChildrenFromHtml(el, inner);
    }
  }
}

// 2. Build full Mock Document from index.html
const indexHtml = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');

const mockDocument = new MockElement('HTML');
mockDocument.documentElement = mockDocument;
mockDocument.documentElement.setAttribute('data-theme', 'light');

const mockBody = new MockElement('BODY');
mockDocument.appendChild(mockBody);
mockDocument.body = mockBody;

// Parse the entire index.html into our mockDocument
parseChildrenFromHtml(mockBody, indexHtml);

mockDocument.getElementById = function(id) {
  return querySelectorInternal(mockDocument, `#${id}`);
};

mockDocument.querySelectorAll = function(selector) {
  const results = [];
  querySelectorAllInternal(mockDocument, selector, results);
  return results;
};

mockDocument.querySelector = function(selector) {
  return querySelectorInternal(mockDocument, selector);
};

mockDocument.createElement = function(tagName) {
  return new MockElement(tagName);
};

const mockStorage = {};
const mockLocalStorage = {
  getItem: (k) => mockStorage[k] || null,
  setItem: (k, v) => { mockStorage[k] = String(v); },
  removeItem: (k) => { delete mockStorage[k]; },
  clear: () => { for (const k in mockStorage) delete mockStorage[k]; }
};

let currentHash = '#home';
const mockWindow = {
  location: {
    get hash() { return currentHash; },
    set hash(val) {
      currentHash = val.startsWith('#') ? val : `#${val}`;
      if (mockWindow._hashChangeHandler) {
        mockWindow._hashChangeHandler();
      }
    },
    href: 'http://localhost:5000/#home'
  },
  localStorage: mockLocalStorage,
  matchMedia: () => ({ matches: false }),
  addEventListener: (event, handler) => {
    if (event === 'hashchange') {
      mockWindow._hashChangeHandler = handler;
    }
    mockDocument.addEventListener(`window:${event}`, handler);
  },
  dispatchEvent: (event) => {
    mockDocument.dispatchEvent(event);
  },
  scrollTo: () => {}
};

// Intercept fetch to resolve relative URLs against running backend
const origFetch = global.fetch;
global.fetch = function(url, options) {
  if (typeof url === 'string' && url.startsWith('/')) {
    url = 'http://localhost:5000' + url;
  }
  return origFetch(url, options);
};

// Expose globals for module execution
global.window = mockWindow;
global.document = mockDocument;
global.localStorage = mockLocalStorage;
global.CustomEvent = function(type, detail) {
  return { type, detail, target: null };
};

// 3. Execution of tests
async function runTests() {
  console.log('===========================================================');
  console.log(' Starting Frontend Interactive UI Verification Suite ');
  console.log('===========================================================');

  let passed = 0;
  let failed = 0;

  function assert(condition, message) {
    if (condition) {
      console.log(`  ✓ PASS: ${message}`);
      passed++;
    } else {
      console.error(`  ✗ FAIL: ${message}`);
      failed++;
    }
  }

  // Load app.js and initialize everything via DOMContentLoaded
  await import('../public/js/app.js');
  mockDocument.dispatchEvent({ type: 'DOMContentLoaded', target: mockDocument });

  // A. Test Theme Switcher
  console.log('\n--- 1. Testing Theme Toggle Handlers ---');
  const themeToggle = mockDocument.getElementById('themeToggle');
  assert(themeToggle !== null, 'Theme toggle button exists in DOM');
  assert(mockDocument.documentElement.getAttribute('data-theme') === 'light', 'Initial data-theme is light');
  assert(themeToggle.innerHTML.includes('🌙'), 'Theme toggle icon displays moon 🌙 in light mode');

  themeToggle.click();
  assert(mockDocument.documentElement.getAttribute('data-theme') === 'dark', 'Clicking themeToggle switches data-theme to dark');
  assert(themeToggle.innerHTML.includes('☀️'), 'Theme toggle icon displays sun ☀️ in dark mode');
  assert(mockLocalStorage.getItem('ink_theme_preference') === 'dark', 'Preference saved in localStorage');

  themeToggle.click();
  assert(mockDocument.documentElement.getAttribute('data-theme') === 'light', 'Clicking themeToggle again restores light mode');
  assert(mockLocalStorage.getItem('ink_theme_preference') === 'light', 'Preference updated to light');

  // B. Test Router & Navigation Links
  console.log('\n--- 2. Testing Router Navigation & View Switching ---');
  const { navigateTo, switchView } = await import('../public/js/router.js');

  navigateTo('stories');
  assert(mockWindow.location.hash === '#stories', 'navigateTo("stories") sets window.location.hash = #stories');
  assert(mockDocument.getElementById('storiesView').classList.contains('active'), 'storiesView received .active class');
  assert(!mockDocument.getElementById('homeView').classList.contains('active'), 'homeView is no longer .active');

  navigateTo('poetry');
  assert(mockWindow.location.hash === '#poetry', 'navigateTo("poetry") sets window.location.hash = #poetry');
  assert(mockDocument.getElementById('poetryView').classList.contains('active'), 'poetryView received .active class');

  // C. Test Global Click Delegation (app.js setupGlobalActions)
  console.log('\n--- 3. Testing Global Click Handlers & Buttons ---');

  // Test Explore Hero Button
  const exploreHeroBtn = mockDocument.getElementById('exploreHeroBtn');
  assert(exploreHeroBtn !== null, '#exploreHeroBtn exists in Hero Section');
  exploreHeroBtn.click();
  assert(mockWindow.location.hash === '#stories', 'Clicking #exploreHeroBtn navigates to #stories');

  // Test Brand Link
  const brandLink = mockDocument.getElementById('brandLink');
  assert(brandLink !== null, '#brandLink exists in Navbar');
  brandLink.click();
  assert(mockWindow.location.hash === '#home', 'Clicking #brandLink navigates to #home');

  // Test Navbar Links (Home, Stories, Poetry, Unfinished, Discover)
  const navLinks = mockDocument.querySelectorAll('.nav-item a');
  assert(navLinks.length === 5, 'Found 5 primary navigation links in navbar');
  
  navLinks.forEach(link => {
    link.click();
    const targetHash = link.getAttribute('href').slice(1);
    assert(mockWindow.location.hash === `#${targetHash}`, `Navbar link "${link.textContent.trim()}" navigates to #${targetHash}`);
  });

  // Test Start Writing buttons
  console.log('\n--- 4. Testing Start Writing / Write Desk ---');
  const writeModal = mockDocument.getElementById('writeModal');
  const navWriteBtn = mockDocument.getElementById('navWriteBtn');
  const startWritingHeroBtn = mockDocument.getElementById('startWritingHeroBtn');
  const quickUnfinishedBtn = mockDocument.getElementById('newUnfinishedQuickBtn');
  const cancelBtn = mockDocument.getElementById('studioCancelBtn');

  assert(navWriteBtn !== null, '#navWriteBtn exists in Navbar');
  assert(startWritingHeroBtn !== null, '#startWritingHeroBtn exists in Hero');
  assert(quickUnfinishedBtn !== null, '#newUnfinishedQuickBtn exists in Unfinished section');

  // Authenticate a real test user via API
  const authModule = await import('../public/js/auth.js');
  const { API } = await import('../public/js/api.js');
  const testUsername = `writer_test_${Date.now()}`;
  const regRes = await API.register(testUsername, `${testUsername}@example.com`, 'Password123!');
  if (regRes.token) {
    mockLocalStorage.setItem('token', regRes.token);
    await authModule.initAuth();
  }

  // Click nav write button
  navWriteBtn.click();
  assert(writeModal.classList.contains('open'), 'Clicking #navWriteBtn opens Folio Writing Desk modal');

  // Close with cancel
  cancelBtn.click();
  assert(!writeModal.classList.contains('open'), 'Clicking Cancel closes Folio Writing Desk modal');

  // Click hero write button
  startWritingHeroBtn.click();
  assert(writeModal.classList.contains('open'), 'Clicking #startWritingHeroBtn opens Folio Writing Desk modal');
  cancelBtn.click();

  // Click quick start unfinished story button
  quickUnfinishedBtn.click();
  assert(writeModal.classList.contains('open'), 'Clicking #newUnfinishedQuickBtn opens Folio Writing Desk modal');
  assert(mockDocument.getElementById('selectedWritingType').value === 'unfinished', 'Writing desk type is pre-set to "unfinished"');
  cancelBtn.click();

  // Test Writing Form Type Selector Pills
  navWriteBtn.click();
  const pillPoetry = mockDocument.getElementById('pillPoetry');
  const pillShortStory = mockDocument.getElementById('pillShortStory');
  const pillUnfinished = mockDocument.getElementById('pillUnfinished');

  pillPoetry.click();
  assert(mockDocument.getElementById('selectedWritingType').value === 'poetry', 'Poetry pill sets selectedWritingType to poetry');
  assert(mockDocument.getElementById('guidancePoetry').style.display !== 'none', 'Poetry guidance banner is visible');

  pillShortStory.click();
  assert(mockDocument.getElementById('selectedWritingType').value === 'short_story', 'Short story pill sets selectedWritingType to short_story');
  assert(mockDocument.getElementById('guidanceStory').style.display !== 'none', 'Story guidance banner is visible');

  // Test Typographical Tools
  const emDashBtn = mockDocument.querySelector('[data-insert="—"]');
  const writeTextarea = mockDocument.getElementById('writeContent');
  assert(emDashBtn !== null, 'Typographical em-dash tool exists');
  writeTextarea.value = 'Chapter 1 ';
  writeTextarea.selectionStart = 10;
  writeTextarea.selectionEnd = 10;
  emDashBtn.click();
  assert(writeTextarea.value.includes('—'), 'Clicking em-dash tool inserts em-dash (—) into text');

  // Test Folio Preview Tab
  const tabPreview = mockDocument.getElementById('tabPreviewBtn');
  const tabWrite = mockDocument.getElementById('tabWriteBtn');
  tabPreview.click();
  assert(mockDocument.getElementById('studioPreviewPane').style.display !== 'none', 'Preview tab reveals studioPreviewPane');
  tabWrite.click();
  assert(mockDocument.getElementById('studioWritePane').style.display !== 'none', 'Write tab reveals studioWritePane');

  cancelBtn.click();

  // D. Test Auth Navbar & Auth Modal
  console.log('\n--- 5. Testing Sign In / Register Controls ---');
  mockLocalStorage.removeItem('token');
  await authModule.initAuth();
  authModule.renderAuthNavbar();

  const signInBtn = mockDocument.getElementById('signInBtn');
  const registerNavBtn = mockDocument.getElementById('registerNavBtn');
  const authModal = mockDocument.getElementById('authModal');
  const authSwitchLink = mockDocument.getElementById('authSwitchLink');
  assert(signInBtn !== null, 'Sign In navbar button exists');
  assert(registerNavBtn !== null, 'Register navbar button exists');

  // Click Sign In
  signInBtn.click();
  assert(authModal.classList.contains('open'), 'Clicking #signInBtn opens auth modal');
  assert(authModal.dataset.mode === 'login', 'Auth modal opens in "login" mode');

  // Switch to Register
  authSwitchLink.click();
  assert(authModal.dataset.mode === 'register', 'Clicking switch link changes mode to "register"');
  assert(mockDocument.getElementById('authEmailGroup').style.display === 'block', 'Email field visible in register mode');

  // Switch back to Login
  authSwitchLink.click();
  assert(authModal.dataset.mode === 'login', 'Clicking switch link again reverts mode to "login"');
  assert(mockDocument.getElementById('authEmailGroup').style.display === 'none', 'Email field hidden in login mode');

  // Close modal
  authModal.querySelector('.modal-close-btn').click();
  assert(!authModal.classList.contains('open'), 'Close button closes auth modal');

  // Click Register navbar button
  registerNavBtn.click();
  assert(authModal.classList.contains('open'), 'Clicking #registerNavBtn opens auth modal');
  assert(authModal.dataset.mode === 'register', 'Opened directly in "register" mode');
  authModal.querySelector('.modal-close-btn').click();

  // E. Test Card Click Action Handlers
  console.log('\n--- 6. Testing Story & Poetry Card Navigation ---');
  const components = await import('../public/js/components.js');

  // Render mock Short Story card
  const mockStory = {
    id: 42,
    title: 'The Clockmaker at Dusk',
    content: 'Seconds ticked like falling rain upon the copper workbench.',
    author_username: 'arthur_pendleton',
    created_at: new Date().toISOString()
  };
  const storyCardHtml = components.renderShortStoryCard(mockStory);
  const storiesContainer = mockDocument.getElementById('shortStoriesList');
  storiesContainer.innerHTML = storyCardHtml;

  // Click "Read Story →" button
  const readBtn = storiesContainer.querySelector('[data-action="read-writing"]');
  assert(readBtn !== null, 'Read Story button rendered on card');
  readBtn.click();
  assert(mockWindow.location.hash === '#reading/42', 'Clicking Read Story button navigates to #reading/42');

  // Click author pill
  const authorPill = storiesContainer.querySelector('[data-writer]');
  assert(authorPill !== null, 'Author pill rendered on card');
  authorPill.click();
  assert(mockWindow.location.hash === '#writer/arthur_pendleton', 'Clicking author pill navigates to #writer/arthur_pendleton');

  // Render mock Poetry card
  const mockPoem = {
    id: 88,
    title: 'Lanterns on the Mist',
    content: 'A solitary lantern burns,\nThrough the damp autumn leaves.',
    author_username: 'poet_beatrice',
    created_at: new Date().toISOString()
  };
  const poetryContainer = mockDocument.getElementById('poetryList');
  poetryContainer.innerHTML = components.renderPoetryCard(mockPoem);

  const readPoemBtn = poetryContainer.querySelector('[data-action="read-writing"]');
  assert(readPoemBtn !== null, 'Read Poem button rendered on poetry card');
  readPoemBtn.click();
  assert(mockWindow.location.hash === '#reading/88', 'Clicking Read Poem button navigates to #reading/88');

  // Render mock Unfinished Story card
  const mockUnfinished = {
    id: 99,
    title: 'The Silent Compass',
    content: 'The needle spun wildly, pointing toward neither North nor South.',
    author_username: 'captain_clara',
    endings_count: 3,
    created_at: new Date().toISOString()
  };
  const unfinishedContainer = mockDocument.getElementById('unfinishedStoriesList');
  unfinishedContainer.innerHTML = components.renderUnfinishedCard(mockUnfinished);

  const continueStoryBtn = unfinishedContainer.querySelector('[data-action="read-story"]');
  assert(continueStoryBtn !== null, 'Continue Story button rendered on unfinished card');
  continueStoryBtn.click();
  assert(mockWindow.location.hash === '#story/99', 'Clicking Continue Story button navigates to #story/99');

  // Test Card Body Click (fallback on card background)
  const dedicatedCardHtml = components.renderDedicatedStoryCard({
    id: 120,
    title: 'The Library of Shadows',
    content: 'Books whispering in forgotten alcoves.',
    author_username: 'scholar_elena',
    created_at: new Date().toISOString()
  });
  const allStoriesGrid = mockDocument.getElementById('allStoriesGrid');
  allStoriesGrid.innerHTML = dedicatedCardHtml;
  const dedicatedCard = allStoriesGrid.querySelector('.story-card-dedicated');
  assert(dedicatedCard !== null, 'Dedicated story card rendered');
  dedicatedCard.click();
  assert(mockWindow.location.hash === '#reading/120', 'Clicking anywhere on story card navigates to #reading/120');

  // F. Test Mobile Navigation Drawer
  console.log('\n--- 7. Testing Mobile Menu Drawer ---');
  const mobileMenuBtn = mockDocument.getElementById('mobileMenuBtn');
  const navLinksContainer = mockDocument.getElementById('navLinks');
  assert(mobileMenuBtn !== null, 'Mobile menu toggle button exists');
  
  mobileMenuBtn.click();
  assert(navLinksContainer.classList.contains('open'), 'Clicking mobileMenuBtn opens nav-links drawer (.open)');

  mobileMenuBtn.click();
  assert(!navLinksContainer.classList.contains('open'), 'Clicking mobileMenuBtn again closes drawer');

  console.log('\n===========================================================');
  console.log(` Interactive UI Test Results: ${passed} passed, ${failed} failed.`);
  console.log('===========================================================');

  if (failed > 0) process.exit(1);
  else process.exit(0);
}

runTests().catch(err => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
