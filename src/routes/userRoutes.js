const express = require('express');
const router = express.Router();
const userController = require('../controllers/userController');
const { authenticate } = require('../middleware/authMiddleware');

// Update logged in user profile (bio)
router.put('/profile', authenticate, userController.updateProfile);

// List discoverable writers
router.get('/', userController.getDiscoverWriters);

// Public user profile by ID or username
router.get('/profile/:idOrUsername', userController.getPublicProfile);
router.get('/:idOrUsername', userController.getPublicProfile);

module.exports = router;
