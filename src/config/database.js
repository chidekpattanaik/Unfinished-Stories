const { Pool, types } = require('pg');
const path = require('path');
const { resolveDatabaseSelection, buildPgPoolConfig } = require('./pgConfig');
require('dotenv').config();

// Parse PostgreSQL INT8 / BIGINT (OID 20, returned by COUNT(*)) as JS numbers
// so aggregate counts match SQLite numeric types across API responses and tests.
types.setTypeParser(20, (val) => (val === null ? null : parseInt(val, 10)));

const { isPostgres, connectionString } = resolveDatabaseSelection(process.env);

/**
 * Convert SQLite '?' positional placeholders into PostgreSQL '$1, $2, ...'
 * while ignoring '?' inside single-quoted string literals or double-quoted identifiers.
 */
function convertPlaceholders(sql) {
  let out = '';
  let paramIndex = 1;
  let inSingleQuote = false;
  let inDoubleQuote = false;

  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    const next = sql[i + 1];

    if (ch === "'" && !inDoubleQuote) {
      if (inSingleQuote && next === "'") {
        out += "''";
        i++;
        continue;
      }
      inSingleQuote = !inSingleQuote;
      out += ch;
      continue;
    }

    if (ch === '"' && !inSingleQuote) {
      inDoubleQuote = !inDoubleQuote;
      out += ch;
      continue;
    }

    if (ch === '?' && !inSingleQuote && !inDoubleQuote) {
      out += `$${paramIndex++}`;
      continue;
    }

    out += ch;
  }

  return out;
}

let sqliteDb = null;
let pgPool = null;
let db = null;
let closePromise = null;

// Serializes SQLite write transactions on the single shared connection to prevent
// interleaved BEGIN IMMEDIATE errors under concurrent async requests.
let sqliteTxQueue = Promise.resolve();

function createPgQueryHelpers(executor) {
  const execRun = async (sql, params = []) => {
    let pgSql = convertPlaceholders(sql).trim();
    const isInsert = /^insert\s+/i.test(pgSql);
    const hasReturning = /\breturning\b/i.test(pgSql);

    if (isInsert && !hasReturning) {
      pgSql = `${pgSql.replace(/;+$/, '')} RETURNING id`;
    }

    const result = await executor.query(pgSql, params);
    return {
      id: result.rows && result.rows[0] && result.rows[0].id !== undefined ? result.rows[0].id : null,
      changes: result.rowCount || 0
    };
  };

  const execGet = async (sql, params = []) => {
    const result = await executor.query(convertPlaceholders(sql), params);
    return result.rows[0];
  };

  const execAll = async (sql, params = []) => {
    const result = await executor.query(convertPlaceholders(sql), params);
    return result.rows;
  };

  return { runQuery: execRun, getRow: execGet, getAllRows: execAll };
}

function createSqliteQueryHelpers(sqliteConn) {
  const execRun = (sql, params = []) =>
    new Promise((resolve, reject) => {
      sqliteConn.run(sql, params, function (err) {
        if (err) return reject(err);
        resolve({ id: this.lastID, changes: this.changes });
      });
    });

  const execGet = (sql, params = []) =>
    new Promise((resolve, reject) => {
      sqliteConn.get(sql, params, (err, row) => {
        if (err) return reject(err);
        resolve(row);
      });
    });

  const execAll = (sql, params = []) =>
    new Promise((resolve, reject) => {
      sqliteConn.all(sql, params, (err, rows) => {
        if (err) return reject(err);
        resolve(rows);
      });
    });

  return { runQuery: execRun, getRow: execGet, getAllRows: execAll };
}

const closeDatabase = () => {
  if (closePromise) {
    return closePromise;
  }

  closePromise = new Promise((resolve, reject) => {
    if (isPostgres) {
      if (!pgPool) return resolve();
      pgPool.end().then(resolve).catch(reject);
      return;
    }

    if (!sqliteDb) return resolve();
    sqliteDb.close((err) => (err ? reject(err) : resolve()));
  });

  return closePromise;
};

if (isPostgres) {
  pgPool = new Pool(buildPgPoolConfig(connectionString, process.env));

  pgPool.on('error', (err) => {
    console.error('Unexpected PostgreSQL pool error:', err.message);
  });

  // Compatibility wrapper so callers like test/api_test.js can invoke db.close() safely
  db = {
    pool: pgPool,
    close(callback) {
      closeDatabase()
        .then(() => {
          if (typeof callback === 'function') callback(null);
        })
        .catch((err) => {
          if (typeof callback === 'function') callback(err);
        });
    }
  };
} else {
  const sqlite3 = require('sqlite3').verbose();
  const dbPath = path.resolve(process.env.DB_PATH || './database.sqlite');
  sqliteDb = new sqlite3.Database(dbPath, (err) => {
    if (err) {
      console.error('Error connecting to SQLite database:', err.message);
    } else {
      console.log(`Connected to SQLite database at: ${dbPath}`);
    }
  });
  sqliteDb.run('PRAGMA foreign_keys = ON;');

  const rawClose = sqliteDb.close.bind(sqliteDb);
  sqliteDb.close = (callback) => {
    if (!closePromise) {
      closePromise = new Promise((resolve, reject) => {
        rawClose((err) => (err ? reject(err) : resolve()));
      });
    }
    closePromise
      .then(() => {
        if (typeof callback === 'function') callback(null);
      })
      .catch((err) => {
        if (typeof callback === 'function') callback(err);
      });
  };
  db = sqliteDb;
}

const rootHelpers = isPostgres ? createPgQueryHelpers(pgPool) : createSqliteQueryHelpers(sqliteDb);
const { runQuery, getRow, getAllRows } = rootHelpers;

/**
 * Run a callback inside an isolated database transaction.
 * On PostgreSQL, optionally acquires a transaction-scoped advisory lock on two INT4 keys
 * (e.g., canonical user ID pair) to serialize concurrent operations without table locks.
 */
const withTransaction = async (fn, { lockKeys = null } = {}) => {
  if (isPostgres) {
    const client = await pgPool.connect();
    const tx = createPgQueryHelpers(client);
    try {
      await client.query('BEGIN');
      if (Array.isArray(lockKeys) && lockKeys.length === 2) {
        await client.query('SELECT pg_advisory_xact_lock($1, $2)', [lockKeys[0], lockKeys[1]]);
      }
      const result = await fn(tx);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      try {
        await client.query('ROLLBACK');
      } catch (_) {}
      throw err;
    } finally {
      client.release();
    }
  }

  const runSerialized = async () => {
    const tx = createSqliteQueryHelpers(sqliteDb);
    await tx.runQuery('BEGIN IMMEDIATE;');
    try {
      const result = await fn(tx);
      await tx.runQuery('COMMIT;');
      return result;
    } catch (err) {
      try {
        await tx.runQuery('ROLLBACK;');
      } catch (_) {}
      throw err;
    }
  };

  const next = sqliteTxQueue.then(runSerialized, runSerialized);
  sqliteTxQueue = next.catch(() => {});
  return next;
};

/**
 * Initialize schema on the configured database engine.
 */
const initializeDatabase = async () => {
  if (isPostgres) {
    const client = await pgPool.connect();
    try {
      await client.query('BEGIN');

      await client.query(`
        CREATE TABLE IF NOT EXISTS users (
          id INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
          username TEXT UNIQUE NOT NULL,
          email TEXT UNIQUE NOT NULL,
          password TEXT,
          bio TEXT DEFAULT '',
          instagram_username TEXT DEFAULT NULL,
          google_sub TEXT,
          auth_provider TEXT NOT NULL DEFAULT 'local',
          created_at TIMESTAMPTZ DEFAULT NOW()
        )
      `);

      await client.query(`
        ALTER TABLE users ADD COLUMN IF NOT EXISTS bio TEXT DEFAULT ''
      `);

      if (process.env.ALLOW_SCHEMA_MIGRATION === 'true') {
        await client.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS instagram_username TEXT DEFAULT NULL`);
        await client.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS google_sub TEXT`);
        await client.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS auth_provider TEXT NOT NULL DEFAULT 'local'`);
        await client.query(`ALTER TABLE users ALTER COLUMN password DROP NOT NULL`);
        await client.query(`CREATE UNIQUE INDEX IF NOT EXISTS idx_users_google_sub ON users (google_sub) WHERE google_sub IS NOT NULL`);
      }

      await client.query(`
        CREATE TABLE IF NOT EXISTS stories (
          id INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
          title TEXT NOT NULL,
          content TEXT NOT NULL,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          created_at TIMESTAMPTZ DEFAULT NOW()
        )
      `);

      await client.query(`
        CREATE TABLE IF NOT EXISTS endings (
          id INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
          content TEXT NOT NULL,
          story_id INTEGER NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          created_at TIMESTAMPTZ DEFAULT NOW()
        )
      `);

      await client.query(`
        CREATE TABLE IF NOT EXISTS writings (
          id INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
          title TEXT NOT NULL,
          content TEXT NOT NULL,
          type TEXT CHECK(type IN ('short_story', 'poetry', 'couplet')) NOT NULL,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          created_at TIMESTAMPTZ DEFAULT NOW()
        )
      `);

      if (process.env.ALLOW_SCHEMA_MIGRATION === 'true') {
        const { rows: writingsCheckConstraints } = await client.query(`
          SELECT c.conname, pg_get_constraintdef(c.oid) AS def
          FROM pg_constraint c
          JOIN pg_class t ON c.conrelid = t.oid
          JOIN pg_namespace n ON n.oid = t.relnamespace
          WHERE t.relname = 'writings'
            AND n.nspname = current_schema()
            AND c.contype = 'c'
        `);

        for (const constraint of writingsCheckConstraints) {
          if (constraint.def && constraint.def.includes('short_story') && !constraint.def.includes('couplet')) {
            const safeName = constraint.conname.replace(/"/g, '""');
            await client.query(`ALTER TABLE writings DROP CONSTRAINT "${safeName}"`);
            await client.query(`ALTER TABLE writings ADD CONSTRAINT writings_type_check CHECK (type IN ('short_story', 'poetry', 'couplet'))`);
          }
        }
      }

      await client.query(`
        CREATE TABLE IF NOT EXISTS friendships (
          id INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
          requester_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          addressee_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          status TEXT CHECK(status IN ('pending', 'accepted', 'rejected')) NOT NULL DEFAULT 'pending',
          created_at TIMESTAMPTZ DEFAULT NOW(),
          updated_at TIMESTAMPTZ DEFAULT NOW(),
          UNIQUE(requester_id, addressee_id)
        )
      `);

      await client.query(`
        CREATE TABLE IF NOT EXISTS ending_likes (
          id INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
          ending_id INTEGER NOT NULL REFERENCES endings(id) ON DELETE CASCADE,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          created_at TIMESTAMPTZ DEFAULT NOW(),
          UNIQUE(ending_id, user_id)
        )
      `);

      await client.query(`
        CREATE TABLE IF NOT EXISTS content_likes (
          id INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
          content_type TEXT CHECK(content_type IN ('writing', 'story', 'ending')) NOT NULL,
          content_id INTEGER NOT NULL,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          created_at TIMESTAMPTZ DEFAULT NOW(),
          UNIQUE(content_type, content_id, user_id)
        )
      `);

      // Migrate any legacy ending_likes rows into content_likes idempotently
      await client.query(`
        INSERT INTO content_likes (content_type, content_id, user_id, created_at)
        SELECT 'ending', ending_id, user_id, created_at FROM ending_likes
        ON CONFLICT (content_type, content_id, user_id) DO NOTHING
      `);

      await client.query(`
        CREATE TABLE IF NOT EXISTS notifications (
          id INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
          recipient_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          actor_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          type TEXT CHECK(type IN ('like', 'continuation')) NOT NULL DEFAULT 'like',
          content_type TEXT CHECK(content_type IN ('writing', 'story', 'ending')) NOT NULL,
          content_subtype TEXT CHECK(content_subtype IN ('short_story', 'poetry', 'couplet', 'unfinished_story', 'continuation')) NOT NULL,
          content_id INTEGER NOT NULL,
          parent_story_id INTEGER DEFAULT NULL,
          is_read BOOLEAN NOT NULL DEFAULT FALSE,
          created_at TIMESTAMPTZ DEFAULT NOW(),
          UNIQUE(recipient_id, actor_id, type, content_type, content_id)
        )
      `);

      // Safely upgrade existing notifications.type CHECK constraint if it only allows 'like'
      await migrateNotificationsCheckConstraintPg(client);

      // Secondary and lookup indexes for PostgreSQL performance
      await client.query(`CREATE INDEX IF NOT EXISTS idx_users_lower_email ON users (LOWER(email))`);
      await client.query(`CREATE INDEX IF NOT EXISTS idx_users_lower_username ON users (LOWER(username))`);
      await client.query(`CREATE INDEX IF NOT EXISTS idx_stories_user_id ON stories (user_id)`);
      await client.query(`CREATE INDEX IF NOT EXISTS idx_endings_story_id ON endings (story_id)`);
      await client.query(`CREATE INDEX IF NOT EXISTS idx_endings_user_id ON endings (user_id)`);
      await client.query(`CREATE INDEX IF NOT EXISTS idx_writings_user_id ON writings (user_id)`);
      await client.query(`CREATE INDEX IF NOT EXISTS idx_writings_type_created ON writings (type, created_at DESC)`);
      await client.query(`CREATE INDEX IF NOT EXISTS idx_friendships_requester_id ON friendships (requester_id)`);
      await client.query(`CREATE INDEX IF NOT EXISTS idx_friendships_addressee_id ON friendships (addressee_id)`);
      await client.query(`CREATE INDEX IF NOT EXISTS idx_ending_likes_ending_id ON ending_likes (ending_id)`);
      await client.query(`CREATE INDEX IF NOT EXISTS idx_ending_likes_user_id ON ending_likes (user_id)`);
      await client.query(`CREATE INDEX IF NOT EXISTS idx_content_likes_target ON content_likes (content_type, content_id)`);
      await client.query(`CREATE INDEX IF NOT EXISTS idx_content_likes_user_id ON content_likes (user_id)`);
      await client.query(`CREATE INDEX IF NOT EXISTS idx_notifications_recipient_created ON notifications (recipient_id, created_at DESC)`);
      await client.query(`CREATE INDEX IF NOT EXISTS idx_notifications_recipient_unread ON notifications (recipient_id, is_read)`);

      await client.query('COMMIT');
      console.log('PostgreSQL database tables and indexes initialized successfully.');
    } catch (err) {
      await client.query('ROLLBACK');
      console.error('Failed to initialize PostgreSQL database tables:', err);
      throw err;
    } finally {
      client.release();
    }
    return;
  }

  try {
    // 1. Users table (includes bio, optional Instagram handle, and Google auth identity)
    await runQuery(`
      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT UNIQUE NOT NULL,
        email TEXT UNIQUE NOT NULL,
        password TEXT,
        bio TEXT DEFAULT '',
        instagram_username TEXT DEFAULT NULL,
        google_sub TEXT,
        auth_provider TEXT NOT NULL DEFAULT 'local',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // Ensure additive columns exist if upgrading an existing SQLite database
    for (const ddl of [
      `ALTER TABLE users ADD COLUMN bio TEXT DEFAULT ''`,
      `ALTER TABLE users ADD COLUMN instagram_username TEXT DEFAULT NULL`,
      `ALTER TABLE users ADD COLUMN google_sub TEXT`,
      `ALTER TABLE users ADD COLUMN auth_provider TEXT NOT NULL DEFAULT 'local'`
    ]) {
      try {
        await runQuery(ddl);
      } catch (e) {
        // Column already exists - ignore error
      }
    }

    await runQuery(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_users_google_sub
      ON users (google_sub)
      WHERE google_sub IS NOT NULL
    `);

    // 2. Stories table (unfinished stories)
    // Relationship: One user can create many stories
    await runQuery(`
      CREATE TABLE IF NOT EXISTS stories (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        content TEXT NOT NULL,
        user_id INTEGER NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      )
    `);

    // 3. Endings table
    // Relationships:
    // - One story can have many endings
    // - One user can create many endings
    // - Each ending belongs to exactly one story and one user
    await runQuery(`
      CREATE TABLE IF NOT EXISTS endings (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        content TEXT NOT NULL,
        story_id INTEGER NOT NULL,
        user_id INTEGER NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (story_id) REFERENCES stories(id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      )
    `);

    // 4. Writings table (for completed Short Stories, Poetry & Couplets)
    // Kept separate from unfinished stories
    // type IN ('short_story', 'poetry', 'couplet')
    await runQuery(`
      CREATE TABLE IF NOT EXISTS writings (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        content TEXT NOT NULL,
        type TEXT CHECK(type IN ('short_story', 'poetry', 'couplet')) NOT NULL,
        user_id INTEGER NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      )
    `);

    const existingWritingsTable = await getRow(
      `SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'writings'`
    );
    if (existingWritingsTable && existingWritingsTable.sql && !existingWritingsTable.sql.includes('couplet')) {
      await runQuery(`PRAGMA foreign_keys = OFF`);
      try {
        await withTransaction(async () => {
          await runQuery(`
            CREATE TABLE writings_new (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              title TEXT NOT NULL,
              content TEXT NOT NULL,
              type TEXT CHECK(type IN ('short_story', 'poetry', 'couplet')) NOT NULL,
              user_id INTEGER NOT NULL,
              created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
              FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            )
          `);
          await runQuery(`
            INSERT INTO writings_new (id, title, content, type, user_id, created_at)
            SELECT id, title, content, type, user_id, created_at FROM writings
          `);
          await runQuery(`DROP TABLE writings`);
          await runQuery(`ALTER TABLE writings_new RENAME TO writings`);
        });
      } finally {
        await runQuery(`PRAGMA foreign_keys = ON`);
      }
    }

    // 5. Friendships table
    // Tracks friend requests and established friendships between users
    await runQuery(`
      CREATE TABLE IF NOT EXISTS friendships (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        requester_id INTEGER NOT NULL,
        addressee_id INTEGER NOT NULL,
        status TEXT CHECK(status IN ('pending', 'accepted', 'rejected')) NOT NULL DEFAULT 'pending',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (requester_id) REFERENCES users(id) ON DELETE CASCADE,
        FOREIGN KEY (addressee_id) REFERENCES users(id) ON DELETE CASCADE,
        UNIQUE(requester_id, addressee_id)
      )
    `);

    // 6. Ending Likes table (preserved for compatibility)
    await runQuery(`
      CREATE TABLE IF NOT EXISTS ending_likes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        ending_id INTEGER NOT NULL,
        user_id INTEGER NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (ending_id) REFERENCES endings(id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        UNIQUE(ending_id, user_id)
      )
    `);
    await runQuery(`CREATE INDEX IF NOT EXISTS idx_ending_likes_ending_id ON ending_likes (ending_id)`);
    await runQuery(`CREATE INDEX IF NOT EXISTS idx_ending_likes_user_id ON ending_likes (user_id)`);

    // 7. Unified Content Likes table (covers writings: short_story/poetry/couplet, stories, and endings)
    await runQuery(`
      CREATE TABLE IF NOT EXISTS content_likes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        content_type TEXT CHECK(content_type IN ('writing', 'story', 'ending')) NOT NULL,
        content_id INTEGER NOT NULL,
        user_id INTEGER NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        UNIQUE(content_type, content_id, user_id)
      )
    `);
    await runQuery(`CREATE INDEX IF NOT EXISTS idx_content_likes_target ON content_likes (content_type, content_id)`);
    await runQuery(`CREATE INDEX IF NOT EXISTS idx_content_likes_user_id ON content_likes (user_id)`);

    // Migrate any legacy ending_likes rows into content_likes idempotently
    await runQuery(`
      INSERT OR IGNORE INTO content_likes (content_type, content_id, user_id, created_at)
      SELECT 'ending', ending_id, user_id, created_at FROM ending_likes
    `);

    // 8. Notifications table (likes and continuation submissions)
    await runQuery(`
      CREATE TABLE IF NOT EXISTS notifications (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        recipient_id INTEGER NOT NULL,
        actor_id INTEGER NOT NULL,
        type TEXT CHECK(type IN ('like', 'continuation')) NOT NULL DEFAULT 'like',
        content_type TEXT CHECK(content_type IN ('writing', 'story', 'ending')) NOT NULL,
        content_subtype TEXT CHECK(content_subtype IN ('short_story', 'poetry', 'couplet', 'unfinished_story', 'continuation')) NOT NULL,
        content_id INTEGER NOT NULL,
        parent_story_id INTEGER DEFAULT NULL,
        is_read INTEGER NOT NULL DEFAULT 0,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (recipient_id) REFERENCES users(id) ON DELETE CASCADE,
        FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE CASCADE,
        UNIQUE(recipient_id, actor_id, type, content_type, content_id)
      )
    `);

    const existingNotificationsTable = await getRow(
      `SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'notifications'`
    );
    if (
      existingNotificationsTable &&
      existingNotificationsTable.sql &&
      !/\btype\s+TEXT\s+CHECK\s*\([^)]*'continuation'[^)]*\)/i.test(existingNotificationsTable.sql)
    ) {
      await runQuery(`PRAGMA foreign_keys = OFF`);
      try {
        await withTransaction(async (tx) => {
          await tx.runQuery(`DROP TABLE IF EXISTS notifications_new`);
          await tx.runQuery(`
            CREATE TABLE notifications_new (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              recipient_id INTEGER NOT NULL,
              actor_id INTEGER NOT NULL,
              type TEXT CHECK(type IN ('like', 'continuation')) NOT NULL DEFAULT 'like',
              content_type TEXT CHECK(content_type IN ('writing', 'story', 'ending')) NOT NULL,
              content_subtype TEXT CHECK(content_subtype IN ('short_story', 'poetry', 'couplet', 'unfinished_story', 'continuation')) NOT NULL,
              content_id INTEGER NOT NULL,
              parent_story_id INTEGER DEFAULT NULL,
              is_read INTEGER NOT NULL DEFAULT 0,
              created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
              FOREIGN KEY (recipient_id) REFERENCES users(id) ON DELETE CASCADE,
              FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE CASCADE,
              UNIQUE(recipient_id, actor_id, type, content_type, content_id)
            )
          `);
          await tx.runQuery(`
            INSERT INTO notifications_new (
              id, recipient_id, actor_id, type, content_type, content_subtype,
              content_id, parent_story_id, is_read, created_at
            )
            SELECT
              id, recipient_id, actor_id, type, content_type, content_subtype,
              content_id, parent_story_id, is_read, created_at
            FROM notifications
          `);
          await tx.runQuery(`DROP TABLE notifications`);
          await tx.runQuery(`ALTER TABLE notifications_new RENAME TO notifications`);
        });
      } finally {
        await runQuery(`PRAGMA foreign_keys = ON`);
      }
    }

    await runQuery(`CREATE INDEX IF NOT EXISTS idx_notifications_recipient_created ON notifications (recipient_id, created_at DESC)`);
    await runQuery(`CREATE INDEX IF NOT EXISTS idx_notifications_recipient_unread ON notifications (recipient_id, is_read)`);

    console.log('Database tables initialized successfully (users, stories, endings, writings, friendships, ending_likes, content_likes, notifications).');
  } catch (err) {
    console.error('Failed to initialize database tables:', err);
    throw err;
  }
};

/**
 * Idempotently migrate PostgreSQL notifications.type CHECK constraint
 * from like-only to ('like', 'continuation') without dropping existing data.
 */
async function migrateNotificationsCheckConstraintPg(client) {
  const { rows: notifConstraints } = await client.query(`
    SELECT c.conname, pg_get_constraintdef(c.oid) AS def
    FROM pg_constraint c
    JOIN pg_class t ON c.conrelid = t.oid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE t.relname = 'notifications'
      AND n.nspname = current_schema()
      AND c.contype = 'c'
  `);

  for (const constraint of notifConstraints) {
    const def = constraint.def || '';
    const isTypeConstraint = /\btype\b/i.test(def) && !/content_type|content_subtype/i.test(def);
    if (isTypeConstraint && !def.includes('continuation')) {
      const safeName = constraint.conname.replace(/"/g, '""');
      await client.query(`ALTER TABLE notifications DROP CONSTRAINT "${safeName}"`);
      await client.query(`ALTER TABLE notifications ADD CONSTRAINT notifications_type_check CHECK (type IN ('like', 'continuation'))`);
    }
  }
}

module.exports = {
  db,
  pgPool,
  isPostgres,
  convertPlaceholders,
  runQuery,
  getRow,
  getAllRows,
  withTransaction,
  initializeDatabase,
  migrateNotificationsCheckConstraintPg,
  closeDatabase
};
