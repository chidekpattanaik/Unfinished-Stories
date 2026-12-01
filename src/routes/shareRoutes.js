/**
 * Share Routes — server-rendered Open Graph / social preview pages
 *
 * These routes handle URLs like:
 *   /share/story/:id              -> unfinished story OG preview
 *   /share/story/:id/ending/:eid  -> individual continuation OG preview
 *   /share/writing/:id            -> completed short story / poem / couplet OG preview
 *
 * They return an HTML page with correct og: meta tags so WhatsApp, Telegram,
 * and Instagram crawlers get a rich preview even though the main app uses hash
 * routing (hash fragments are stripped by crawlers).
 *
 * Browsers are redirected immediately via <meta http-equiv="refresh"> to the
 * correct hash route.
 */

const express = require('express');
const router = express.Router();
const Story = require('../models/Story');
const Ending = require('../models/Ending');
const Writing = require('../models/Writing');
const { parsePositiveIntId } = require('../utils/validation');

const APP_NAME = 'The Hearth & Folio';
const APP_DESC = 'A warm, literary digital writing corner. Read short stories, poetry, and unfinished tales.';

function escapeAttr(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function truncate(str, len = 200) {
  if (!str) return '';
  const clean = String(str).replace(/\s+/g, ' ').trim();
  return clean.length > len ? clean.slice(0, len) + '…' : clean;
}

function buildSharePage({ title, description, url, redirectHash, req }) {
  const origin = `${req.protocol}://${req.get('host')}`;
  const canonicalUrl = `${origin}${url}`;
  const redirectTarget = `${origin}/#${redirectHash}`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeAttr(title)} — ${APP_NAME}</title>
  <meta name="description" content="${escapeAttr(description)}">

  <!-- Open Graph -->
  <meta property="og:type" content="article">
  <meta property="og:site_name" content="${APP_NAME}">
  <meta property="og:title" content="${escapeAttr(title)}">
  <meta property="og:description" content="${escapeAttr(description)}">
  <meta property="og:url" content="${escapeAttr(canonicalUrl)}">

  <!-- Twitter Card -->
  <meta name="twitter:card" content="summary">
  <meta name="twitter:title" content="${escapeAttr(title)}">
  <meta name="twitter:description" content="${escapeAttr(description)}">

  <link rel="canonical" href="${escapeAttr(canonicalUrl)}">

  <!-- Instant redirect for browsers (crawlers ignore JS/meta-refresh) -->
  <meta http-equiv="refresh" content="0; url=${escapeAttr(redirectTarget)}">
  <script>window.location.replace(${JSON.stringify(redirectTarget)});</script>
  <style>
    body { font-family: serif; display: flex; align-items: center; justify-content: center;
           min-height: 100vh; margin: 0; background: #FDF8F3; color: #3B2E2A; text-align: center; padding: 2rem; }
    h1 { font-size: 1.5rem; margin-bottom: 0.5rem; }
    p { color: #7D6B63; }
    a { color: #DE7E56; }
  </style>
</head>
<body>
  <div>
    <h1>${escapeAttr(title)}</h1>
    <p>${escapeAttr(description)}</p>
    <p><a href="${escapeAttr(redirectTarget)}">Click here if you are not redirected automatically.</a></p>
  </div>
</body>
</html>`;
}

// GET /share/story/:id
router.get('/story/:id', async (req, res) => {
  try {
    const id = parsePositiveIntId(req.params.id);
    if (!id) return res.redirect('/#unfinished');
    const story = await Story.findById(id);
    if (!story) return res.redirect('/#unfinished');
    const title = story.title || 'An Unfinished Tale';
    const description = `${truncate(story.content, 180)} — Read and continue this unfinished story on ${APP_NAME}.`;
    return res.send(buildSharePage({
      title, description,
      url: req.originalUrl,
      redirectHash: `story/${id}`,
      req
    }));
  } catch {
    return res.redirect('/#unfinished');
  }
});

// GET /share/story/:id/ending/:endingId
router.get('/story/:id/ending/:endingId', async (req, res) => {
  try {
    const id = parsePositiveIntId(req.params.id);
    const endingId = parsePositiveIntId(req.params.endingId);
    if (!id || !endingId) return res.redirect(`/#story/${id || ''}`);
    const story = await Story.findById(id);
    const ending = await Ending.findById(endingId);
    if (!story || !ending) return res.redirect(`/#story/${id}`);
    const storyTitle = story.title || 'An Unfinished Tale';
    const title = `Continuation of "${storyTitle}" by @${ending.author_username}`;
    const description = `${truncate(ending.content, 180)} — Read this continuation on ${APP_NAME}.`;
    return res.send(buildSharePage({
      title, description,
      url: req.originalUrl,
      redirectHash: `story/${id}/continuation/${endingId}`,
      req
    }));
  } catch {
    return res.redirect('/#unfinished');
  }
});

// GET /share/writing/:id
router.get('/writing/:id', async (req, res) => {
  try {
    const id = parsePositiveIntId(req.params.id);
    if (!id) return res.redirect('/#prose');
    const writing = await Writing.findById(id);
    if (!writing) return res.redirect('/#prose');
    const typeLabel = writing.type === 'poetry' ? 'poem' : (writing.type === 'couplet' ? 'couplet' : 'short story');
    const title = writing.title || `A ${typeLabel}`;
    const description = `${truncate(writing.content, 180)} — Read this ${typeLabel} on ${APP_NAME}.`;
    const redirectHash = writing.type === 'couplet' ? `couplet/${id}` : `reading/${id}`;
    return res.send(buildSharePage({
      title, description,
      url: req.originalUrl,
      redirectHash,
      req
    }));
  } catch {
    return res.redirect('/#prose');
  }
});

module.exports = router;
