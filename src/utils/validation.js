const { PG_INT4_MAX } = require('../config/pgConfig');

const WRITING_TYPES = ['short_story', 'poetry', 'couplet'];

/**
 * Parse and validate a positive 32-bit signed integer identifier (1 .. 2,147,483,647).
 * Prevents PostgreSQL 22P02 (invalid syntax) and 22003 (integer out of range) 500 errors.
 */
function parsePositiveIntId(value) {
  if (typeof value === 'number') {
    return Number.isInteger(value) && value > 0 && value <= PG_INT4_MAX ? value : null;
  }
  const str = String(value ?? '').trim();
  if (!/^\d+$/.test(str)) {
    return null;
  }
  const num = Number(str);
  return Number.isInteger(num) && num > 0 && num <= PG_INT4_MAX ? num : null;
}

/**
 * Validate and normalize `limit` and `offset` pagination query parameters.
 * Rejects negative, non-numeric, or out-of-range integers to prevent PostgreSQL 2201W/22003 errors.
 */
function parsePagination(query = {}, { defaultLimit = 50, maxLimit = 100 } = {}) {
  let limit = defaultLimit;
  if (query.limit !== undefined && String(query.limit).trim() !== '') {
    const rawLimit = String(query.limit).trim();
    if (!/^\d+$/.test(rawLimit)) {
      return { error: 'Invalid limit parameter. Must be a positive integer.' };
    }
    const parsedLimit = Number(rawLimit);
    if (!Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > PG_INT4_MAX) {
      return { error: 'Invalid limit parameter. Must be a positive integer within supported range.' };
    }
    limit = Math.min(parsedLimit, maxLimit);
  }

  let offset = 0;
  if (query.offset !== undefined && String(query.offset).trim() !== '') {
    const rawOffset = String(query.offset).trim();
    if (!/^\d+$/.test(rawOffset)) {
      return { error: 'Invalid offset parameter. Must be a non-negative integer.' };
    }
    const parsedOffset = Number(rawOffset);
    if (!Number.isInteger(parsedOffset) || parsedOffset < 0 || parsedOffset > PG_INT4_MAX) {
      return { error: 'Invalid offset parameter. Must be a non-negative integer within supported range.' };
    }
    offset = parsedOffset;
  }

  return { limit, offset, error: null };
}

/**
 * Validate and normalize a couplet payload (from multiline content or legacy line1/line2).
 * Allows 1, 2, or more lines and preserves intentional line breaks and punctuation.
 */
function validateCoupletPayload({ line1, line2, content } = {}) {
  if (typeof content === 'string' && content.trim()) {
    const normalized = content.replace(/\r\n/g, '\n').trim();
    const lines = normalized.split('\n').map(l => l.trimEnd());
    return {
      lines,
      content: normalized,
      error: null
    };
  }

  const hasExplicitLines = line1 !== undefined || line2 !== undefined;
  if (hasExplicitLines) {
    if ((line1 !== undefined && typeof line1 !== 'string') || (line2 !== undefined && typeof line2 !== 'string')) {
      return { error: 'Couplet text must be a string.' };
    }
    const parts = [line1, line2]
      .filter(v => typeof v === 'string')
      .map(v => v.replace(/\r\n/g, '\n').trim())
      .filter(Boolean);
    if (parts.length === 0) {
      return { error: 'Please write your couplet before publishing.' };
    }
    const normalized = parts.join('\n');
    return {
      lines: normalized.split('\n'),
      content: normalized,
      error: null
    };
  }

  return { error: 'Please write your couplet before publishing.' };
}

/**
 * Validate and normalize an optional Instagram handle (1-30 chars: letters, digits, '.', '_').
 * Rejects URLs, paths, schemes, spaces, consecutive dots, and unsafe characters.
 */
function validateInstagramUsername(rawValue) {
  if (rawValue === undefined || rawValue === null) {
    return { value: null, error: null };
  }
  if (typeof rawValue !== 'string') {
    return { value: null, error: 'Instagram username must be text.' };
  }

  let clean = rawValue.trim();
  if (!clean) {
    return { value: null, error: null };
  }

  // Allow optional single leading '@' for convenience while rejecting URLs or embedded '@'
  if (clean.startsWith('@')) {
    clean = clean.slice(1).trim();
  }

  if (!clean) {
    return { value: null, error: 'Please enter a valid Instagram username or leave the field blank.' };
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

/**
 * Construct a safe external Instagram profile URL strictly from a validated username.
 */
function buildInstagramProfileUrl(username) {
  const checked = validateInstagramUsername(username);
  if (checked.error || !checked.value) return null;
  return `https://www.instagram.com/${encodeURIComponent(checked.value)}/`;
}

/**
 * Validate a writer's chosen username for registration or profile updates.
 */
function validateUsername(rawUsername) {
  if (typeof rawUsername !== 'string') {
    return { value: null, error: 'Username must be text.' };
  }
  const clean = rawUsername.trim();
  if (clean.length < 3 || clean.length > 30) {
    return { value: null, error: 'Username must be between 3 and 30 characters long.' };
  }
  if (/[\s@<>/"'\\]/.test(clean) || /[\x00-\x1f\x7f]/.test(clean)) {
    return {
      value: null,
      error: 'Username cannot contain spaces, @ symbols, quotes, slashes, or angle brackets.'
    };
  }
  return { value: clean, error: null };
}

module.exports = {
  PG_INT4_MAX,
  WRITING_TYPES,
  parsePositiveIntId,
  parsePagination,
  validateCoupletPayload,
  validateInstagramUsername,
  buildInstagramProfileUrl,
  validateUsername
};
