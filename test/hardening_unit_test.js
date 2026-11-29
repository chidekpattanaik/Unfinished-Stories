const assert = require('assert');
const path = require('path');
const fs = require('fs');
const ConnParams = require('pg/lib/connection-parameters');
const {
  PG_INT4_MAX,
  resolveDatabaseSelection,
  buildPgPoolConfig
} = require('../src/config/pgConfig');
const {
  parsePositiveIntId,
  parsePagination
} = require('../src/utils/validation');
const {
  normalizeSqliteTimestamp,
  preflightConflictCheck,
  runImportTransaction
} = require('../scripts/migrate-cleaned-sqlite-to-pg');

// Run Friendship concurrency test in an isolated SQLite DB (never touching database.sqlite)
const CONCURRENCY_TEST_DB = path.resolve(__dirname, 'hardening_concurrency_test.sqlite');
if (fs.existsSync(CONCURRENCY_TEST_DB)) {
  fs.unlinkSync(CONCURRENCY_TEST_DB);
}

process.env.DB_CLIENT = 'sqlite';
process.env.DB_PATH = CONCURRENCY_TEST_DB;
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'hardening_unit_test_secret';

const {
  convertPlaceholders,
  initializeDatabase,
  closeDatabase,
  db
} = require('../src/config/database');
const User = require('../src/models/User');
const Friendship = require('../src/models/Friendship');

async function runHardeningTests() {
  let passed = 0;
  function check(cond, name) {
    if (!cond) throw new Error(`Assertion failed: ${name}`);
    passed++;
    console.log(`  ✓ PASS: ${name}`);
  }

  console.log('--- 1. Testing SSL Configuration & ConnectionParameters ---');
  {
    const urlWithSslMode =
      'postgresql://postgres.proj:secret@aws-0-us-east-1.pooler.supabase.com:5432/postgres?sslmode=require';
    const poolCfg = buildPgPoolConfig(urlWithSslMode, { NODE_ENV: 'production' });
    check(!('connectionString' in poolCfg), 'buildPgPoolConfig omits connectionString so pg does not overwrite ssl');
    check(
      poolCfg.ssl && poolCfg.ssl.rejectUnauthorized === false,
      'buildPgPoolConfig enforces ssl.rejectUnauthorized = false even with ?sslmode=require'
    );
    check(poolCfg.max === 5, 'Pool max defaults conservatively to 5 for Render + Session Pooler');
    check(poolCfg.connectionTimeoutMillis === 10000, 'Pool connectionTimeoutMillis defaults to 10000');
    check(poolCfg.idleTimeoutMillis === 30000, 'Pool idleTimeoutMillis defaults to 30000');

    // Verify pg's internal ConnectionParameters preserves rejectUnauthorized: false
    const cp = new ConnParams(poolCfg);
    check(
      cp.ssl && cp.ssl.rejectUnauthorized === false,
      'pg ConnectionParameters preserves ssl.rejectUnauthorized = false'
    );

    const customPoolCfg = buildPgPoolConfig(urlWithSslMode, {
      NODE_ENV: 'production',
      PG_POOL_MAX: '8',
      PG_CONNECTION_TIMEOUT_MS: '5000'
    });
    check(customPoolCfg.max === 8, 'PG_POOL_MAX env override is respected');
    check(customPoolCfg.connectionTimeoutMillis === 5000, 'PG_CONNECTION_TIMEOUT_MS env override is respected');

    const disabledSsl = buildPgPoolConfig('postgresql://user:pass@localhost:5432/localdb', {
      NODE_ENV: 'development',
      DB_SSL: 'false'
    });
    check(disabledSsl.ssl === false, 'DB_SSL=false disables SSL for local Postgres');
  }

  console.log('\n--- 2. Testing Database Selection & Test Isolation ---');
  {
    const devSqlite = resolveDatabaseSelection({ NODE_ENV: 'development', DB_PATH: './database.sqlite' });
    check(devSqlite.isPostgres === false, 'Development without DATABASE_URL selects SQLite');

    const prodPg = resolveDatabaseSelection({
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://u:p@aws-0.pooler.supabase.com:5432/postgres',
      DB_PATH: './database.sqlite'
    });
    check(prodPg.isPostgres === true, 'Production with DATABASE_URL selects PostgreSQL');

    const testSqlite = resolveDatabaseSelection({
      NODE_ENV: 'test',
      DB_PATH: './test/test.sqlite',
      DATABASE_URL: 'postgresql://u:p@aws-0.pooler.supabase.com:5432/postgres'
    });
    check(
      testSqlite.isPostgres === false,
      'NODE_ENV=test with DB_PATH and without DB_CLIENT=postgres stays on SQLite (protects DATABASE_URL)'
    );

    const explicitTestPg = resolveDatabaseSelection({
      NODE_ENV: 'test',
      DB_CLIENT: 'postgres',
      DB_PATH: './database.sqlite',
      DATABASE_URL: 'postgresql://u:p@localhost:5432/test_db'
    });
    check(
      explicitTestPg.isPostgres === true && explicitTestPg.connectionString.includes('localhost'),
      'Explicit DB_CLIENT=postgres overrides .env DB_PATH during tests'
    );

    let blockedRemoteTest = false;
    try {
      resolveDatabaseSelection({
        NODE_ENV: 'test',
        DB_CLIENT: 'postgres',
        DATABASE_URL: 'postgresql://u:p@aws-0.pooler.supabase.com:5432/postgres'
      });
    } catch (e) {
      blockedRemoteTest = e.message.includes('Refusing to run tests');
    }
    check(blockedRemoteTest, 'Tests refuse to target remote Supabase host unless ALLOW_REMOTE_TEST_DB=true');

    let blockedAmbiguousTest = false;
    try {
      resolveDatabaseSelection({
        NODE_ENV: 'test',
        DATABASE_URL: 'postgresql://u:p@localhost:5432/test_db'
      });
    } catch (e) {
      blockedAmbiguousTest = e.message.includes('Refusing ambiguous test database configuration');
    }
    check(blockedAmbiguousTest, 'Ambiguous NODE_ENV=test + DATABASE_URL without TEST_DATABASE_URL/DB_CLIENT throws');
  }

  console.log('\n--- 3. Testing Integer ID Range & Pagination Validation ---');
  {
    check(parsePositiveIntId('1') === 1, 'parsePositiveIntId accepts 1');
    check(parsePositiveIntId(String(PG_INT4_MAX)) === PG_INT4_MAX, 'parsePositiveIntId accepts PG_INT4_MAX');
    check(parsePositiveIntId('2147483648') === null, 'parsePositiveIntId rejects INT4 overflow (2147483648)');
    check(parsePositiveIntId('9999999999999') === null, 'parsePositiveIntId rejects huge numeric IDs');
    check(parsePositiveIntId('0') === null, 'parsePositiveIntId rejects 0');
    check(parsePositiveIntId('-1') === null, 'parsePositiveIntId rejects negative ID');
    check(parsePositiveIntId('12abc') === null, 'parsePositiveIntId rejects trailing letters');

    const pDefault = parsePagination({}, { defaultLimit: 10, maxLimit: 100 });
    check(pDefault.error === null && pDefault.limit === 10 && pDefault.offset === 0, 'parsePagination defaults work');

    const pClamp = parsePagination({ limit: '500', offset: '20' }, { defaultLimit: 10, maxLimit: 100 });
    check(pClamp.error === null && pClamp.limit === 100 && pClamp.offset === 20, 'parsePagination clamps limit to maxLimit');

    const pNegLimit = parsePagination({ limit: '-5' });
    check(Boolean(pNegLimit.error), 'parsePagination rejects negative limit');

    const pNegOffset = parsePagination({ offset: '-1' });
    check(Boolean(pNegOffset.error), 'parsePagination rejects negative offset');

    const pBadLimit = parsePagination({ limit: 'abc' });
    check(Boolean(pBadLimit.error), 'parsePagination rejects non-numeric limit');

    const pOverflow = parsePagination({ limit: '9999999999' });
    check(Boolean(pOverflow.error), 'parsePagination rejects INT4 overflow in limit');
  }

  console.log('\n--- 4. Testing SQL Placeholder Conversion & Timestamp Normalization ---');
  {
    check(
      convertPlaceholders("SELECT * FROM writings WHERE type = 'short_story' AND id = ? AND q = 'what?' LIMIT ?") ===
        "SELECT * FROM writings WHERE type = 'short_story' AND id = $1 AND q = 'what?' LIMIT $2",
      'convertPlaceholders ignores ? inside string literals'
    );
    check(
      normalizeSqliteTimestamp('2026-09-25 17:44:54') === '2026-09-25T17:44:54Z',
      'normalizeSqliteTimestamp converts SQLite UTC datetime to ISO-8601 Z'
    );
  }

  console.log('\n--- 5. Testing Migration Conflict Detection & Safe Rerun (Mock PG Client) ---');
  {
    const sampleUser = {
      id: 20,
      username: 'chidekpattanaik',
      email: 'chidekpattanaik@gmail.com',
      password: '$2b$10$hashedpassword',
      bio: '',
      created_at: '2026-09-25 17:44:54'
    };
    const emptySource = {
      users: [sampleUser],
      stories: [],
      endings: [],
      writings: [],
      friendships: []
    };

    // 5a. Conflicting user occupying id=20 must abort
    const conflictIdClient = {
      async query(sql) {
        if (sql.includes('FROM users')) {
          return { rows: [{ id: 20, username: 'someone_else', email: 'other@example.com' }] };
        }
        return { rows: [] };
      }
    };
    let conflictDetected = false;
    try {
      await preflightConflictCheck(conflictIdClient, emptySource);
    } catch (e) {
      conflictDetected = e.message.includes('Migration conflict for user');
    }
    check(conflictDetected, 'Preflight aborts when id=20 is occupied by a different user');

    // 5b. Conflicting username at different id must abort
    const conflictNameClient = {
      async query(sql) {
        if (sql.includes('FROM users')) {
          return { rows: [{ id: 1, username: 'chidekpattanaik', email: 'chidekpattanaik@gmail.com' }] };
        }
        return { rows: [] };
      }
    };
    let nameConflictDetected = false;
    try {
      await preflightConflictCheck(conflictNameClient, emptySource);
    } catch (e) {
      nameConflictDetected = e.message.includes('Migration conflict for user');
    }
    check(nameConflictDetected, 'Preflight aborts when username exists under a different ID');

    // 5c. Exact match rerun skips safely and syncs sequences
    let insertedUserCount = 0;
    const rerunClient = {
      async query(sql) {
        if (sql.includes('FROM users') && sql.includes('LOWER(username)')) {
          return { rows: [{ id: 20, username: 'chidekpattanaik', email: 'chidekpattanaik@gmail.com' }] };
        }
        if (sql.startsWith('INSERT INTO users')) {
          insertedUserCount++;
          return { rowCount: 1, rows: [] };
        }
        if (sql.includes('pg_get_serial_sequence')) {
          return { rows: [{ seq_name: 'public.mock_id_seq' }] };
        }
        if (sql.includes('MAX(id)')) {
          return { rows: [{ max_id: sql.includes('users') ? 20 : 0 }] };
        }
        if (sql.includes('setval')) {
          return { rows: [{ current_seq: 37 }] };
        }
        if (sql.includes('COUNT(*)')) {
          return { rows: [{ c: sql.includes('users') ? 1 : 0 }] };
        }
        return { rows: [], rowCount: 0 };
      }
    };
    const summary = await runImportTransaction(rerunClient, emptySource, { users: 37 });
    check(
      insertedUserCount === 0 && summary.skipped.users === 1 && summary.sequences.users === 37,
      'Safe rerun skips exact-matched user without error and preserves sequence sync'
    );
  }

  console.log('\n--- 6. Testing Concurrent & Reversed Friendship Requests (Isolated SQLite) ---');
  try {
    await initializeDatabase();
    const u1 = await User.create({ username: 'conc_a', email: 'conca@example.com', password: 'password123' });
    const u2 = await User.create({ username: 'conc_b', email: 'concb@example.com', password: 'password123' });
    const u3 = await User.create({ username: 'conc_c', email: 'concc@example.com', password: 'password123' });

    // 6a. Same-direction double submit concurrently (u1 -> u2 twice)
    const sameDir = await Promise.allSettled([
      Friendship.sendRequest(u1.id, u2.id),
      Friendship.sendRequest(u1.id, u2.id)
    ]);
    const sameFulfilled = sameDir.filter((r) => r.status === 'fulfilled');
    const sameRejected = sameDir.filter((r) => r.status === 'rejected');
    check(
      sameFulfilled.length === 1 && sameRejected.length === 1 && sameRejected[0].reason.status === 400,
      'Concurrent duplicate friend requests result in 1 success and 1 clean 400 rejection'
    );

    // 6b. Reversed simultaneous requests (u1 -> u3 and u3 -> u1)
    const revDir = await Promise.allSettled([
      Friendship.sendRequest(u1.id, u3.id),
      Friendship.sendRequest(u3.id, u1.id)
    ]);
    const revFulfilled = revDir.filter((r) => r.status === 'fulfilled');
    const revRejected = revDir.filter((r) => r.status === 'rejected');
    check(
      revFulfilled.length === 1 && revRejected.length === 1 && revRejected[0].reason.status === 400,
      'Concurrent reversed friend requests result in 1 pending row and 1 clean 400 rejection'
    );

    // 6c. Idempotent closeDatabase() / db.close()
    await Promise.all([
      closeDatabase(),
      closeDatabase(),
      new Promise((res, rej) => db.close((err) => (err ? rej(err) : res())))
    ]);
    check(true, 'Repeated closeDatabase() / db.close() calls are idempotent and error-free');
  } finally {
    if (fs.existsSync(CONCURRENCY_TEST_DB)) {
      try {
        fs.unlinkSync(CONCURRENCY_TEST_DB);
      } catch (_) {}
    }
  }

  console.log(`\nAll ${passed}/${passed} hardening unit & concurrency tests passed!`);
}

runHardeningTests().catch((err) => {
  console.error('Hardening test failed:', err);
  process.exit(1);
});
