const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { runQuery, getRow, getAllRows, withTransaction } = require('../config/database');
const { parsePositiveIntId } = require('../utils/validation');

function sanitizeGoogleUsernameBase(name, email) {
  const localPart = typeof email === 'string' && email.includes('@') ? email.split('@')[0] : '';
  const source = (name || localPart || 'writer').toLowerCase();
  let base = source.replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '').replace(/_+/g, '_');
  if (base.length < 3) {
    base = `${base || 'writer'}_ink`.slice(0, 12);
  }
  return base.slice(0, 20);
}

class User {
  /**
   * Create a new user with hashed password
   */
  static async create({ username, email, password }) {
    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(password, salt);

    const result = await runQuery(
      `INSERT INTO users (username, email, password, auth_provider) VALUES (?, ?, ?, 'local')`,
      [username.trim(), email.trim().toLowerCase(), hashedPassword]
    );

    return this.findById(result.id);
  }

  /**
   * Create a new user authenticated via Google Identity Services with conflict-safe unique username generation
   */
  static async createGoogleUser({ usernameBase, email, googleSub }) {
    const normalizedEmail = String(email).trim().toLowerCase();
    const base = sanitizeGoogleUsernameBase(usernameBase, normalizedEmail);

    for (let attempt = 0; attempt < 8; attempt++) {
      let candidate = base;
      if (attempt === 1) {
        candidate = `${base}_2`.slice(0, 30);
      } else if (attempt > 1) {
        const suffix = crypto.randomBytes(2).toString('hex');
        candidate = `${base.slice(0, 24)}_${suffix}`;
      }

      const existing = await this.findByUsername(candidate);
      if (existing) continue;

      try {
        const result = await runQuery(
          `INSERT INTO users (username, email, password, google_sub, auth_provider) VALUES (?, ?, NULL, ?, 'google')`,
          [candidate, normalizedEmail, googleSub]
        );
        return this.findById(result.id);
      } catch (err) {
        const msg = String(err?.message || '').toLowerCase();
        // Handle legacy SQLite NOT NULL constraint on password without weakening local auth checks
        if (msg.includes('users.password') && msg.includes('not null')) {
          const result = await runQuery(
            `INSERT INTO users (username, email, password, google_sub, auth_provider) VALUES (?, ?, '!oauth_google_only!', ?, 'google')`,
            [candidate, normalizedEmail, googleSub]
          );
          return this.findById(result.id);
        }
        // Retry on username collision, propagate email/google_sub conflicts to controller
        if ((err?.code === '23505' || msg.includes('unique')) && msg.includes('username')) {
          continue;
        }
        throw err;
      }
    }

    throw new Error('Could not generate a unique username for Google account.');
  }

  /**
   * Find user by ID
   */
  static async findById(id) {
    const user = await getRow(
      `SELECT id, username, email, bio, instagram_username, google_sub, auth_provider, created_at FROM users WHERE id = ?`,
      [id]
    );
    return user ? this.sanitize(user) : null;
  }

  /**
   * Find raw user record by ID (includes password & google_sub for auth checks)
   */
  static async findAuthRecordById(id) {
    const user = await getRow(`SELECT * FROM users WHERE id = ?`, [id]);
    return user || null;
  }

  /**
   * Find user by Google subject ID (`sub`)
   */
  static async findByGoogleSub(googleSub) {
    if (!googleSub) return null;
    const user = await getRow(
      `SELECT * FROM users WHERE google_sub = ?`,
      [String(googleSub).trim()]
    );
    return user || null;
  }

  /**
   * Atomically link a Google `sub` to an existing unlinked local account
   */
  static async linkGoogleSub(userId, googleSub) {
    const result = await runQuery(
      `UPDATE users SET google_sub = ?, auth_provider = 'local+google' WHERE id = ? AND google_sub IS NULL`,
      [String(googleSub).trim(), userId]
    );
    if (!result || result.changes === 0) {
      return null;
    }
    return this.findById(userId);
  }

  /**
   * Find user by Email (includes password for authentication check)
   */
  static async findByEmail(email) {
    const user = await getRow(
      `SELECT * FROM users WHERE LOWER(email) = LOWER(?)`,
      [email.trim()]
    );
    return user || null;
  }

  /**
   * Find user by Username (includes password for authentication check)
   */
  static async findByUsername(username) {
    const user = await getRow(
      `SELECT * FROM users WHERE LOWER(username) = LOWER(?)`,
      [username.trim()]
    );
    return user || null;
  }

  /**
   * Find user by either email or username
   */
  static async findByEmailOrUsername(identifier) {
    const cleanId = identifier.trim().toLowerCase();
    const user = await getRow(
      `SELECT * FROM users WHERE LOWER(email) = ? OR LOWER(username) = ?`,
      [cleanId, cleanId]
    );
    return user || null;
  }

  /**
   * Update user profile fields (bio, optional instagram_username, optional username)
   */
  static async updateProfile(id, { bio, instagram_username, username } = {}) {
    const fields = [];
    const params = [];

    if (bio !== undefined) {
      fields.push('bio = ?');
      params.push(String(bio).trim());
    }
    if (instagram_username !== undefined) {
      fields.push('instagram_username = ?');
      params.push(instagram_username);
    }
    if (username !== undefined) {
      fields.push('username = ?');
      params.push(String(username).trim());
    }

    if (fields.length > 0) {
      params.push(id);
      await runQuery(`UPDATE users SET ${fields.join(', ')} WHERE id = ?`, params);
    }

    return this.findById(id);
  }

  /**
   * Update user bio (preserved convenience wrapper)
   */
  static async updateBio(id, bio) {
    return this.updateProfile(id, { bio });
  }

  /**
   * Permanently delete a user and all dependent records inside an atomic transaction.
   */
  static async deleteAccount(id) {
    const userId = parsePositiveIntId(id);
    if (userId === null) {
      return null;
    }

    return withTransaction(async (tx) => {
      const existing = await tx.getRow(
        `SELECT id, username FROM users WHERE id = ?`,
        [userId]
      );
      if (!existing) {
        return null;
      }

      await tx.runQuery(
        `DELETE FROM friendships WHERE requester_id = ? OR addressee_id = ?`,
        [userId, userId]
      );
      await tx.runQuery(
        `DELETE FROM notifications WHERE recipient_id = ? OR actor_id = ?`,
        [userId, userId]
      );
      await tx.runQuery(
        `DELETE FROM content_likes WHERE user_id = ?`,
        [userId]
      );
      await tx.runQuery(
        `DELETE FROM content_likes WHERE content_type = 'writing' AND content_id IN (SELECT id FROM writings WHERE user_id = ?)`,
        [userId]
      );
      await tx.runQuery(
        `DELETE FROM content_likes WHERE content_type = 'story' AND content_id IN (SELECT id FROM stories WHERE user_id = ?)`,
        [userId]
      );
      await tx.runQuery(
        `DELETE FROM content_likes WHERE content_type = 'ending' AND content_id IN (SELECT id FROM endings WHERE user_id = ? OR story_id IN (SELECT id FROM stories WHERE user_id = ?))`,
        [userId, userId]
      );
      await tx.runQuery(
        `DELETE FROM ending_likes WHERE user_id = ?`,
        [userId]
      );
      await tx.runQuery(
        `DELETE FROM ending_likes WHERE ending_id IN (SELECT id FROM endings WHERE user_id = ? OR story_id IN (SELECT id FROM stories WHERE user_id = ?))`,
        [userId, userId]
      );
      await tx.runQuery(
        `DELETE FROM endings WHERE user_id = ?`,
        [userId]
      );
      await tx.runQuery(
        `DELETE FROM endings WHERE story_id IN (SELECT id FROM stories WHERE user_id = ?)`,
        [userId]
      );
      await tx.runQuery(
        `DELETE FROM stories WHERE user_id = ?`,
        [userId]
      );
      await tx.runQuery(
        `DELETE FROM writings WHERE user_id = ?`,
        [userId]
      );

      const deletedUser = await tx.runQuery(
        `DELETE FROM users WHERE id = ?`,
        [userId]
      );
      if (!deletedUser || deletedUser.changes === 0) {
        return null;
      }

      return { id: existing.id, username: existing.username };
    });
  }

  /**
   * Retrieve complete public profile of a user:
   * - username, bio, optional instagram_username
   * - their short stories, poems, couplets
   * - their unfinished stories & submitted endings
   */
  static async getPublicProfile(idOrUsername) {
    let user;
    const raw = String(idOrUsername).trim();
    const numericId = parsePositiveIntId(idOrUsername);
    if (numericId !== null) {
      user = await getRow(
        `SELECT id, username, bio, instagram_username, created_at FROM users WHERE id = ?`,
        [numericId]
      );
    } else {
      user = await getRow(
        `SELECT id, username, bio, instagram_username, created_at FROM users WHERE LOWER(username) = LOWER(?)`,
        [raw]
      );
    }

    if (!user) return null;

    // 1. Their short stories
    const shortStories = await getAllRows(
      `SELECT id, title, content, type, user_id, created_at 
       FROM writings 
       WHERE user_id = ? AND type = 'short_story' 
       ORDER BY created_at DESC`,
      [user.id]
    );

    // 2. Their poems
    const poems = await getAllRows(
      `SELECT id, title, content, type, user_id, created_at 
       FROM writings 
       WHERE user_id = ? AND type = 'poetry' 
       ORDER BY created_at DESC`,
      [user.id]
    );

    // 2b. Their couplets
    const couplets = await getAllRows(
      `SELECT id, title, content, type, user_id, created_at 
       FROM writings 
       WHERE user_id = ? AND type = 'couplet' 
       ORDER BY created_at DESC`,
      [user.id]
    );

    // 3. Their unfinished stories (with ending counts)
    const unfinishedStories = await getAllRows(
      `SELECT s.id, s.title, s.content, s.user_id, s.created_at, COUNT(e.id) AS endings_count
       FROM stories s
       LEFT JOIN endings e ON s.id = e.story_id
       WHERE s.user_id = ?
       GROUP BY s.id, s.title, s.content, s.user_id, s.created_at
       ORDER BY s.created_at DESC`,
      [user.id]
    );

    // 4. Their submitted endings
    const submittedEndings = await getAllRows(
      `SELECT e.id, e.content, e.story_id, e.created_at, s.title AS story_title
       FROM endings e
       JOIN stories s ON e.story_id = s.id
       WHERE e.user_id = ?
       ORDER BY e.created_at DESC`,
      [user.id]
    );

    return {
      id: user.id,
      username: user.username,
      bio: user.bio || '',
      instagram_username: user.instagram_username || null,
      created_at: user.created_at,
      short_stories: shortStories,
      poems: poems,
      couplets: couplets,
      unfinished_stories: unfinishedStories,
      submitted_endings: submittedEndings
    };
  }

  /**
   * Count total registered writers on the platform
   */
  static async countTotalWriters() {
    const row = await getRow(`SELECT COUNT(*) AS count FROM users`);
    return Number(row?.count) || 0;
  }

  /**
   * Discover writers: returns users with their writings count and bio.
   * When limit is null, returns all matching registered writers without truncation.
   */
  static async getDiscoverableWriters(limit = 10, currentUserId = null) {
    const params = [];
    let sql = `
      SELECT 
        u.id, 
        u.username, 
        u.bio, 
        u.instagram_username,
        u.created_at,
        (SELECT COUNT(*) FROM writings w WHERE w.user_id = u.id AND w.type = 'short_story') AS short_stories_count,
        (SELECT COUNT(*) FROM writings w WHERE w.user_id = u.id AND w.type = 'poetry') AS poems_count,
        (SELECT COUNT(*) FROM writings w WHERE w.user_id = u.id AND w.type = 'couplet') AS couplets_count,
        (SELECT COUNT(*) FROM stories s WHERE s.user_id = u.id) AS unfinished_stories_count,
        (SELECT COUNT(*) FROM endings e WHERE e.user_id = u.id) AS endings_count
      FROM users u
    `;

    if (currentUserId) {
      sql += ` WHERE u.id != ?`;
      params.push(currentUserId);
    }

    sql += ` ORDER BY u.created_at DESC`;

    if (limit !== null && limit !== undefined) {
      sql += ` LIMIT ?`;
      params.push(limit);
    }

    const writers = await getAllRows(sql, params);
    return writers;
  }

  /**
   * Compare candidate password with stored hash safely
   */
  static async comparePassword(candidatePassword, hashedPassword) {
    if (!hashedPassword || typeof hashedPassword !== 'string' || !hashedPassword.startsWith('$2')) {
      return false;
    }
    return bcrypt.compare(candidatePassword, hashedPassword);
  }

  /**
   * Remove sensitive fields before returning to client
   */
  static sanitize(user) {
    if (!user) return null;
    const { password, google_sub, ...rest } = user;
    return {
      ...rest,
      instagram_username: rest.instagram_username || null,
      auth_provider: rest.auth_provider || 'local',
      google_linked: Boolean(google_sub || rest.auth_provider === 'google' || rest.auth_provider === 'local+google')
    };
  }
}

module.exports = User;

