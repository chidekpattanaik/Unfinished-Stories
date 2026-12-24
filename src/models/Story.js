const { runQuery, getRow, getAllRows, withTransaction } = require('../config/database');
const Like = require('./Like');

class Story {
  /**
   * Create a new unfinished story
   * Relationship: Belongs to one user (author)
   */
  static async create({ title, content, user_id }) {
    const result = await runQuery(
      `INSERT INTO stories (title, content, user_id) VALUES (?, ?, ?)`,
      [title.trim(), content.trim(), user_id]
    );

    return this.findById(result.id);
  }

  /**
   * Get all stories with author information and count of submitted endings
   */
  static async findAll() {
    const stories = await getAllRows(`
      SELECT 
        s.id,
        s.title,
        s.content,
        s.user_id,
        s.created_at,
        u.username AS author_username,
        COUNT(e.id) AS endings_count
      FROM stories s
      JOIN users u ON s.user_id = u.id
      LEFT JOIN endings e ON s.id = e.story_id
      GROUP BY s.id, u.username
      ORDER BY s.created_at DESC
    `);
    return stories;
  }

  /**
   * Find a single story by ID with author details and aggregate like stats
   */
  static async findById(id, viewerUserId = null) {
    const story = await getRow(`
      SELECT 
        s.id,
        s.title,
        s.content,
        s.user_id,
        s.created_at,
        u.username AS author_username,
        COUNT(e.id) AS endings_count
      FROM stories s
      JOIN users u ON s.user_id = u.id
      LEFT JOIN endings e ON s.id = e.story_id
      WHERE s.id = ?
      GROUP BY s.id, u.username
    `, [id]);

    if (!story) return null;
    const stats = await Like.getStats('story', story.id, viewerUserId);
    return {
      ...story,
      likes_count: stats.likes_count,
      liked_by_me: stats.liked_by_me
    };
  }

  /**
   * Find all stories created by a specific user
   * Relationship: One user can create many stories
   */
  static async findByUserId(userId) {
    const stories = await getAllRows(`
      SELECT 
        s.id,
        s.title,
        s.content,
        s.user_id,
        s.created_at,
        u.username AS author_username,
        COUNT(e.id) AS endings_count
      FROM stories s
      JOIN users u ON s.user_id = u.id
      LEFT JOIN endings e ON s.id = e.story_id
      WHERE s.user_id = ?
      GROUP BY s.id, u.username
      ORDER BY s.created_at DESC
    `, [userId]);

    return stories;
  }

  /**
   * Find recent unfinished stories
   */
  static async findRecent(limit = 10) {
    const stories = await getAllRows(`
      SELECT 
        s.id,
        s.title,
        s.content,
        s.user_id,
        s.created_at,
        u.username AS author_username,
        COUNT(e.id) AS endings_count
      FROM stories s
      JOIN users u ON s.user_id = u.id
      LEFT JOIN endings e ON s.id = e.story_id
      GROUP BY s.id, u.username
      ORDER BY s.created_at DESC
      LIMIT ?
    `, [limit]);
    return stories;
  }

  /**
   * Find stories created by a list of user IDs (for friends feed)
   */
  static async findFromUsers(userIds, limit = 20) {
    if (!userIds || userIds.length === 0) return [];

    const placeholders = userIds.map(() => '?').join(', ');
    const sql = `
      SELECT 
        s.id,
        s.title,
        s.content,
        s.user_id,
        s.created_at,
        u.username AS author_username,
        COUNT(e.id) AS endings_count,
        'unfinished_story' AS item_type
      FROM stories s
      JOIN users u ON s.user_id = u.id
      LEFT JOIN endings e ON s.id = e.story_id
      WHERE s.user_id IN (${placeholders})
      GROUP BY s.id, u.username
      ORDER BY s.created_at DESC
      LIMIT ?
    `;

    return getAllRows(sql, [...userIds, limit]);
  }

  /**
   * Update an unfinished story
   */
  static async update(id, { title, content }) {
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

    if (fields.length === 0) {
      return this.findById(id);
    }

    params.push(id);
    await runQuery(`UPDATE stories SET ${fields.join(', ')} WHERE id = ?`, params);
    return this.findById(id);
  }

  /**
   * Delete an unfinished story (also deletes associated endings and content_likes)
   */
  static async delete(id) {
    return withTransaction(async (tx) => {
      await tx.runQuery(
        `DELETE FROM notifications WHERE (content_type = 'story' AND content_id = ?) OR (content_type = 'ending' AND parent_story_id = ?)`,
        [id, id]
      );
      await tx.runQuery(
        `DELETE FROM content_likes WHERE content_type = 'ending' AND content_id IN (SELECT id FROM endings WHERE story_id = ?)`,
        [id]
      );
      await tx.runQuery(
        `DELETE FROM content_likes WHERE content_type = 'story' AND content_id = ?`,
        [id]
      );
      const result = await tx.runQuery(`DELETE FROM stories WHERE id = ?`, [id]);
      return result.changes > 0;
    });
  }

  /**
   * Count total unfinished stories
   */
  static async countTotal() {
    const row = await getRow(`SELECT COUNT(*) AS count FROM stories`);
    return Number(row?.count) || 0;
  }
}

module.exports = Story;
