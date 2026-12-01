const express = require('express');
const router = express.Router();
const { getLikersByType } = require('../controllers/likeController');

// Public: Retrieve users who liked a content item ('writing' | 'story' | 'ending')
router.get('/:contentType/:id', getLikersByType);

module.exports = router;
