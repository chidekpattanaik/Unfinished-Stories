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
 * Validate and normalize a couplet payload (from line1/line2 or newline-separated content).
 * Preserves intentional punctuation and internal formatting while enforcing strictly two non-empty lines.
 */
function validateCoupletPayload({ line1, line2, content } = {}) {
  const hasExplicitLines = line1 !== undefined || line2 !== undefined;

  if (hasExplicitLines) {
    if (typeof line1 !== 'string' || typeof line2 !== 'string') {
      return { error: 'A couplet requires both line 1 and line 2 as text.' };
    }
    const clean1 = line1.trim();
    const clean2 = line2.trim();
    if (!clean1 || !clean2) {
      return { error: 'A couplet must consist of two non-empty poetic lines.' };
    }
    if (/[\r\n]/.test(clean1) || /[\r\n]/.test(clean2)) {
      return { error: 'Each couplet field must contain a single poetic line (exactly two lines total).' };
    }
    return {
      lines: [clean1, clean2],
      content: `${clean1}\n${clean2}`,
      error: null
    };
  }

  if (typeof content !== 'string' || !content.trim()) {
    return { error: 'A couplet must consist of exactly two poetic lines.' };
  }

  const rawLines = content.trim().split(/\r?\n/);
  if (rawLines.length !== 2) {
    return { error: 'A couplet must consist of exactly two poetic lines.' };
  }

  const clean1 = rawLines[0].trim();
  const clean2 = rawLines[1].trim();
  if (!clean1 || !clean2) {
    return { error: 'Both lines of a couplet must contain text.' };
  }

  return {
    lines: [clean1, clean2],
    content: `${clean1}\n${clean2}`,
    error: null
  };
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
