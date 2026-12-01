/**
 * Hash-based Client-Side Routing Foundation
 */

const routes = {};

export function registerRoute(hash, handler) {
  routes[hash] = handler;
}

export function initRouter() {
  window.addEventListener('hashchange', handleRoute);
  // Initial route handle
  handleRoute();
}

export function navigateTo(hash) {
  if (window.location.hash === `#${hash}`) {
    handleRoute();
  } else {
    window.location.hash = hash;
  }
}

export function switchView(viewId) {
  document.querySelectorAll('.app-view').forEach(view => {
    view.classList.remove('active');
  });
  const activeView = document.getElementById(viewId);
  if (activeView) {
    activeView.classList.add('active');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  if (viewId === 'readingView') {
    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    if (isDark) {
      document.body.classList.add('reader-night-active');
    }
  } else {
    document.body.classList.remove('reader-night-active');
  }
}

function handleRoute() {
  const rawHash = window.location.hash.slice(1) || 'home';
  const parts = rawHash.split('/');
  const baseRoute = parts[0];
  const param = parts[1];

  // Close mobile navigation drawer if open
  const navLinks = document.getElementById('navLinks');
  if (navLinks) navLinks.classList.remove('open');

  // Update active state in navbar
  document.querySelectorAll('.nav-item').forEach(el => {
    const route = el.dataset.route;
    if (route === baseRoute || (baseRoute === 'stories' && route === 'prose') || (baseRoute === 'prose' && route === 'stories')) {
      el.classList.add('active');
    } else {
      el.classList.remove('active');
    }
  });

  if (routes[baseRoute]) {
    routes[baseRoute](param, parts.slice(2));
  } else if (routes['home']) {
    routes['home']();
  }
}
