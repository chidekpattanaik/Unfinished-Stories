const express = require('express');
const router = express.Router();
const userController = require('../controllers/userController');
const { authenticate } = require('../middleware/authMiddleware');

// Update or delete logged in user profile
router.put('/profile', authenticate, userController.updateProfile);
router.delete('/profile', authenticate, userController.deleteAccount);

// List discoverable writers
router.get('/', userController.getDiscoverWriters);

// Public user profile by ID or username
router.get('/profile/:idOrUsername', userController.getPublicProfile);
router.get('/:idOrUsername', userController.getPublicProfile);

module.exports = router;
