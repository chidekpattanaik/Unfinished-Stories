const express = require('express');
const router = express.Router();
const authController = require('../controllers/authController');
const { authenticate } = require('../middleware/authMiddleware');

// Public routes
router.get('/config', authController.getAuthConfig);
router.post('/register', authController.register);
router.post('/login', authController.login);
router.post('/google', authController.googleAuth);
router.post('/google/link', authController.linkGoogleAccount);

// Protected routes
router.get('/me', authenticate, authController.getMe);

module.exports = router;
