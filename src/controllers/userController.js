const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { JWT_SECRET } = require('../middleware/authMiddleware');
const {
  parsePagination,
  validateInstagramUsername,
  validateUsername
} = require('../utils/validation');

/**
 * Retrieve public profile of a user by ID or Username
 * Includes their short stories, poems, unfinished stories, and submitted endings
 */
const getPublicProfile = async (req, res) => {
  try {
    const { idOrUsername } = req.params;

    if (!idOrUsername) {
      return res.status(400).json({
        success: false,
        message: 'User ID or username is required.'
      });
    }

    const profile = await User.getPublicProfile(idOrUsername);

    if (!profile) {
      return res.status(404).json({
        success: false,
        message: `User '${idOrUsername}' not found.`
      });
    }

    res.set('Cache-Control', 'no-store');
    return res.status(200).json({
      success: true,
      profile
    });
  } catch (err) {
    console.error('Error fetching user profile:', err);
    return res.status(500).json({
      success: false,
      message: 'Server error retrieving user profile.',
      error: err.message
    });
  }
};

/**
 * Update authenticated user's profile (bio, optional instagram_username, optional username)
 */
const updateProfile = async (req, res) => {
  try {
    const { bio, instagram_username, username } = req.body || {};
    const userId = req.user.id;

    if (bio === undefined && instagram_username === undefined && username === undefined) {
      return res.status(400).json({
        success: false,
        message: 'At least one profile field (bio, instagram_username, or username) is required.'
      });
    }

    const updates = {};

    if (bio !== undefined) {
      updates.bio = String(bio).trim();
    }

    if (instagram_username !== undefined) {
      const igCheck = validateInstagramUsername(instagram_username);
      if (igCheck.error) {
        return res.status(400).json({
          success: false,
          message: igCheck.error
        });
      }
      updates.instagram_username = igCheck.value;
    }

    let usernameChanged = false;
    if (username !== undefined) {
      const nameCheck = validateUsername(username);
      if (nameCheck.error) {
        return res.status(400).json({
          success: false,
          message: nameCheck.error
        });
      }
      const existing = await User.findByUsername(nameCheck.value);
      if (existing && existing.id !== userId) {
        return res.status(409).json({
          success: false,
          message: 'This username is already taken.'
        });
      }
      updates.username = nameCheck.value;
      usernameChanged = !existing || existing.username !== nameCheck.value;
    }

    let updatedUser;
    try {
      updatedUser = await User.updateProfile(userId, updates);
    } catch (updateErr) {
      const msg = String(updateErr?.message || '').toLowerCase();
      if (updateErr?.code === '23505' || msg.includes('unique')) {
        return res.status(409).json({
          success: false,
          message: 'This username is already taken.'
        });
      }
      throw updateErr;
    }

    if (!updatedUser) {
      return res.status(404).json({
        success: false,
        message: 'User not found.'
      });
    }

    const sanitized = User.sanitize(updatedUser);
    const responsePayload = {
      success: true,
      message: 'Profile updated successfully.',
      user: sanitized
    };

    if (usernameChanged) {
      responsePayload.token = jwt.sign(
        { id: sanitized.id, username: sanitized.username, email: sanitized.email },
        JWT_SECRET,
        { expiresIn: '7d' }
      );
    }

    return res.status(200).json(responsePayload);
  } catch (err) {
    console.error('Error updating user profile:', err);
    return res.status(500).json({
      success: false,
      message: 'Server error updating profile.',
      error: err.message
    });
  }
};

/**
 * Discover writers/users
 */
const getDiscoverWriters = async (req, res) => {
  try {
    const { limit, error } = parsePagination(req.query, { defaultLimit: 10, maxLimit: 100 });
    if (error) {
      return res.status(400).json({ success: false, message: error });
    }
    const currentUserId = req.user ? req.user.id : null;

    const writers = await User.getDiscoverableWriters(limit, currentUserId);

    return res.status(200).json({
      success: true,
      count: writers.length,
      writers
    });
  } catch (err) {
    console.error('Error discovering writers:', err);
    return res.status(500).json({
      success: false,
      message: 'Server error discovering writers.',
      error: err.message
    });
  }
};

/**
 * Permanently delete the currently authenticated user's account and associated records.
 */
const deleteAccount = async (req, res) => {
  try {
    const userId = req.user.id;
    const requestedTargetId = req.body?.userId ?? req.body?.targetUserId;
    if (requestedTargetId !== undefined && Number(requestedTargetId) !== Number(userId)) {
      return res.status(403).json({
        success: false,
        message: 'You can only delete your own account.'
      });
    }

    const confirmation = typeof req.body?.confirmation === 'string'
      ? req.body.confirmation.trim()
      : '';

    if (confirmation !== 'DELETE') {
      return res.status(400).json({
        success: false,
        message: 'Please type DELETE to confirm permanent account deletion.'
      });
    }

    const deleted = await User.deleteAccount(userId);
    if (!deleted) {
      return res.status(404).json({
        success: false,
        message: 'Account not found.'
      });
    }

    return res.status(200).json({
      success: true,
      message: 'Your account has been permanently deleted.'
    });
  } catch (err) {
    console.error('Error deleting user account:', err);
    return res.status(500).json({
      success: false,
      message: 'Server error deleting account. Please try again.'
    });
  }
};

module.exports = {
  getPublicProfile,
  updateProfile,
  deleteAccount,
  getDiscoverWriters
};
