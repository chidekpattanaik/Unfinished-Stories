const Friendship = require('../models/Friendship');
const { parsePositiveIntId } = require('../utils/validation');

/**
 * Send a friend request
 * Accepts target user ID via route parameter (:targetUserId) or request body (target_user_id / user_id)
 */
const sendFriendRequest = async (req, res) => {
  try {
    const currentUserId = req.user.id;
    const targetUserId = parsePositiveIntId(req.params.targetUserId || req.body.target_user_id || req.body.user_id);

    if (!targetUserId) {
      return res.status(400).json({
        success: false,
        message: 'A valid target user ID is required to send a friend request.'
      });
    }

    const friendship = await Friendship.sendRequest(currentUserId, targetUserId);

    return res.status(201).json({
      success: true,
      message: 'Friend request sent successfully.',
      friendship
    });
  } catch (err) {
    const statusCode = err.status || 500;
    return res.status(statusCode).json({
      success: false,
      message: err.message || 'Server error sending friend request.',
      existingRequestId: err.existingRequestId
    });
  }
};

/**
 * Accept a friend request
 */
const acceptFriendRequest = async (req, res) => {
  try {
    const currentUserId = req.user.id;
    const requestId = parsePositiveIntId(req.params.requestId || req.body.request_id);

    if (!requestId) {
      return res.status(400).json({
        success: false,
        message: 'A valid friend request ID is required.'
      });
    }

    const friendship = await Friendship.acceptRequest(requestId, currentUserId);

    return res.status(200).json({
      success: true,
      message: 'Friend request accepted.',
      friendship
    });
  } catch (err) {
    const statusCode = err.status || 500;
    return res.status(statusCode).json({
      success: false,
      message: err.message || 'Server error accepting friend request.'
    });
  }
};

/**
 * Reject a friend request
 */
const rejectFriendRequest = async (req, res) => {
  try {
    const currentUserId = req.user.id;
    const requestId = parsePositiveIntId(req.params.requestId || req.body.request_id);

    if (!requestId) {
      return res.status(400).json({
        success: false,
        message: 'A valid friend request ID is required.'
      });
    }

    const friendship = await Friendship.rejectRequest(requestId, currentUserId);

    return res.status(200).json({
      success: true,
      message: 'Friend request rejected.',
      friendship
    });
  } catch (err) {
    const statusCode = err.status || 500;
    return res.status(statusCode).json({
      success: false,
      message: err.message || 'Server error rejecting friend request.'
    });
  }
};

/**
 * Remove an existing friend
 */
const removeFriend = async (req, res) => {
  try {
    const currentUserId = req.user.id;
    const friendId = parsePositiveIntId(req.params.friendId || req.body.friend_id);

    if (!friendId) {
      return res.status(400).json({
        success: false,
        message: 'A valid friend ID is required to remove friend.'
      });
    }

    const removed = await Friendship.removeFriend(currentUserId, friendId);

    if (!removed) {
      return res.status(404).json({
        success: false,
        message: 'Friendship not found or already removed.'
      });
    }

    return res.status(200).json({
      success: true,
      message: 'Friend removed successfully.'
    });
  } catch (err) {
    console.error('Error removing friend:', err);
    return res.status(500).json({
      success: false,
      message: 'Server error removing friend.',
      error: err.message
    });
  }
};

/**
 * Get all accepted friends for the logged-in user
 */
const getFriends = async (req, res) => {
  try {
    const currentUserId = req.user.id;
    const friends = await Friendship.getFriends(currentUserId);

    return res.status(200).json({
      success: true,
      count: friends.length,
      friends
    });
  } catch (err) {
    console.error('Error fetching friends:', err);
    return res.status(500).json({
      success: false,
      message: 'Server error retrieving friends list.',
      error: err.message
    });
  }
};

/**
 * Get pending friend requests (received and sent)
 */
const getFriendRequests = async (req, res) => {
  try {
    const currentUserId = req.user.id;
    const requests = await Friendship.getFriendRequests(currentUserId);

    return res.status(200).json({
      success: true,
      received_count: requests.received.length,
      sent_count: requests.sent.length,
      received: requests.received,
      sent: requests.sent
    });
  } catch (err) {
    console.error('Error fetching friend requests:', err);
    return res.status(500).json({
      success: false,
      message: 'Server error retrieving friend requests.',
      error: err.message
    });
  }
};

/**
 * Check friendship / request status with another user
 */
const getFriendshipStatus = async (req, res) => {
  try {
    const currentUserId = req.user.id;
    const targetUserId = parsePositiveIntId(req.params.userId);

    if (!targetUserId) {
      return res.status(400).json({
        success: false,
        message: 'A valid target user ID is required.'
      });
    }

    const status = await Friendship.getFriendshipStatus(currentUserId, targetUserId);

    return res.status(200).json({
      success: true,
      target_user_id: targetUserId,
      ...status
    });
  } catch (err) {
    console.error('Error checking friendship status:', err);
    return res.status(500).json({
      success: false,
      message: 'Server error checking friendship status.',
      error: err.message
    });
  }
};

module.exports = {
  sendFriendRequest,
  acceptFriendRequest,
  rejectFriendRequest,
  removeFriend,
  getFriends,
  getFriendRequests,
  getFriendshipStatus
};
