const { runQuery, getRow, getAllRows, withTransaction } = require('../config/database');

class Friendship {
  /**
   * Send a friend request safely under concurrent or reversed requests.
   */
  static async sendRequest(requesterId, addresseeId) {
    if (requesterId === addresseeId) {
      const err = new Error('You cannot send a friend request to yourself.');
      err.status = 400;
      throw err;
    }

    const lockKeys = [Math.min(requesterId, addresseeId), Math.max(requesterId, addresseeId)];

    return withTransaction(async (tx) => {
      // Verify addressee exists
      const addressee = await tx.getRow(`SELECT id, username FROM users WHERE id = ?`, [addresseeId]);
      if (!addressee) {
        const err = new Error(`User with ID ${addresseeId} not found.`);
        err.status = 404;
        throw err;
      }

      // Check for existing relationship in either direction
      const existing = await tx.getRow(
        `SELECT * FROM friendships 
         WHERE (requester_id = ? AND addressee_id = ?) 
            OR (requester_id = ? AND addressee_id = ?)`,
        [requesterId, addresseeId, addresseeId, requesterId]
      );

      if (existing) {
        if (existing.status === 'accepted') {
          const err = new Error('You are already friends with this user.');
          err.status = 400;
          throw err;
        }

        if (existing.status === 'pending') {
          if (existing.requester_id === requesterId) {
            const err = new Error('A friend request has already been sent to this user.');
            err.status = 400;
            throw err;
          } else {
            const err = new Error('This user has already sent you a friend request. Please accept it instead.');
            err.status = 400;
            err.existingRequestId = existing.id;
            throw err;
          }
        }

        // If previously rejected, re-open as pending
        if (existing.status === 'rejected') {
          await tx.runQuery(
            `UPDATE friendships 
             SET requester_id = ?, addressee_id = ?, status = 'pending', updated_at = CURRENT_TIMESTAMP 
             WHERE id = ?`,
            [requesterId, addresseeId, existing.id]
          );
          return tx.getRow(`SELECT * FROM friendships WHERE id = ?`, [existing.id]);
        }
      }

      // Insert new pending friend request
      const result = await tx.runQuery(
        `INSERT INTO friendships (requester_id, addressee_id, status) VALUES (?, ?, 'pending')`,
        [requesterId, addresseeId]
      );

      return tx.getRow(`SELECT * FROM friendships WHERE id = ?`, [result.id]);
    }, { lockKeys });
  }

  /**
   * Find a friendship entry by primary ID
   */
  static async findById(id) {
    return getRow(`SELECT * FROM friendships WHERE id = ?`, [id]);
  }

  /**
   * Accept an incoming friend request
   */
  static async acceptRequest(requestId, currentUserId) {
    const request = await this.findById(requestId);
    if (!request) {
      const err = new Error('Friend request not found.');
      err.status = 404;
      throw err;
    }

    if (request.addressee_id !== currentUserId) {
      const err = new Error('You are not authorized to accept this friend request.');
      err.status = 403;
      throw err;
    }

    if (request.status === 'accepted') {
      return request;
    }

    await runQuery(
      `UPDATE friendships SET status = 'accepted', updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [requestId]
    );

    return this.findById(requestId);
  }

  /**
   * Reject an incoming friend request
   */
  static async rejectRequest(requestId, currentUserId) {
    const request = await this.findById(requestId);
    if (!request) {
      const err = new Error('Friend request not found.');
      err.status = 404;
      throw err;
    }

    if (request.addressee_id !== currentUserId) {
      const err = new Error('You are not authorized to reject this friend request.');
      err.status = 403;
      throw err;
    }

    await runQuery(
      `UPDATE friendships SET status = 'rejected', updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [requestId]
    );

    return this.findById(requestId);
  }

  /**
   * Remove a friend
   */
  static async removeFriend(userId, friendId) {
    const result = await runQuery(
      `DELETE FROM friendships 
       WHERE ((requester_id = ? AND addressee_id = ?) 
          OR (requester_id = ? AND addressee_id = ?))
         AND status = 'accepted'`,
      [userId, friendId, friendId, userId]
    );

    return result.changes > 0;
  }

  /**
   * Get all accepted friends for a user
   */
  static async getFriends(userId) {
    const friends = await getAllRows(
      `SELECT 
         u.id, 
         u.username, 
         u.bio, 
         u.created_at,
         f.id AS friendship_id,
         f.updated_at AS friends_since
       FROM friendships f
       JOIN users u ON (
         CASE 
           WHEN f.requester_id = ? THEN u.id = f.addressee_id 
           ELSE u.id = f.requester_id 
         END
       )
       WHERE (f.requester_id = ? OR f.addressee_id = ?) 
         AND f.status = 'accepted'
       ORDER BY f.updated_at DESC`,
      [userId, userId, userId]
    );

    return friends;
  }

  /**
   * Get list of friend user IDs
   */
  static async getFriendIds(userId) {
    const rows = await getAllRows(
      `SELECT 
         CASE 
           WHEN requester_id = ? THEN addressee_id 
           ELSE requester_id 
         END AS friend_id
       FROM friendships 
       WHERE (requester_id = ? OR addressee_id = ?) 
         AND status = 'accepted'`,
      [userId, userId, userId]
    );

    return rows.map((r) => r.friend_id);
  }

  /**
   * Get pending friend requests (both received and sent)
   */
  static async getFriendRequests(userId) {
    const received = await getAllRows(
      `SELECT 
         f.id AS request_id,
         f.requester_id,
         f.created_at,
         u.username AS requester_username,
         u.bio AS requester_bio
       FROM friendships f
       JOIN users u ON f.requester_id = u.id
       WHERE f.addressee_id = ? AND f.status = 'pending'
       ORDER BY f.created_at DESC`,
      [userId]
    );

    const sent = await getAllRows(
      `SELECT 
         f.id AS request_id,
         f.addressee_id,
         f.created_at,
         u.username AS addressee_username,
         u.bio AS addressee_bio
       FROM friendships f
       JOIN users u ON f.addressee_id = u.id
       WHERE f.requester_id = ? AND f.status = 'pending'
       ORDER BY f.created_at DESC`,
      [userId]
    );

    return { received, sent };
  }

  /**
   * Check status of relationship between current user and target user
   */
  static async getFriendshipStatus(userId, targetUserId) {
    if (userId === targetUserId) {
      return { status: 'self', is_friend: false };
    }

    const relationship = await getRow(
      `SELECT * FROM friendships 
       WHERE (requester_id = ? AND addressee_id = ?) 
          OR (requester_id = ? AND addressee_id = ?)`,
      [userId, targetUserId, targetUserId, userId]
    );

    if (!relationship) {
      return { status: 'none', is_friend: false };
    }

    if (relationship.status === 'accepted') {
      return {
        status: 'friends',
        is_friend: true,
        friendship_id: relationship.id,
        since: relationship.updated_at
      };
    }

    if (relationship.status === 'pending') {
      if (relationship.requester_id === userId) {
        return {
          status: 'pending_sent',
          is_friend: false,
          request_id: relationship.id
        };
      } else {
        return {
          status: 'pending_received',
          is_friend: false,
          request_id: relationship.id
        };
      }
    }

    return { status: relationship.status, is_friend: false };
  }
}

module.exports = Friendship;
