const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { JWT_SECRET } = require('../middleware/authMiddleware');
const { verifyGoogleIdToken } = require('../services/googleAuthService');
const { validateUsername } = require('../utils/validation');

function issueUserToken(user) {
  return jwt.sign(
    { id: user.id, username: user.username, email: user.email },
    JWT_SECRET,
    { expiresIn: '7d' }
  );
}

/**
 * Public auth configuration (only public OAuth Client ID, never secrets)
 */
const getAuthConfig = (req, res) => {
  const clientId = process.env.GOOGLE_CLIENT_ID ? String(process.env.GOOGLE_CLIENT_ID).trim() : '';
  return res.status(200).json({
    success: true,
    googleEnabled: Boolean(clientId),
    googleClientId: clientId || null
  });
};

/**
 * Register a new user
 */
const register = async (req, res) => {
  try {
    const { username, email, password } = req.body;

    // Validation
    if (!username || !email || !password) {
      return res.status(400).json({
        success: false,
        message: 'Username, email, and password are required.'
      });
    }

    const usernameCheck = validateUsername(username);
    if (usernameCheck.error) {
      return res.status(400).json({
        success: false,
        message: usernameCheck.error
      });
    }

    if (password.length < 6) {
      return res.status(400).json({
        success: false,
        message: 'Password must be at least 6 characters long.'
      });
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      return res.status(400).json({
        success: false,
        message: 'Please provide a valid email address.'
      });
    }

    // Check if user already exists
    const existingEmail = await User.findByEmail(email);
    if (existingEmail) {
      return res.status(409).json({
        success: false,
        message: 'A user with this email already exists.'
      });
    }

    const existingUsername = await User.findByUsername(usernameCheck.value);
    if (existingUsername) {
      return res.status(409).json({
        success: false,
        message: 'This username is already taken.'
      });
    }

    // Create user
    const newUser = await User.create({ username: usernameCheck.value, email, password });

    // Generate JWT token
    const token = issueUserToken(newUser);

    return res.status(201).json({
      success: true,
      message: 'User registered successfully.',
      user: User.sanitize(newUser),
      token
    });
  } catch (err) {
    console.error('Error in register controller:', err);
    return res.status(500).json({
      success: false,
      message: 'Server error during registration.',
      error: err.message
    });
  }
};

/**
 * Log in an existing user
 */
const login = async (req, res) => {
  try {
    const { email, username, password } = req.body;
    const identifier = email || username;

    if (!identifier || !password) {
      return res.status(400).json({
        success: false,
        message: 'Please provide your email/username and password.'
      });
    }

    // Find user
    const user = await User.findByEmailOrUsername(identifier);
    if (!user) {
      return res.status(401).json({
        success: false,
        message: 'Invalid email/username or password.'
      });
    }

    // Verify password (guard Google-only accounts that have no local password hash)
    if (!user.password || !String(user.password).startsWith('$2')) {
      return res.status(401).json({
        success: false,
        code: 'USE_GOOGLE_SIGN_IN',
        message: 'This account uses Google Sign-In. Please click "Continue with Google" to sign in.'
      });
    }

    const isMatch = await User.comparePassword(password, user.password);
    if (!isMatch) {
      return res.status(401).json({
        success: false,
        message: 'Invalid email/username or password.'
      });
    }

    // Generate JWT token
    const token = issueUserToken(user);

    return res.status(200).json({
      success: true,
      message: 'Logged in successfully.',
      user: User.sanitize(user),
      token
    });
  } catch (err) {
    console.error('Error in login controller:', err);
    return res.status(500).json({
      success: false,
      message: 'Server error during login.',
      error: err.message
    });
  }
};

/**
 * Authenticate or register via verified Google Identity Services ID token
 */
const googleAuth = async (req, res) => {
  try {
    const credential = req.body?.credential;
    if (!credential || typeof credential !== 'string') {
      return res.status(400).json({
        success: false,
        message: 'Google credential token is required.'
      });
    }

    const verifier = req.app?.get?.('googleTokenVerifier') || verifyGoogleIdToken;
    let claims;
    try {
      claims = await verifier(credential);
    } catch (verifyErr) {
      if (verifyErr.code === 'GOOGLE_NOT_CONFIGURED') {
        return res.status(503).json({
          success: false,
          code: 'GOOGLE_NOT_CONFIGURED',
          message: 'Google Sign-In is not configured on the server.'
        });
      }
      return res.status(401).json({
        success: false,
        code: verifyErr.code || 'GOOGLE_TOKEN_INVALID',
        message: verifyErr.message || 'Google authentication failed.'
      });
    }

    // 1. Existing user already linked by Google stable `sub`
    const linkedUser = await User.findByGoogleSub(claims.sub);
    if (linkedUser) {
      const token = issueUserToken(linkedUser);
      return res.status(200).json({
        success: true,
        isNewUser: false,
        message: 'Signed in with Google.',
        user: User.sanitize(linkedUser),
        token
      });
    }

    // 2. Check existing user with the same email (never auto-link password accounts silently)
    const existingByEmail = await User.findByEmail(claims.email);
    if (existingByEmail) {
      if (existingByEmail.google_sub && existingByEmail.google_sub !== claims.sub) {
        return res.status(409).json({
          success: false,
          code: 'GOOGLE_ACCOUNT_MISMATCH',
          message: 'This email address is already linked to a different Google account.'
        });
      }

      const linkToken = jwt.sign(
        {
          purpose: 'google_link',
          userId: existingByEmail.id,
          googleSub: claims.sub,
          email: existingByEmail.email
        },
        JWT_SECRET,
        { expiresIn: '10m' }
      );

      return res.status(409).json({
        success: false,
        code: 'ACCOUNT_LINK_REQUIRED',
        requiresLinking: true,
        email: existingByEmail.email,
        linkToken,
        message: 'An account with this email already exists. Confirm your existing password to securely link Google Sign-In.'
      });
    }

    // 3. Create new Google-backed account safely (handles username/race collisions)
    let createdUser;
    try {
      createdUser = await User.createGoogleUser({
        usernameBase: claims.givenName || claims.name,
        email: claims.email,
        googleSub: claims.sub
      });
    } catch (createErr) {
      // Handle rare concurrent request collision cleanly
      const raceLinked = await User.findByGoogleSub(claims.sub);
      if (raceLinked) {
        const token = issueUserToken(raceLinked);
        return res.status(200).json({
          success: true,
          isNewUser: false,
          message: 'Signed in with Google.',
          user: User.sanitize(raceLinked),
          token
        });
      }
      const raceEmailUser = await User.findByEmail(claims.email);
      if (raceEmailUser) {
        return res.status(409).json({
          success: false,
          code: 'DUPLICATE_ACCOUNT',
          message: 'An account with this email already exists. Please sign in again.'
        });
      }
      throw createErr;
    }

    const token = issueUserToken(createdUser);
    return res.status(201).json({
      success: true,
      isNewUser: true,
      message: 'Welcome! Your writer account has been created with Google.',
      user: User.sanitize(createdUser),
      token
    });
  } catch (err) {
    console.error('Error in googleAuth controller:', err);
    return res.status(500).json({
      success: false,
      message: 'Server error during Google authentication.'
    });
  }
};

/**
 * Securely link a verified Google identity to an existing password account after password verification
 */
const linkGoogleAccount = async (req, res) => {
  try {
    const { linkToken, password } = req.body || {};
    if (!linkToken || !password) {
      return res.status(400).json({
        success: false,
        message: 'Linking session token and current password are required.'
      });
    }

    let decoded;
    try {
      decoded = jwt.verify(linkToken, JWT_SECRET);
    } catch {
      return res.status(401).json({
        success: false,
        message: 'Google linking session expired or is invalid. Please try Google Sign-In again.'
      });
    }

    if (!decoded || decoded.purpose !== 'google_link' || !decoded.userId || !decoded.googleSub) {
      return res.status(400).json({
        success: false,
        message: 'Invalid account linking token.'
      });
    }

    const user = await User.findAuthRecordById(decoded.userId);
    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'Account not found.'
      });
    }

    if (user.google_sub && user.google_sub !== decoded.googleSub) {
      return res.status(409).json({
        success: false,
        message: 'This account is already linked to another Google identity.'
      });
    }

    const isMatch = await User.comparePassword(password, user.password);
    if (!isMatch) {
      return res.status(401).json({
        success: false,
        message: 'Incorrect password. Existing account was not modified.'
      });
    }

    const existingWithSub = await User.findByGoogleSub(decoded.googleSub);
    if (existingWithSub && existingWithSub.id !== user.id) {
      return res.status(409).json({
        success: false,
        message: 'This Google account is already linked to another writer account.'
      });
    }

    const updated = user.google_sub === decoded.googleSub
      ? User.sanitize(user)
      : await User.linkGoogleSub(user.id, decoded.googleSub);

    if (!updated) {
      return res.status(409).json({
        success: false,
        message: 'Could not link Google account because provider state changed. Please retry.'
      });
    }

    const token = issueUserToken(updated);
    return res.status(200).json({
      success: true,
      message: 'Google Sign-In linked to your account successfully.',
      user: updated,
      token
    });
  } catch (err) {
    console.error('Error in linkGoogleAccount controller:', err);
    return res.status(500).json({
      success: false,
      message: 'Server error linking Google account.'
    });
  }
};

/**
 * Get profile of currently authenticated user
 */
const getMe = async (req, res) => {
  try {
    const user = await User.findById(req.user.id);
    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found.'
      });
    }

    return res.status(200).json({
      success: true,
      user
    });
  } catch (err) {
    console.error('Error in getMe controller:', err);
    return res.status(500).json({
      success: false,
      message: 'Server error retrieving user profile.',
      error: err.message
    });
  }
};

module.exports = {
  getAuthConfig,
  register,
  login,
  googleAuth,
  linkGoogleAccount,
  getMe
};
