const { runQuery, getRow, getAllRows, withTransaction } = require('../config/database');
const Like = require('./Like');

class Writing {
  /**
   * Create a new short story or poem
   * @param {Object} params
   * @param {string} params.title
   * @param {string} params.content
   * @param {'short_story' | 'poetry'} params.type
   * @param {number} params.user_id
   */
  static async create({ title = '', content, type, user_id }) {
    if (!['short_story', 'poetry', 'couplet'].includes(type)) {
      throw new Error("Invalid writing type. Must be 'short_story', 'poetry', or 'couplet'.");
    }

    const normalizedTitle = typeof title === 'string' ? title.trim() : '';

    const result = await runQuery(
      `INSERT INTO writings (title, content, type, user_id) VALUES (?, ?, ?, ?)`,
      [normalizedTitle, content.trim(), type, user_id]
    );

    return this.findById(result.id);
  }

  /**
   * Find a writing by its primary ID with aggregate like stats
   */
  static async findById(id, viewerUserId = null) {
    const writing = await getRow(
      `SELECT 
         w.id,
         w.title,
         w.content,
         w.type,
         w.user_id,
         w.created_at,
         u.username AS author_username,
         u.bio AS author_bio
       FROM writings w
       JOIN users u ON w.user_id = u.id
       WHERE w.id = ?`,
      [id]
    );

    if (!writing) return null;
    const stats = await Like.getStats('writing', writing.id, viewerUserId);
    return {
      ...writing,
      likes_count: stats.likes_count,
      liked_by_me: stats.liked_by_me
    };
  }

  /**
   * Find all writings, optionally filtered by type ('short_story' or 'poetry')
   */
  static async findAll({ type = null, limit = 50, offset = 0 } = {}) {
    let sql = `
      SELECT 
        w.id,
        w.title,
        w.content,
        w.type,
        w.user_id,
        w.created_at,
        u.username AS author_username
      FROM writings w
      JOIN users u ON w.user_id = u.id
    `;
    const params = [];

    if (type) {
      sql += ` WHERE w.type = ?`;
      params.push(type);
    }

    sql += ` ORDER BY w.created_at DESC LIMIT ? OFFSET ?`;
    params.push(limit, offset);

    return getAllRows(sql, params);
  }

  /**
   * Find writings created by a specific user
   */
  static async findByUserId(userId, type = null) {
    let sql = `
      SELECT 
        w.id,
        w.title,
        w.content,
        w.type,
        w.user_id,
        w.created_at,
        u.username AS author_username
      FROM writings w
      JOIN users u ON w.user_id = u.id
      WHERE w.user_id = ?
    `;
    const params = [userId];

    if (type) {
      sql += ` AND w.type = ?`;
      params.push(type);
    }

    sql += ` ORDER BY w.created_at DESC`;

    return getAllRows(sql, params);
  }

  /**
   * Find recent writings of a specific type (or all)
   */
  static async findRecent({ type = null, limit = 10 } = {}) {
    let sql = `
      SELECT 
        w.id,
        w.title,
        w.content,
        w.type,
        w.user_id,
        w.created_at,
        u.username AS author_username
      FROM writings w
      JOIN users u ON w.user_id = u.id
    `;
    const params = [];

    if (type) {
      sql += ` WHERE w.type = ?`;
      params.push(type);
    }

    sql += ` ORDER BY w.created_at DESC LIMIT ?`;
    params.push(limit);

    return getAllRows(sql, params);
  }

  /**
   * Find featured / sample writings across short stories and poetry
   */
  static async findFeatured(limit = 6) {
    return getAllRows(
      `SELECT 
        w.id,
        w.title,
        w.content,
        w.type,
        w.user_id,
        w.created_at,
        u.username AS author_username
       FROM writings w
       JOIN users u ON w.user_id = u.id
       ORDER BY RANDOM()
       LIMIT ?`,
      [limit]
    );
  }

  /**
   * Find writings from a list of user IDs (used for friends feed)
   */
  static async findFromUsers(userIds, limit = 20) {
    if (!userIds || userIds.length === 0) return [];

    const placeholders = userIds.map(() => '?').join(', ');
    const sql = `
      SELECT 
        w.id,
        w.title,
        w.content,
        w.type,
        w.user_id,
        w.created_at,
        u.username AS author_username,
        'writing' AS item_type
      FROM writings w
      JOIN users u ON w.user_id = u.id
      WHERE w.user_id IN (${placeholders})
      ORDER BY w.created_at DESC
      LIMIT ?
    `;

    return getAllRows(sql, [...userIds, limit]);
  }

  /**
   * Update a writing (short story or poem)
   */
  static async update(id, { title, content, type }) {
    const fields = [];
    const params = [];

    if (title !== undefined) {
      fields.push('title = ?');
      params.push(title.trim());
    }
    if (content !== undefined) {
      fields.push('content = ?');
      params.push(content.trim());
    }
    if (type !== undefined) {
      if (!['short_story', 'poetry', 'couplet'].includes(type)) {
        throw new Error("Invalid writing type. Must be 'short_story', 'poetry', or 'couplet'.");
      }
      fields.push('type = ?');
      params.push(type);
    }

    if (fields.length === 0) {
      return this.findById(id);
    }

    params.push(id);
    await runQuery(`UPDATE writings SET ${fields.join(', ')} WHERE id = ?`, params);
    return this.findById(id);
  }

  /**
   * Delete a writing and its likes
   */
  static async delete(id) {
    return withTransaction(async (tx) => {
      await tx.runQuery(
        `DELETE FROM notifications WHERE content_type = 'writing' AND content_id = ?`,
        [id]
      );
      await tx.runQuery(
        `DELETE FROM content_likes WHERE content_type = 'writing' AND content_id = ?`,
        [id]
      );
      const result = await tx.runQuery(`DELETE FROM writings WHERE id = ?`, [id]);
      return result.changes > 0;
    });
  }

  /**
   * Count total writings (short stories, poetry, couplets)
   */
  static async countTotal() {
    const row = await getRow(`SELECT COUNT(*) AS count FROM writings`);
    return Number(row?.count) || 0;
  }
}

module.exports = Writing;
