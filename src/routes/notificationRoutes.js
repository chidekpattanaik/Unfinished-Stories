const express = require('express');
const router = express.Router();
const notificationController = require('../controllers/notificationController');
const { authenticate } = require('../middleware/authMiddleware');

router.use(authenticate);

router.get('/', notificationController.getNotifications);
router.post('/read', notificationController.markAllNotificationsRead);
router.post('/:id/read', notificationController.markNotificationRead);

module.exports = router;
