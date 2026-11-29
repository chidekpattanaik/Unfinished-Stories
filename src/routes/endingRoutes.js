const express = require('express');
const router = express.Router();
const endingController = require('../controllers/endingController');
const { authenticate } = require('../middleware/authMiddleware');

// Protected: Submit an ending (providing story_id in body)
router.post('/', authenticate, endingController.submitEnding);

// Protected: Update and delete ending
router.put('/:id', authenticate, endingController.updateEnding);
router.delete('/:id', authenticate, endingController.deleteEnding);

// Public: Retrieve endings for a story
router.get('/story/:storyId', endingController.getStoryEndings);

module.exports = router;
