const { runQuery, getRow, getAllRows } = require('../config/database');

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

    return this.findById(result.id);
  }

  /**
   * Find an ending by ID with author details
   */
  static async findById(id) {
    const ending = await getRow(`
      SELECT 
        e.id,
        e.content,
        e.story_id,
        e.user_id,
        e.created_at,
        u.username AS author_username,
        s.title AS story_title
      FROM endings e
      JOIN users u ON e.user_id = u.id
      JOIN stories s ON e.story_id = s.id
      WHERE e.id = ?
    `, [id]);

    return ending || null;
  }

  /**
   * Retrieve all endings belonging to a story
   * Relationship: One story can have many endings
   */
  static async findByStoryId(storyId) {
    const endings = await getAllRows(`
      SELECT 
        e.id,
        e.content,
        e.story_id,
        e.user_id,
        e.created_at,
        u.username AS author_username
      FROM endings e
      JOIN users u ON e.user_id = u.id
      WHERE e.story_id = ?
      ORDER BY e.created_at ASC
    `, [storyId]);

    return endings;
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
   * Update an ending
   */
  static async update(id, { content }) {
    if (content !== undefined) {
      await runQuery(`UPDATE endings SET content = ? WHERE id = ?`, [content.trim(), id]);
    }
    return this.findById(id);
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
