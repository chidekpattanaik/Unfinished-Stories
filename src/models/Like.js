const { getRow, withTransaction, isPostgres } = require('../config/database');
const { parsePositiveIntId } = require('../utils/validation');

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
      const existing = await tx.getRow(`SELECT id FROM ${table} WHERE id = ?`, [id]);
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
}

module.exports = Like;
