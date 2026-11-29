const { parse: parsePgConnectionString } = require('pg-connection-string');

const PG_INT4_MAX = 2147483647;

function parsePoolInt(rawValue, fallback, min, max) {
  if (rawValue === undefined || rawValue === null || String(rawValue).trim() === '') {
    return fallback;
  }
  const str = String(rawValue).trim();
  if (!/^\d+$/.test(str)) {
    return fallback;
  }
  const parsed = Number(str);
  if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) {
    return fallback;
  }
  return parsed;
}

/**
 * Determine which database engine and connection source to use.
 * - Explicit DB_CLIENT ('sqlite' | 'postgres') always takes precedence.
 * - Under NODE_ENV=test without DB_CLIENT, uses TEST_DATABASE_URL (if set) or SQLite DB_PATH,
 *   never silently connecting to a production DATABASE_URL from .env.
 * - Under NODE_ENV=test, refuses remote Supabase hosts unless ALLOW_REMOTE_TEST_DB=true.
 */
function resolveDatabaseSelection(env = process.env) {
  const client = env.DB_CLIENT ? String(env.DB_CLIENT).trim().toLowerCase() : '';
  const nodeEnv = env.NODE_ENV ? String(env.NODE_ENV).trim().toLowerCase() : 'development';

  if (client && client !== 'sqlite' && client !== 'postgres') {
    throw new Error(`Unsupported DB_CLIENT "${env.DB_CLIENT}". Expected "sqlite" or "postgres".`);
  }

  let usePostgres = false;
  let connectionString = '';

  if (client === 'sqlite') {
    usePostgres = false;
  } else if (client === 'postgres') {
    connectionString = (nodeEnv === 'test' && env.TEST_DATABASE_URL) ? env.TEST_DATABASE_URL : (env.DATABASE_URL || '');
    if (!connectionString) {
      throw new Error('DB_CLIENT is set to postgres, but DATABASE_URL is missing.');
    }
    usePostgres = true;
  } else if (nodeEnv === 'test') {
    if (env.TEST_DATABASE_URL) {
      usePostgres = true;
      connectionString = env.TEST_DATABASE_URL;
    } else if (env.DB_PATH) {
      usePostgres = false;
    } else if (env.DATABASE_URL) {
      throw new Error(
        'Refusing ambiguous test database configuration: NODE_ENV=test with DATABASE_URL set. ' +
        'Set TEST_DATABASE_URL, DB_CLIENT=postgres, or DB_CLIENT=sqlite with DB_PATH.'
      );
    } else {
      usePostgres = false;
    }
  } else {
    usePostgres = Boolean(env.DATABASE_URL);
    connectionString = env.DATABASE_URL || '';
  }

  if (
    usePostgres &&
    nodeEnv === 'test' &&
    connectionString.toLowerCase().includes('supabase') &&
    env.ALLOW_REMOTE_TEST_DB !== 'true'
  ) {
    throw new Error(
      'Refusing to run tests (NODE_ENV=test) against a remote Supabase database. ' +
      'Use a local PostgreSQL test database or SQLite.'
    );
  }

  return {
    isPostgres: usePostgres,
    connectionString
  };
}

/**
 * Build explicit pg.Pool options without passing `connectionString`, so pg's
 * ConnectionParameters cannot re-parse `?sslmode=require` and overwrite our `ssl` config.
 */
function buildPgPoolConfig(connectionString, env = process.env) {
  if (!connectionString) {
    throw new Error('PostgreSQL connection string is required.');
  }

  const parsed = parsePgConnectionString(connectionString);
  const sslMode = String(parsed.sslmode || '').toLowerCase();
  const dbSslEnv = env.DB_SSL !== undefined ? String(env.DB_SSL).trim().toLowerCase() : '';
  const nodeEnv = env.NODE_ENV ? String(env.NODE_ENV).trim().toLowerCase() : 'development';

  let ssl;
  if (dbSslEnv === 'false' || sslMode === 'disable') {
    ssl = false;
  } else if (sslMode === 'verify-full' && parsed.ssl && parsed.ssl.ca) {
    ssl = parsed.ssl;
  } else {
    const requiresSsl =
      dbSslEnv === 'true' ||
      nodeEnv === 'production' ||
      connectionString.toLowerCase().includes('supabase') ||
      Boolean(sslMode);
    ssl = requiresSsl ? { rejectUnauthorized: false } : false;
  }

  const config = {
    host: parsed.host || 'localhost',
    port: parsed.port ? parseInt(parsed.port, 10) : 5432,
    user: parsed.user,
    password: parsed.password,
    database: parsed.database || 'postgres',
    ssl,
    // Conservative pool defaults for a small Render web service + Supabase Session Pooler
    max: parsePoolInt(env.PG_POOL_MAX, 5, 1, 20),
    idleTimeoutMillis: parsePoolInt(env.PG_IDLE_TIMEOUT_MS, 30000, 1000, 300000),
    connectionTimeoutMillis: parsePoolInt(env.PG_CONNECTION_TIMEOUT_MS, 10000, 1000, 60000),
    keepAlive: true,
    keepAliveInitialDelayMillis: 10000
  };

  if (parsed.options) {
    config.options = parsed.options;
  }

  return config;
}

module.exports = {
  PG_INT4_MAX,
  parsePoolInt,
  resolveDatabaseSelection,
  buildPgPoolConfig
};
