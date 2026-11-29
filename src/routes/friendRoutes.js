const express = require('express');
const router = express.Router();
const friendController = require('../controllers/friendController');
const { authenticate } = require('../middleware/authMiddleware');

// All friend routes require authentication
router.use(authenticate);

// View accepted friends
router.get('/', friendController.getFriends);

// View pending friend requests (received and sent)
router.get('/requests', friendController.getFriendRequests);

// Check friendship status with a specific user
router.get('/status/:userId', friendController.getFriendshipStatus);

// Send a friend request
router.post('/request', friendController.sendFriendRequest);
router.post('/request/:targetUserId', friendController.sendFriendRequest);

// Accept a friend request (supports PUT or POST)
router.put('/requests/:requestId/accept', friendController.acceptFriendRequest);
router.post('/requests/:requestId/accept', friendController.acceptFriendRequest);

// Reject a friend request (supports PUT or POST)
router.put('/requests/:requestId/reject', friendController.rejectFriendRequest);
router.post('/requests/:requestId/reject', friendController.rejectFriendRequest);

// Remove a friend
router.delete('/:friendId', friendController.removeFriend);

module.exports = router;
