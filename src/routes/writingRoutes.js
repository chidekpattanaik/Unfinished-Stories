const express = require('express');
const router = express.Router();
const writingController = require('../controllers/writingController');
const { authenticate } = require('../middleware/authMiddleware');

// Public routes: Read short stories and poetry
router.get('/', writingController.getAllWritings);
router.get('/recent/short-stories', writingController.getRecentShortStories);
router.get('/recent/poetry', writingController.getRecentPoetry);
router.get('/recent/couplets', writingController.getRecentCouplets);
router.get('/:id', writingController.getWritingById);

// Protected routes: Publish, update, and delete a short story or poem
router.post('/', authenticate, writingController.createWriting);
router.put('/:id', authenticate, writingController.updateWriting);
router.delete('/:id', authenticate, writingController.deleteWriting);

module.exports = router;
