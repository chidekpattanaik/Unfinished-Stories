const jwt = require('jsonwebtoken');
const { getRow } = require('../config/database');
const { parsePositiveIntId } = require('../utils/validation');
require('dotenv').config();

const isProduction = process.env.NODE_ENV === 'production';
const JWT_SECRET = process.env.JWT_SECRET || (isProduction ? '' : 'unfinished_stories_super_secret_key_2026');

if (isProduction && !JWT_SECRET) {
  throw new Error('JWT_SECRET environment variable is required when NODE_ENV=production.');
}

const authenticate = async (req, res, next) => {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({
      success: false,
      message: 'Access denied. No authentication token provided.'
    });
  }

  const token = authHeader.split(' ')[1];

  let decoded;
  try {
    decoded = jwt.verify(token, JWT_SECRET);
  } catch (err) {
    return res.status(401).json({
      success: false,
      message: 'Invalid or expired token.'
    });
  }

  const userId = parsePositiveIntId(decoded?.id);
  if (userId === null) {
    return res.status(401).json({
      success: false,
      message: 'Invalid or expired token.'
    });
  }

  try {
    const activeUser = await getRow(
      `SELECT id, username, email FROM users WHERE id = ?`,
      [userId]
    );

    if (!activeUser) {
      return res.status(401).json({
        success: false,
        message: 'Session invalid or account no longer exists.'
      });
    }

    req.user = {
      id: activeUser.id,
      username: activeUser.username,
      email: activeUser.email
    };
    return next();
  } catch (err) {
    console.error('Error verifying authenticated user:', err);
    return res.status(500).json({
      success: false,
      message: 'Authentication verification failed.'
    });
  }
};

/**
 * Attach req.user when a valid Bearer token is present, without blocking guests.
 */
const optionalAuthenticate = async (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    req.user = null;
    return next();
  }

  const token = authHeader.split(' ')[1];
  let decoded;
  try {
    decoded = jwt.verify(token, JWT_SECRET);
  } catch {
    req.user = null;
    return next();
  }

  const userId = parsePositiveIntId(decoded?.id);
  if (userId === null) {
    req.user = null;
    return next();
  }

  try {
    const activeUser = await getRow(
      `SELECT id, username, email FROM users WHERE id = ?`,
      [userId]
    );
    req.user = activeUser
      ? { id: activeUser.id, username: activeUser.username, email: activeUser.email }
      : null;
  } catch {
    req.user = null;
  }

  return next();
};

module.exports = {
  authenticate,
  optionalAuthenticate,
  JWT_SECRET
};
