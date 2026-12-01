const Notification = require('../models/Notification');
const { parsePositiveIntId } = require('../utils/validation');

/**
 * GET /api/notifications
 * Returns recent notifications and unread count for the authenticated user.
 */
const getNotifications = async (req, res) => {
  try {
    const result = await Notification.findForRecipient(req.user.id);
    return res.status(200).json({
      success: true,
      unread_count: result.unread_count,
      notifications: result.notifications
    });
  } catch (err) {
    console.error('Error fetching notifications:', err);
    return res.status(500).json({
      success: false,
      message: 'Server error retrieving notifications.',
      error: err.message
    });
  }
};

/**
 * POST /api/notifications/read
 * Marks all unread notifications as read for the authenticated user.
 */
const markAllNotificationsRead = async (req, res) => {
  try {
    const result = await Notification.markAsRead(req.user.id, null);
    return res.status(200).json({
      success: true,
      unread_count: result.unread_count
    });
  } catch (err) {
    console.error('Error marking notifications as read:', err);
    return res.status(500).json({
      success: false,
      message: 'Server error updating notifications.',
      error: err.message
    });
  }
};

/**
 * POST /api/notifications/:id/read
 * Marks a single notification as read for the authenticated user.
 */
const markNotificationRead = async (req, res) => {
  try {
    const id = parsePositiveIntId(req.params.id);
    if (!id) {
      return res.status(400).json({
        success: false,
        message: 'Invalid notification ID.'
      });
    }
    const result = await Notification.markAsRead(req.user.id, id);
    return res.status(200).json({
      success: true,
      unread_count: result.unread_count
    });
  } catch (err) {
    console.error('Error marking notification as read:', err);
    return res.status(500).json({
      success: false,
      message: 'Server error updating notification.',
      error: err.message
    });
  }
};

module.exports = {
  getNotifications,
  markAllNotificationsRead,
  markNotificationRead
};
