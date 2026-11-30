const { runQuery, getRow, getAllRows, withTransaction, isPostgres } = require('../config/database');
const { parsePositiveIntId } = require('../utils/validation');

function normalizeViewerId(viewerUserId) {
  return parsePositiveIntId(viewerUserId) || -1;
}

function formatEndingRow(row) {
  if (!row) return null;
  return {
    ...row,
    likes_count: Number(row.likes_count) || 0,
    liked_by_me: Boolean(Number(row.liked_by_me))
  };
}

class Ending {
  /**
   * Submit an ending to a story
   * Relationship: Each ending belongs to exactly one story and one user
   */
  static async create({ content, story_id, user_id }) {
    const result = await runQuery(
      `INSERT INTO endings (content, story_id, user_id) VALUES (?, ?, ?)`,
      [content.trim(), story_id, user_id]
    );

    return this.findById(result.id, user_id);
  }

  /**
   * Find an ending by ID with author details and aggregate like count
   */
  static async findById(id, viewerUserId = null) {
    const viewerId = normalizeViewerId(viewerUserId);
    const ending = await getRow(`
      SELECT 
        e.id,
        e.content,
        e.story_id,
        e.user_id,
        e.created_at,
        u.username AS author_username,
        s.title AS story_title,
        COUNT(el.id) AS likes_count,
        COALESCE(MAX(CASE WHEN el.user_id = ? THEN 1 ELSE 0 END), 0) AS liked_by_me
      FROM endings e
      JOIN users u ON e.user_id = u.id
      JOIN stories s ON e.story_id = s.id
      LEFT JOIN ending_likes el ON el.ending_id = e.id
      WHERE e.id = ?
      GROUP BY e.id, e.content, e.story_id, e.user_id, e.created_at, u.username, s.title
    `, [viewerId, id]);

    return formatEndingRow(ending);
  }

  /**
   * Retrieve all endings belonging to a story with aggregate like counts
   * Relationship: One story can have many endings
   */
  static async findByStoryId(storyId, viewerUserId = null) {
    const viewerId = normalizeViewerId(viewerUserId);
    const endings = await getAllRows(`
      SELECT 
        e.id,
        e.content,
        e.story_id,
        e.user_id,
        e.created_at,
        u.username AS author_username,
        COUNT(el.id) AS likes_count,
        COALESCE(MAX(CASE WHEN el.user_id = ? THEN 1 ELSE 0 END), 0) AS liked_by_me
      FROM endings e
      JOIN users u ON e.user_id = u.id
      LEFT JOIN ending_likes el ON el.ending_id = e.id
      WHERE e.story_id = ?
      GROUP BY e.id, e.content, e.story_id, e.user_id, e.created_at, u.username
      ORDER BY e.created_at ASC
    `, [viewerId, storyId]);

    return endings.map(formatEndingRow);
  }

  /**
   * Retrieve all endings created by a specific user
   * Relationship: One user can create many endings
   */
  static async findByUserId(userId) {
    const endings = await getAllRows(`
      SELECT 
        e.id,
        e.content,
        e.story_id,
        e.user_id,
        e.created_at,
        s.title AS story_title
      FROM endings e
      JOIN stories s ON e.story_id = s.id
      WHERE e.user_id = ?
      ORDER BY e.created_at DESC
    `, [userId]);

    return endings;
  }

  /**
   * Idempotently record a like on an ending by an authenticated user.
   */
  static async likeEnding(endingId, userId) {
    return withTransaction(async (tx) => {
      const existing = await tx.getRow(`SELECT id FROM endings WHERE id = ?`, [endingId]);
      if (!existing) {
        return null;
      }

      if (isPostgres) {
        await tx.runQuery(
          `INSERT INTO ending_likes (ending_id, user_id) VALUES (?, ?) ON CONFLICT (ending_id, user_id) DO NOTHING`,
          [endingId, userId]
        );
      } else {
        await tx.runQuery(
          `INSERT OR IGNORE INTO ending_likes (ending_id, user_id) VALUES (?, ?)`,
          [endingId, userId]
        );
      }

      const countRow = await tx.getRow(
        `SELECT COUNT(*) AS count FROM ending_likes WHERE ending_id = ?`,
        [endingId]
      );

      return {
        ending_id: Number(endingId),
        likes_count: Number(countRow?.count) || 0,
        liked_by_me: true
      };
    });
  }

  /**
   * Idempotently remove a user's like from an ending.
   */
  static async unlikeEnding(endingId, userId) {
    return withTransaction(async (tx) => {
      const existing = await tx.getRow(`SELECT id FROM endings WHERE id = ?`, [endingId]);
      if (!existing) {
        return null;
      }

      await tx.runQuery(
        `DELETE FROM ending_likes WHERE ending_id = ? AND user_id = ?`,
        [endingId, userId]
      );

      const countRow = await tx.getRow(
        `SELECT COUNT(*) AS count FROM ending_likes WHERE ending_id = ?`,
        [endingId]
      );

      return {
        ending_id: Number(endingId),
        likes_count: Number(countRow?.count) || 0,
        liked_by_me: false
      };
    });
  }

  /**
   * Update an ending
   */
  static async update(id, { content }, viewerUserId = null) {
    if (content !== undefined) {
      await runQuery(`UPDATE endings SET content = ? WHERE id = ?`, [content.trim(), id]);
    }
    return this.findById(id, viewerUserId);
  }

  /**
   * Delete an ending
   */
  static async delete(id) {
    const result = await runQuery(`DELETE FROM endings WHERE id = ?`, [id]);
    return result.changes > 0;
  }
}

module.exports = Ending;
