const express = require('express');
const router = express.Router();
const storyController = require('../controllers/storyController');
const endingController = require('../controllers/endingController');
const { authenticate, optionalAuthenticate } = require('../middleware/authMiddleware');

// Public routes: Read stories & view likers
router.get('/', storyController.getAllStories);
router.get('/:id/likes', storyController.getStoryLikers);
router.get('/:id', optionalAuthenticate, storyController.getStoryById);

// Protected routes: Create, update, delete, and like/unlike a story
router.post('/', authenticate, storyController.createStory);
router.put('/:id', authenticate, storyController.updateStory);
router.delete('/:id', authenticate, storyController.deleteStory);
router.post('/:id/like', authenticate, storyController.likeStory);
router.delete('/:id/like', authenticate, storyController.unlikeStory);

// Story endings sub-routes:
// Submit an ending to a specific story (protected)
router.post('/:storyId/endings', authenticate, endingController.submitEnding);

// Retrieve all endings belonging to a story (optionally authenticated)
router.get('/:storyId/endings', optionalAuthenticate, endingController.getStoryEndings);

// Update or delete an ending via story sub-route (protected)
router.put('/:storyId/endings/:endingId', authenticate, endingController.updateEnding);
router.delete('/:storyId/endings/:endingId', authenticate, endingController.deleteEnding);

module.exports = router;
