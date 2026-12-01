const express = require('express');
const router = express.Router();
const writingController = require('../controllers/writingController');
const { authenticate, optionalAuthenticate } = require('../middleware/authMiddleware');

// Public routes: Read short stories, poetry, and couplets
router.get('/', writingController.getAllWritings);
router.get('/recent/short-stories', writingController.getRecentShortStories);
router.get('/recent/poetry', writingController.getRecentPoetry);
router.get('/recent/couplets', writingController.getRecentCouplets);
router.get('/:id/likes', writingController.getWritingLikers);
router.get('/:id', optionalAuthenticate, writingController.getWritingById);

// Protected routes: Publish, update, delete, and like/unlike a writing
router.post('/', authenticate, writingController.createWriting);
router.put('/:id', authenticate, writingController.updateWriting);
router.delete('/:id', authenticate, writingController.deleteWriting);
router.post('/:id/like', authenticate, writingController.likeWriting);
router.delete('/:id/like', authenticate, writingController.unlikeWriting);

module.exports = router;
