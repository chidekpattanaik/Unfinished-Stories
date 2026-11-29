const express = require('express');
const router = express.Router();
const discoverController = require('../controllers/discoverController');

// All discover routes are public
router.get('/', discoverController.getDiscoverOverview);
router.get('/short-stories', discoverController.getRecentShortStories);
router.get('/poetry', discoverController.getRecentPoetry);
router.get('/couplets', discoverController.getRecentCouplets);
router.get('/unfinished-stories', discoverController.getUnfinishedStories);
router.get('/featured', discoverController.getFeaturedWritings);
router.get('/writers', discoverController.getWriters);

module.exports = router;
