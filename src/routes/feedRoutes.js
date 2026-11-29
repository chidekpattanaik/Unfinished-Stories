const express = require('express');
const router = express.Router();
const feedController = require('../controllers/feedController');
const { authenticate } = require('../middleware/authMiddleware');

// Friends feed requires authentication
router.get('/', authenticate, feedController.getFriendFeed);

module.exports = router;
