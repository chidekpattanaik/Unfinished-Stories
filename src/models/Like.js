const { getRow, getAllRows, withTransaction, isPostgres } = require('../config/database');
const { parsePositiveIntId } = require('../utils/validation');
const Notification = require('./Notification');

const VALID_CONTENT_TYPES = ['writing', 'story', 'ending'];

const TARGET_TABLES = {
  writing: 'writings',
  story: 'stories',
  ending: 'endings'
};

function assertValidContentType(contentType) {
  if (!VALID_CONTENT_TYPES.includes(contentType)) {
    throw new Error(`Invalid content_type: ${contentType}`);
  }
}

class Like {
  /**
   * Retrieve aggregate like count and viewer like state for a single item.
   */
  static async getStats(contentType, contentId, viewerUserId = null) {
    assertValidContentType(contentType);
    const id = parsePositiveIntId(contentId);
    if (!id) return { likes_count: 0, liked_by_me: false };

    const viewerId = parsePositiveIntId(viewerUserId) || -1;
    const row = await getRow(
      `SELECT
         COUNT(*) AS likes_count,
         COALESCE(MAX(CASE WHEN user_id = ? THEN 1 ELSE 0 END), 0) AS liked_by_me
       FROM content_likes
       WHERE content_type = ? AND content_id = ?`,
      [viewerId, contentType, id]
    );

    return {
      likes_count: Number(row?.likes_count) || 0,
      liked_by_me: Boolean(Number(row?.liked_by_me))
    };
  }

  /**
   * Idempotently record a like on any supported content item ('writing' | 'story' | 'ending').
   * Returns null when the target item does not exist.
   */
  static async like(contentType, contentId, userId) {
    assertValidContentType(contentType);
    const id = parsePositiveIntId(contentId);
    const uid = parsePositiveIntId(userId);
    if (!id || !uid) return null;

    const table = TARGET_TABLES[contentType];

    return withTransaction(async (tx) => {
      let existing = null;
      let ownerId = null;
      let contentSubtype = null;
      let parentStoryId = null;

      if (contentType === 'writing') {
        existing = await tx.getRow(`SELECT id, user_id, type FROM writings WHERE id = ?`, [id]);
        if (existing) {
          ownerId = existing.user_id;
          contentSubtype = existing.type;
        }
      } else if (contentType === 'story') {
        existing = await tx.getRow(`SELECT id, user_id FROM stories WHERE id = ?`, [id]);
        if (existing) {
          ownerId = existing.user_id;
          contentSubtype = 'unfinished_story';
          parentStoryId = existing.id;
        }
      } else if (contentType === 'ending') {
        existing = await tx.getRow(`SELECT id, user_id, story_id FROM endings WHERE id = ?`, [id]);
        if (existing) {
          ownerId = existing.user_id;
          contentSubtype = 'continuation';
          parentStoryId = existing.story_id;
        }
      }

      if (!existing) {
        return null;
      }

      if (isPostgres) {
        await tx.runQuery(
          `INSERT INTO content_likes (content_type, content_id, user_id) VALUES (?, ?, ?) ON CONFLICT (content_type, content_id, user_id) DO NOTHING`,
          [contentType, id, uid]
        );
      } else {
        await tx.runQuery(
          `INSERT OR IGNORE INTO content_likes (content_type, content_id, user_id) VALUES (?, ?, ?)`,
          [contentType, id, uid]
        );
      }

      if (ownerId && contentSubtype && ownerId !== uid) {
        await Notification.createLikeNotification({
          recipientId: ownerId,
          actorId: uid,
          contentType,
          contentSubtype,
          contentId: id,
          parentStoryId
        }, tx);
      }

      const countRow = await tx.getRow(
        `SELECT COUNT(*) AS count FROM content_likes WHERE content_type = ? AND content_id = ?`,
        [contentType, id]
      );

      const result = {
        content_type: contentType,
        content_id: id,
        likes_count: Number(countRow?.count) || 0,
        liked_by_me: true
      };
      if (contentType === 'ending') {
        result.ending_id = id;
      }
      return result;
    });
  }

  /**
   * Idempotently remove a user's like from any supported content item.
   * Returns null when the target item does not exist.
   */
  static async unlike(contentType, contentId, userId) {
    assertValidContentType(contentType);
    const id = parsePositiveIntId(contentId);
    const uid = parsePositiveIntId(userId);
    if (!id || !uid) return null;

    const table = TARGET_TABLES[contentType];

    return withTransaction(async (tx) => {
      const existing = await tx.getRow(`SELECT id FROM ${table} WHERE id = ?`, [id]);
      if (!existing) {
        return null;
      }

      await tx.runQuery(
        `DELETE FROM content_likes WHERE content_type = ? AND content_id = ? AND user_id = ?`,
        [contentType, id, uid]
      );

      const countRow = await tx.getRow(
        `SELECT COUNT(*) AS count FROM content_likes WHERE content_type = ? AND content_id = ?`,
        [contentType, id]
      );

      const result = {
        content_type: contentType,
        content_id: id,
        likes_count: Number(countRow?.count) || 0,
        liked_by_me: false
      };
      if (contentType === 'ending') {
        result.ending_id = id;
      }
      return result;
    });
  }

  /**
   * Retrieve paginated public list of users who liked a content item.
   * Exposes only public profile fields (username, bio, liked_at).
   */
  static async getLikers(contentType, contentId, { limit = 50, offset = 0 } = {}) {
    assertValidContentType(contentType);
    const id = parsePositiveIntId(contentId);
    if (!id) return null;

    const table = TARGET_TABLES[contentType];
    const existing = await getRow(`SELECT id FROM ${table} WHERE id = ?`, [id]);
    if (!existing) {
      return null;
    }

    const totalRow = await getRow(
      `SELECT COUNT(*) AS count
       FROM content_likes cl
       JOIN users u ON cl.user_id = u.id
       WHERE cl.content_type = ? AND cl.content_id = ?`,
      [contentType, id]
    );
    const total = Number(totalRow?.count) || 0;

    const rows = await getAllRows(
      `SELECT
         u.username,
         u.bio,
         cl.created_at AS liked_at
       FROM content_likes cl
       JOIN users u ON cl.user_id = u.id
       WHERE cl.content_type = ? AND cl.content_id = ?
       ORDER BY cl.created_at DESC, cl.id DESC
       LIMIT ? OFFSET ?`,
      [contentType, id, limit, offset]
    );

    const likers = rows.map((r) => ({
      username: r.username,
      bio: r.bio || '',
      liked_at: r.liked_at
    }));

    return {
      content_type: contentType,
      content_id: id,
      total,
      count: likers.length,
      limit,
      offset,
      has_more: offset + likers.length < total,
      likers
    };
  }
}

module.exports = Like;
module.exports.VALID_CONTENT_TYPES = VALID_CONTENT_TYPES;
