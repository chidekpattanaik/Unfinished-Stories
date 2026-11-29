const crypto = require('crypto');
const jwt = require('jsonwebtoken');

const GOOGLE_JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const GOOGLE_ISSUERS = ['https://accounts.google.com', 'accounts.google.com'];

let cachedJwks = null;
let cachedJwksExpiresAt = 0;

function parseMaxAgeSeconds(cacheControlHeader) {
  if (!cacheControlHeader || typeof cacheControlHeader !== 'string') {
    return 300;
  }
  const match = cacheControlHeader.match(/max-age=(\d+)/i);
  if (!match) return 300;
  const parsed = Number(match[1]);
  return Number.isFinite(parsed) && parsed > 0 ? Math.min(parsed, 86400) : 300;
}

async function fetchGoogleJwks(fetchImpl = fetch) {
  const response = await fetchImpl(GOOGLE_JWKS_URL, {
    headers: { Accept: 'application/json' }
  });

  if (!response.ok) {
    throw new Error(`Failed to fetch Google signing keys (HTTP ${response.status}).`);
  }

  const data = await response.json();
  if (!data || !Array.isArray(data.keys) || data.keys.length === 0) {
    throw new Error('Google JWKS response did not contain signing keys.');
  }

  const maxAge = parseMaxAgeSeconds(response.headers?.get?.('cache-control'));
  return {
    keys: data.keys,
    expiresAt: Date.now() + maxAge * 1000
  };
}

async function getGoogleSigningKey(kid, { forceRefresh = false, fetchImpl = fetch } = {}) {
  if (forceRefresh || !cachedJwks || Date.now() >= cachedJwksExpiresAt) {
    const fresh = await fetchGoogleJwks(fetchImpl);
    cachedJwks = fresh.keys;
    cachedJwksExpiresAt = fresh.expiresAt;
  }

  let matchingJwk = cachedJwks.find(k => k.kid === kid && k.kty === 'RSA');
  if (!matchingJwk && !forceRefresh) {
    const refreshed = await fetchGoogleJwks(fetchImpl);
    cachedJwks = refreshed.keys;
    cachedJwksExpiresAt = refreshed.expiresAt;
    matchingJwk = cachedJwks.find(k => k.kid === kid && k.kty === 'RSA');
  }

  if (!matchingJwk) {
    const err = new Error('Unable to find matching Google signing key.');
    err.code = 'GOOGLE_KEY_NOT_FOUND';
    throw err;
  }

  return crypto.createPublicKey({ key: matchingJwk, format: 'jwk' });
}

function resetGoogleJwksCache() {
  cachedJwks = null;
  cachedJwksExpiresAt = 0;
}

/**
 * Verify a Google Identity Services ID token (JWT) cryptographically against Google's JWKS.
 * Enforces RS256 algorithm, issuer, audience, expiry, non-empty subject (`sub`), and verified email.
 */
async function verifyGoogleIdToken(idToken, {
  clientId = process.env.GOOGLE_CLIENT_ID,
  fetchImpl = fetch,
  clockTolerance = 30
} = {}) {
  if (!clientId || !String(clientId).trim()) {
    const err = new Error('Google Sign-In is not configured on the server.');
    err.code = 'GOOGLE_NOT_CONFIGURED';
    throw err;
  }

  if (!idToken || typeof idToken !== 'string' || idToken.split('.').length !== 3) {
    const err = new Error('Missing or malformed Google credential token.');
    err.code = 'GOOGLE_TOKEN_INVALID';
    throw err;
  }

  const decodedComplete = jwt.decode(idToken, { complete: true });
  if (!decodedComplete || !decodedComplete.header || decodedComplete.header.alg !== 'RS256' || !decodedComplete.header.kid) {
    const err = new Error('Invalid Google token header or unsupported signing algorithm.');
    err.code = 'GOOGLE_TOKEN_INVALID';
    throw err;
  }

  const publicKey = await getGoogleSigningKey(decodedComplete.header.kid, { fetchImpl });

  let payload;
  try {
    payload = jwt.verify(idToken, publicKey, {
      algorithms: ['RS256'],
      audience: String(clientId).trim(),
      issuer: GOOGLE_ISSUERS,
      clockTolerance
    });
  } catch (verifyErr) {
    const err = new Error(
      verifyErr.name === 'TokenExpiredError'
        ? 'Google sign-in session expired. Please try again.'
        : 'Google credential verification failed.'
    );
    err.code = verifyErr.name === 'TokenExpiredError' ? 'GOOGLE_TOKEN_EXPIRED' : 'GOOGLE_TOKEN_INVALID';
    throw err;
  }

  if (!payload || typeof payload.sub !== 'string' || !payload.sub.trim()) {
    const err = new Error('Google token missing subject identifier.');
    err.code = 'GOOGLE_CLAIMS_INVALID';
    throw err;
  }

  const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
  const emailVerified = payload.email_verified === true || payload.email_verified === 'true';

  if (!email || !emailVerified) {
    const err = new Error('Google account must provide a verified email address.');
    err.code = 'GOOGLE_EMAIL_UNVERIFIED';
    throw err;
  }

  return {
    sub: payload.sub.trim(),
    email,
    emailVerified: true,
    name: typeof payload.name === 'string' ? payload.name.trim() : '',
    givenName: typeof payload.given_name === 'string' ? payload.given_name.trim() : ''
  };
}

module.exports = {
  GOOGLE_JWKS_URL,
  GOOGLE_ISSUERS,
  verifyGoogleIdToken,
  resetGoogleJwksCache
};
