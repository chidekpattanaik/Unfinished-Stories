/**
 * Notifications Schema Migration Test Suite (SQLite real rebuild + PostgreSQL mock)
 */

const path = require('path');
const fs = require('fs');

const TEST_DB = path.resolve(__dirname, 'test_notif_migration.sqlite');
if (fs.existsSync(TEST_DB)) fs.unlinkSync(TEST_DB);
process.env.DB_PATH = TEST_DB;
process.env.DB_CLIENT = 'sqlite';
process.env.NODE_ENV = 'test';

const {
  runQuery,
  getRow,
  getAllRows,
  initializeDatabase,
  migrateNotificationsCheckConstraintPg,
  closeDatabase
} = require('../src/config/database');
const Notification = require('../src/models/Notification');

let passed = 0, failed = 0, total = 0;

function assert(condition, name) {
  total++;
  if (condition) {
    console.log(`  ✓ PASS: ${name}`);
    passed++;
  } else {
    console.error(`  ✗ FAIL: ${name}`);
    failed++;
  }
}

async function runTests() {
  console.log('\n╔═════════════════════════════════════════════════════════════╗');
  console.log('║   Notifications Schema Migration Tests (SQLite + PG)       ║');
  console.log('╚═════════════════════════════════════════════════════════════╝');

  try {
    // 1. Build legacy schema manually BEFORE initializeDatabase()
    await runQuery(`
      CREATE TABLE users (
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
    await runQuery(`
      CREATE TABLE stories (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        content TEXT NOT NULL,
        user_id INTEGER NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);
    await runQuery(`
      CREATE TABLE endings (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        content TEXT NOT NULL,
        story_id INTEGER NOT NULL,
        user_id INTEGER NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);
    await runQuery(`
      CREATE TABLE writings (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        content TEXT NOT NULL,
        type TEXT CHECK(type IN ('short_story', 'poetry', 'couplet')) NOT NULL,
        user_id INTEGER NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // Legacy like-only notifications table (note: content_subtype already includes 'continuation')
    await runQuery(`
      CREATE TABLE notifications (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        recipient_id INTEGER NOT NULL,
        actor_id INTEGER NOT NULL,
        type TEXT CHECK(type IN ('like')) NOT NULL DEFAULT 'like',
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
    await runQuery(`CREATE INDEX idx_notifications_recipient_created ON notifications (recipient_id, created_at DESC)`);
    await runQuery(`CREATE INDEX idx_notifications_recipient_unread ON notifications (recipient_id, is_read)`);

    // Seed users, story, ending, and 2 historical like notifications with custom IDs, is_read, timestamps
    await runQuery(`INSERT INTO users (id, username, email) VALUES (1, 'alice_m', 'alice_m@test.com')`);
    await runQuery(`INSERT INTO users (id, username, email) VALUES (2, 'bob_m', 'bob_m@test.com')`);
    await runQuery(`INSERT INTO stories (id, title, content, user_id) VALUES (10, 'Tie', 'Story content', 1)`);
    await runQuery(`INSERT INTO endings (id, content, story_id, user_id) VALUES (20, 'Continuation content', 10, 2)`);
    await runQuery(`INSERT INTO writings (id, title, content, type, user_id) VALUES (30, 'Poem', 'Verse', 'poetry', 1)`);

    await runQuery(`
      INSERT INTO notifications (id, recipient_id, actor_id, type, content_type, content_subtype, content_id, parent_story_id, is_read, created_at)
      VALUES (42, 1, 2, 'like', 'writing', 'poetry', 30, NULL, 1, '2026-10-01 09:00:00')
    `);
    await runQuery(`
      INSERT INTO notifications (id, recipient_id, actor_id, type, content_type, content_subtype, content_id, parent_story_id, is_read, created_at)
      VALUES (43, 1, 2, 'like', 'story', 'unfinished_story', 10, 10, 0, '2026-10-02 10:00:00')
    `);

    // Confirm legacy constraint rejects 'continuation' BEFORE migration
    let preMigrationFailed = false;
    try {
      await runQuery(`
        INSERT INTO notifications (recipient_id, actor_id, type, content_type, content_subtype, content_id, parent_story_id)
        VALUES (1, 2, 'continuation', 'ending', 'continuation', 20, 10)
      `);
    } catch {
      preMigrationFailed = true;
    }
    assert(preMigrationFailed, 'Legacy notifications table rejects type="continuation" before migration');

    // 2. Run initializeDatabase() -> triggers SQLite migration
    await initializeDatabase();

    const migratedSchema = await getRow(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'notifications'`);
    assert(Boolean(migratedSchema?.sql && /\btype\s+TEXT\s+CHECK\s*\([^)]*'continuation'[^)]*\)/i.test(migratedSchema.sql)),
      'Migrated SQLite notifications table includes "continuation" in type CHECK constraint');

    // Verify existing rows & attributes survived intact
    const existingRows = await getAllRows(`SELECT * FROM notifications ORDER BY id ASC`);
    assert(existingRows.length === 2, 'Both existing notification records survived migration');
    assert(existingRows[0].id === 42 && existingRows[0].is_read === 1 && existingRows[0].created_at === '2026-10-01 09:00:00',
      'Notification #42 preserved exact ID, read state (1), and timestamp');
    assert(existingRows[1].id === 43 && existingRows[1].is_read === 0 && existingRows[1].created_at === '2026-10-02 10:00:00',
      'Notification #43 preserved exact ID, unread state (0), and timestamp');

    // Verify indexes recreated
    const idx1 = await getRow(`SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_notifications_recipient_created'`);
    const idx2 = await getRow(`SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_notifications_recipient_unread'`);
    assert(Boolean(idx1 && idx2), 'Both notifications indexes preserved/recreated after rebuild');

    // Verify continuation notification now succeeds & deduplication works
    await Notification.createContinuationNotification({ recipientId: 1, actorId: 2, endingId: 20, storyId: 10 });
    await Notification.createContinuationNotification({ recipientId: 1, actorId: 2, endingId: 20, storyId: 10 });
    await Notification.createLikeNotification({ recipientId: 1, actorId: 2, contentType: 'writing', contentSubtype: 'poetry', contentId: 30 });

    const postRows = await getAllRows(`SELECT * FROM notifications ORDER BY id ASC`);
    assert(postRows.length === 3, 'Continuation notification inserted after migration and duplicates prevented (3 total rows)');
    const contRow = postRows.find(r => r.type === 'continuation');
    assert(Boolean(contRow && contRow.content_id === 20 && contRow.parent_story_id === 10),
      'New continuation notification stored with correct content_id and parent_story_id');

    // 3. Re-run initializeDatabase() -> idempotency check
    await initializeDatabase();
    const afterRerun = await getAllRows(`SELECT * FROM notifications ORDER BY id ASC`);
    assert(afterRerun.length === 3 && afterRerun[0].id === 42 && afterRerun[1].id === 43,
      'Running migration a second time is a safe idempotent no-op');

    // 4. PostgreSQL migration helper unit verification (mock PG client)
    console.log('\n--- PostgreSQL Constraint Migration Logic (Mock Client) ---');
    const legacyExecutedSql = [];
    const mockLegacyPgClient = {
      async query(sql) {
        legacyExecutedSql.push(sql.trim());
        if (sql.includes('FROM pg_constraint')) {
          return {
            rows: [
              { conname: 'notifications_type_check', def: "CHECK ((type = 'like'::text))" },
              { conname: 'notifications_content_subtype_check', def: "CHECK ((content_subtype = ANY (ARRAY['short_story'::text, 'continuation'::text])))" }
            ]
          };
        }
        return { rows: [] };
      }
    };
    await migrateNotificationsCheckConstraintPg(mockLegacyPgClient);
    assert(legacyExecutedSql.some(s => s.includes('DROP CONSTRAINT "notifications_type_check"')),
      'PG migration drops legacy notifications_type_check constraint');
    assert(legacyExecutedSql.some(s => s.includes("ADD CONSTRAINT notifications_type_check CHECK (type IN ('like', 'continuation'))")),
      'PG migration adds updated notifications_type_check constraint');
    assert(!legacyExecutedSql.some(s => s.includes('notifications_content_subtype_check')),
      'PG migration leaves content_subtype constraint untouched');

    const alreadyMigratedSql = [];
    const mockUpToDatePgClient = {
      async query(sql) {
        alreadyMigratedSql.push(sql.trim());
        if (sql.includes('FROM pg_constraint')) {
          return {
            rows: [
              { conname: 'notifications_type_check', def: "CHECK ((type = ANY (ARRAY['like'::text, 'continuation'::text])))" }
            ]
          };
        }
        return { rows: [] };
      }
    };
    await migrateNotificationsCheckConstraintPg(mockUpToDatePgClient);
    assert(alreadyMigratedSql.length === 1, 'PG migration skips ALTER TABLE when constraint already includes continuation');

    console.log('\n╔═════════════════════════════════════════════════════════════╗');
    console.log(`║  Results: ${passed} passed, ${failed} failed / ${total} total`);
    console.log('╚═════════════════════════════════════════════════════════════╝');
    if (failed > 0) process.exitCode = 1;
  } catch (err) {
    console.error('\nMigration test error:', err);
    process.exitCode = 1;
  } finally {
    await closeDatabase().catch(() => {});
    if (fs.existsSync(TEST_DB)) fs.unlinkSync(TEST_DB);
  }
}

runTests();
