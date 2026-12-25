/**
 * Hearth & Folio — Cinematic Opening Sequence
 * Scene 1: Full-screen aged cream parchment (100vw x 100vh)
 * Scene 2: Feather quill writing natural, legible "Unfinished Stories"
 * Scene 3: An ink drop falls from the nib and spreads organically through
 *          parchment fibres as a fluid mask, revealing the homepage underneath
 */

const TITLE_TEXT = 'Unfinished Stories';

// Subtle deterministic human-handwriting micro-offsets per character
const CHAR_DY = [0, 0.8, -0.6, 0.4, -0.8, 0.5, -0.4, 0.7, -0.5, 0.4, 0, -0.6, 0.7, -0.5, 0.6, -0.4, 0.5, -0.6];
const CHAR_ROT = [-1.2, 0.8, -0.6, 1.1, -0.9, 0.7, -0.5, 1.0, -0.8, 0.6, 0, -1.1, 0.9, -0.7, 0.8, -0.9, 0.6, -0.5];

// Asymmetric radial ink-blot lobes for organic capillary spreading
const INK_LOBES = [
  { angle: 0, speed: 1.0, rxRatio: 1.08, ryRatio: 0.95 },
  { angle: 0.55, speed: 1.14, rxRatio: 0.86, ryRatio: 1.12 },
  { angle: 1.25, speed: 0.94, rxRatio: 1.04, ryRatio: 0.88 },
  { angle: 2.05, speed: 1.18, rxRatio: 0.92, ryRatio: 1.08 },
  { angle: 2.75, speed: 0.98, rxRatio: 1.1, ryRatio: 0.9 },
  { angle: 3.55, speed: 1.12, rxRatio: 0.88, ryRatio: 1.06 },
  { angle: 4.35, speed: 1.04, rxRatio: 1.05, ryRatio: 0.92 },
  { angle: 5.15, speed: 1.16, rxRatio: 0.94, ryRatio: 1.09 },
  { angle: 5.8, speed: 0.96, rxRatio: 1.02, ryRatio: 0.96 }
];

function buildCharSpans(text) {
  return Array.from(text).map((ch, idx) => {
    if (ch === ' ') {
      return `<span class="opening-char opening-char-space" data-idx="${idx}" aria-hidden="true">&nbsp;</span>`;
    }
    const dy = CHAR_DY[idx % CHAR_DY.length] || 0;
    const rot = CHAR_ROT[idx % CHAR_ROT.length] || 0;
    return `<span class="opening-char" data-idx="${idx}" style="--char-dy:${dy}px;--char-rot:${rot}deg">${ch}</span>`;
  }).join('');
}

function buildOverlayMarkup() {
  const lobeEllipses = INK_LOBES.map((_, i) => `<ellipse id="openingMaskLobe-${i}" cx="500" cy="500" rx="0" ry="0" fill="black" />`).join('');
  const rimEllipses = INK_LOBES.map((_, i) => `<ellipse id="openingRimLobe-${i}" cx="500" cy="500" rx="0" ry="0" fill="#1e1109" />`).join('');

  return `
    <div class="opening-overlay" id="openingSequenceOverlay" role="dialog" aria-modal="true" aria-label="Hearth and Folio literary introduction">
      <!-- SVG Mask & Fibre-Bleed Filters (0x0 container, not display:none) -->
      <svg class="opening-mask-defs" aria-hidden="true">
        <defs>
          <filter id="openingInkFibreFilter" x="-30%" y="-30%" width="160%" height="160%">
            <feTurbulence type="fractalNoise" baseFrequency="0.022" numOctaves="4" seed="7" result="noise" />
            <feDisplacementMap in="SourceGraphic" in2="noise" scale="44" xChannelSelector="R" yChannelSelector="G" result="displaced" />
            <feGaussianBlur in="displaced" stdDeviation="2.5" />
          </filter>

          <mask id="openingInkRevealMask" maskUnits="objectBoundingBox" maskContentUnits="userSpaceOnUse">
            <rect x="0" y="0" width="10000" height="10000" fill="white" />
            <g id="openingInkCutoutGroup" filter="url(#openingInkFibreFilter)">
              <circle id="openingMaskCore" cx="-100" cy="-100" r="0" fill="black" />
              ${lobeEllipses}
            </g>
          </mask>
        </defs>
      </svg>

      <!-- Parchment Layer (punched through by the organic ink mask) -->
      <div class="opening-book-stage" id="openingBookStage">
        <div class="opening-parchment" id="openingParchment">
          <svg class="opening-parchment-grain" viewBox="0 0 200 200" preserveAspectRatio="none" aria-hidden="true">
            <filter id="parchmentNoiseFilter">
              <feTurbulence type="fractalNoise" baseFrequency="0.78" numOctaves="3" stitchTiles="stitch" />
              <feColorMatrix type="saturate" values="0" />
            </filter>
            <rect width="100%" height="100%" filter="url(#parchmentNoiseFilter)" opacity="0.35" />
          </svg>

          <div class="opening-lamp-glow" aria-hidden="true"></div>
          <div class="opening-spine-crease" aria-hidden="true"></div>

          <div class="opening-writing-stage" id="openingWritingStage">
            <div class="opening-title-line" id="openingTitleLine" aria-label="${TITLE_TEXT}">
              ${buildCharSpans(TITLE_TEXT)}
            </div>
            <div class="opening-underline" id="openingUnderline" aria-hidden="true"></div>
            <div class="opening-imprint" id="openingImprint">
              Hearth &amp; Folio
            </div>
          </div>
        </div>
      </div>

      <!-- Wet Ink Rim SVG (renders the dark bleeding ink edge around the expanding reveal) -->
      <svg class="opening-ink-rim-svg" id="openingInkRimSvg" aria-hidden="true">
        <defs>
          <mask id="openingInkRimRingMask" maskContentUnits="userSpaceOnUse">
            <rect x="0" y="0" width="100%" height="100%" fill="black" />
            <g filter="url(#openingInkFibreFilter)">
              <circle id="openingRimOuterCore" cx="500" cy="500" r="0" fill="white" />
              ${rimEllipses.replaceAll('fill="#1e1109"', 'fill="white"')}
            </g>
            <g filter="url(#openingInkFibreFilter)">
              <circle id="openingRimInnerCore" cx="500" cy="500" r="0" fill="black" />
              ${INK_LOBES.map((_, i) => `<ellipse id="openingRimInnerLobe-${i}" cx="500" cy="500" rx="0" ry="0" fill="black" />`).join('')}
            </g>
          </mask>
        </defs>
        <rect
          x="0"
          y="0"
          width="100%"
          height="100%"
          fill="#1b1008"
          opacity="0.88"
          mask="url(#openingInkRimRingMask)"
        />
      </svg>

      <!-- Falling Ink Droplet -->
      <div class="opening-ink-drop" id="openingInkDrop" aria-hidden="true"></div>

      <!-- Feather Quill -->
      <div class="opening-quill-anchor" id="openingQuillAnchor" aria-hidden="true">
        <div class="opening-quill-body" id="openingQuillBody">
          <svg viewBox="0 0 140 180" width="100%" height="100%">
            <!-- Quill Shaft (Rachis) -->
            <path
              d="M 12 176 C 24 146, 52 96, 124 14"
              fill="none"
              stroke="#cbb592"
              stroke-width="2.6"
              stroke-linecap="round"
            />
            <!-- Warm Cream & Umber Feather Vane -->
            <path
              d="M 28 144 C 24 114, 38 78, 66 50 C 86 30, 108 18, 128 10 C 122 30, 112 50, 96 68 L 88 66 L 93 74 C 78 92, 58 112, 34 138 Z"
              fill="#eadbc0"
              stroke="#b39870"
              stroke-width="0.9"
            />
            <path
              d="M 32 140 C 44 128, 68 114, 92 92 C 110 74, 122 44, 128 10 C 108 22, 86 44, 66 74 C 52 96, 40 118, 32 140 Z"
              fill="#d7c29f"
              opacity="0.72"
            />
            <!-- Feather Barb Lines -->
            <path
              d="M 48 112 L 38 96 M 62 92 L 50 74 M 78 72 L 66 54 M 94 52 L 84 36 M 56 112 L 76 102 M 72 90 L 92 80 M 88 68 L 108 58"
              stroke="#9c7f58"
              stroke-width="0.75"
              opacity="0.55"
              stroke-linecap="round"
            />
            <!-- Inked Brass Nib -->
            <path d="M 10 178 L 22 156 L 27 161 Z" fill="#5c3e26" />
            <path d="M 10 178 L 16 168 L 19 170 Z" fill="#1b1008" />
          </svg>
        </div>
      </div>

      <button type="button" class="opening-skip-btn" id="openingSkipBtn">
        Skip Intro
      </button>
    </div>
  `;
}

function shouldPlayOpening() {
  const hash = window.location.hash || '';
  if (hash && hash !== '#' && hash !== '#home') {
    return false;
  }

  if (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    return false;
  }

  return true;
}

export function initOpeningSequence() {
  if (typeof document === 'undefined' || !document.body) return;
  if (!shouldPlayOpening()) {
    return;
  }

  if (typeof requestAnimationFrame !== 'function') {
    return;
  }

  const existing = document.getElementById('openingSequenceOverlay');
  if (existing && existing.parentNode) {
    existing.parentNode.removeChild(existing);
  }

  const wrapper = document.createElement('div');
  wrapper.innerHTML = buildOverlayMarkup();
  const overlay = wrapper.firstElementChild;
  if (!overlay) return;

  document.documentElement.classList.add('opening-active');
  document.body.classList.add('opening-active');
  document.body.appendChild(overlay);

  const quillAnchor = overlay.querySelector('#openingQuillAnchor');
  const quillBody = overlay.querySelector('#openingQuillBody');
  const underline = overlay.querySelector('#openingUnderline');
  const imprint = overlay.querySelector('#openingImprint');
  const inkDrop = overlay.querySelector('#openingInkDrop');
  const inkRimSvg = overlay.querySelector('#openingInkRimSvg');
  const maskCore = overlay.querySelector('#openingMaskCore');
  const rimOuterCore = overlay.querySelector('#openingRimOuterCore');
  const rimInnerCore = overlay.querySelector('#openingRimInnerCore');
  const skipBtn = overlay.querySelector('#openingSkipBtn');
  const charEls = Array.from(overlay.querySelectorAll('.opening-char'));

  const maskLobes = INK_LOBES.map((_, i) => overlay.querySelector(`#openingMaskLobe-${i}`));
  const rimOuterLobes = INK_LOBES.map((_, i) => overlay.querySelector(`#openingRimLobe-${i}`));
  const rimInnerLobes = INK_LOBES.map((_, i) => overlay.querySelector(`#openingRimInnerLobe-${i}`));

  let cancelled = false;
  let rafId = null;
  const timers = [];

  const cleanup = () => {
    cancelled = true;
    if (rafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(rafId);
    }
    timers.forEach((t) => clearTimeout(t));
    window.removeEventListener('keydown', onKeyDown);
    document.documentElement.classList.remove('opening-active');
    document.body.classList.remove('opening-active');
    if (overlay.parentNode) {
      overlay.parentNode.removeChild(overlay);
    }
  };

  // Watchdog guarantee: never leave a blank or stuck screen
  timers.push(setTimeout(() => {
    if (!cancelled) {
      cleanup();
    }
  }, 8500));

  const skipIntro = () => {
    if (cancelled) return;
    cancelled = true;
    if (rafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(rafId);
    }
    timers.forEach((t) => clearTimeout(t));
    window.removeEventListener('keydown', onKeyDown);
    overlay.classList.add('is-fading-out');
    setTimeout(() => {
      document.documentElement.classList.remove('opening-active');
      document.body.classList.remove('opening-active');
      if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
    }, 260);
  };

  const onKeyDown = (e) => {
    if (e.key === 'Escape') {
      skipIntro();
    }
  };

  skipBtn?.addEventListener('click', skipIntro);
  window.addEventListener('keydown', onKeyDown);

  const positionQuill = (x, y, tiltDeg = 0) => {
    if (!quillAnchor) return;
    quillAnchor.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    if (quillBody && !quillAnchor.classList.contains('is-lifted')) {
      quillBody.style.transform = `translate(-7.1%, -98.9%) rotate(${(3 + tiltDeg).toFixed(1)}deg)`;
    }
  };

  const wait = (ms) => new Promise((resolve) => {
    if (ms <= 0 || cancelled) {
      resolve();
      return;
    }
    timers.push(setTimeout(resolve, ms));
  });

  const writeCharacter = (el, isSpace) => new Promise((resolve) => {
    if (cancelled || !el) {
      resolve();
      return;
    }

    const rect = el.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) {
      el.classList.add('is-written');
      resolve();
      return;
    }

    if (isSpace) {
      quillAnchor?.classList.add('is-lifted');
      el.classList.add('is-written');
      positionQuill(rect.right, rect.top + rect.height * 0.6, 6);
      timers.push(setTimeout(resolve, 100));
      return;
    }

    quillAnchor?.classList.remove('is-lifted');
    const startX = rect.left + rect.width * 0.08;
    const endX = rect.right - rect.width * 0.06;
    const baseY = rect.top + rect.height * 0.58;
    const charDuration = 115;
    const startTime = performance.now();
    let revealed = false;

    const frame = (now) => {
      if (cancelled) {
        resolve();
        return;
      }

      const t = Math.min(1, (now - startTime) / charDuration);
      const x = startX + (endX - startX) * t;
      const y = baseY - Math.sin(t * Math.PI * 2) * (rect.height * 0.12);
      const tilt = Math.cos(t * Math.PI * 2) * 3.8;
      positionQuill(x, y, tilt);

      if (!revealed && t >= 0.32) {
        revealed = true;
        el.classList.add('is-written');
      }

      if (t < 1) {
        rafId = requestAnimationFrame(frame);
      } else {
        el.classList.add('is-written');
        resolve();
      }
    };

    rafId = requestAnimationFrame(frame);
  });

  const updateInkBlotAt = (cx, cy, baseRadius) => {
    const rimThickness = Math.max(8, Math.min(28, baseRadius * 0.08 + 8));
    const outerRadius = baseRadius + rimThickness;

    if (maskCore) {
      maskCore.setAttribute('cx', cx.toFixed(1));
      maskCore.setAttribute('cy', cy.toFixed(1));
      maskCore.setAttribute('r', baseRadius.toFixed(1));
    }
    if (rimInnerCore) {
      rimInnerCore.setAttribute('cx', cx.toFixed(1));
      rimInnerCore.setAttribute('cy', cy.toFixed(1));
      rimInnerCore.setAttribute('r', baseRadius.toFixed(1));
    }
    if (rimOuterCore) {
      rimOuterCore.setAttribute('cx', cx.toFixed(1));
      rimOuterCore.setAttribute('cy', cy.toFixed(1));
      rimOuterCore.setAttribute('r', outerRadius.toFixed(1));
    }

    INK_LOBES.forEach((lobe, idx) => {
      const dist = baseRadius * 0.42 * lobe.speed;
      const lx = cx + Math.cos(lobe.angle) * dist;
      const ly = cy + Math.sin(lobe.angle) * dist;
      const rx = baseRadius * 0.72 * lobe.rxRatio * lobe.speed;
      const ry = baseRadius * 0.72 * lobe.ryRatio * lobe.speed;

      const mEl = maskLobes[idx];
      if (mEl) {
        mEl.setAttribute('cx', lx.toFixed(1));
        mEl.setAttribute('cy', ly.toFixed(1));
        mEl.setAttribute('rx', rx.toFixed(1));
        mEl.setAttribute('ry', ry.toFixed(1));
      }

      const riEl = rimInnerLobes[idx];
      if (riEl) {
        riEl.setAttribute('cx', lx.toFixed(1));
        riEl.setAttribute('cy', ly.toFixed(1));
        riEl.setAttribute('rx', rx.toFixed(1));
        riEl.setAttribute('ry', ry.toFixed(1));
      }

      const roEl = rimOuterLobes[idx];
      if (roEl) {
        roEl.setAttribute('cx', lx.toFixed(1));
        roEl.setAttribute('cy', ly.toFixed(1));
        roEl.setAttribute('rx', (rx + rimThickness).toFixed(1));
        roEl.setAttribute('ry', (ry + rimThickness).toFixed(1));
      }
    });
  };

  const animateInkSpread = (impactX, impactY) => new Promise((resolve) => {
    if (cancelled) {
      resolve();
      return;
    }

    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 800;
    const maxDist = Math.hypot(
      Math.max(impactX, vw - impactX),
      Math.max(impactY, vh - impactY)
    ) * 1.18;

    inkRimSvg?.classList.add('is-active');
    overlay.classList.add('is-ink-revealing');
    if (skipBtn) skipBtn.style.opacity = '0';

    const spreadDuration = 1380;
    const startTime = performance.now();

    const frame = (now) => {
      if (cancelled) {
        resolve();
        return;
      }

      const t = Math.min(1, (now - startTime) / spreadDuration);
      // Fluid capillary ease: quick initial bloom, smooth sweeping expansion
      const eased = t < 0.5
        ? 2.2 * t * t * t
        : 1 - Math.pow(-2 * t + 2, 3) / 2;

      const radius = 6 + eased * maxDist;
      updateInkBlotAt(impactX, impactY, radius);

      if (t > 0.82 && inkRimSvg) {
        inkRimSvg.style.opacity = `${Math.max(0, 1 - (t - 0.82) / 0.18).toFixed(2)}`;
      }

      if (t < 1) {
        rafId = requestAnimationFrame(frame);
      } else {
        resolve();
      }
    };

    rafId = requestAnimationFrame(frame);
  });

  const runSequence = async () => {
    try {
      if (document.fonts && document.fonts.ready) {
        await Promise.race([document.fonts.ready, wait(450)]);
      }
      if (cancelled) return;

      // Scene 1: Let full-screen parchment settle
      await wait(240);
      if (cancelled) return;

      if (charEls[0]) {
        const firstRect = charEls[0].getBoundingClientRect();
        positionQuill(firstRect.left, firstRect.top + firstRect.height * 0.62, 0);
        quillAnchor?.classList.add('is-visible');
      }

      await wait(160);

      // Scene 2: Write "Unfinished Stories" in natural handwritten script
      for (const el of charEls) {
        if (cancelled) return;
        const isSpace = el.classList.contains('opening-char-space');
        await writeCharacter(el, isSpace);
      }

      if (cancelled) return;

      // Final lift, underline, and imprint
      const lastChar = charEls[charEls.length - 1];
      const lastRect = lastChar ? lastChar.getBoundingClientRect() : { right: window.innerWidth * 0.65, top: window.innerHeight * 0.45, height: 60 };
      const nibX = lastRect.right + 6;
      const nibY = lastRect.top + lastRect.height * 0.64;

      quillAnchor?.classList.add('is-lifted');
      underline?.classList.add('is-drawn');
      imprint?.classList.add('is-visible');

      // Pause briefly with lifted quill
      await wait(340);
      if (cancelled) return;

      // Scene 3a: Ink droplet forms at lifted nib tip and falls onto the parchment
      const dropStartY = nibY - 12;
      const impactX = nibX;
      const impactY = nibY + 26;

      if (inkDrop) {
        inkDrop.style.transform = `translate(${nibX.toFixed(1)}px, ${dropStartY.toFixed(1)}px) scale(0.25)`;
        // Force reflow for crisp scale transition
        void inkDrop.offsetWidth;
        inkDrop.classList.add('is-forming');
        inkDrop.style.transform = `translate(${nibX.toFixed(1)}px, ${dropStartY.toFixed(1)}px) scale(1)`;
      }

      await wait(220);
      if (cancelled) return;

      if (inkDrop) {
        inkDrop.classList.remove('is-forming');
        inkDrop.classList.add('is-falling');
        inkDrop.style.transform = `translate(${impactX.toFixed(1)}px, ${impactY.toFixed(1)}px) scale(1.08, 0.72)`;
      }

      // Quill glides out as the drop hits the parchment
      await wait(160);
      if (cancelled) return;
      quillAnchor?.classList.remove('is-visible');

      // Scene 3b: Ink spreads organically across parchment fibres, revealing the homepage inside
      await animateInkSpread(impactX, impactY);
      if (cancelled) return;

      cleanup();
    } catch (_) {
      cleanup();
    }
  };

  runSequence();
}
