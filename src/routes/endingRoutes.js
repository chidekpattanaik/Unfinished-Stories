const express = require('express');
const router = express.Router();
const endingController = require('../controllers/endingController');
const { authenticate, optionalAuthenticate } = require('../middleware/authMiddleware');

// Protected: Submit an ending (providing story_id in body)
router.post('/', authenticate, endingController.submitEnding);

// Protected: Update and delete ending
router.put('/:id', authenticate, endingController.updateEnding);
router.delete('/:id', authenticate, endingController.deleteEnding);

// Public: Retrieve likers for an ending
router.get('/:id/likes', endingController.getEndingLikers);

// Protected: Like / unlike a continuation
router.post('/:id/like', authenticate, endingController.likeEnding);
router.delete('/:id/like', authenticate, endingController.unlikeEnding);

// Public (with optional auth so liked_by_me is populated): Retrieve endings for a story
router.get('/story/:storyId', optionalAuthenticate, endingController.getStoryEndings);

module.exports = router;
