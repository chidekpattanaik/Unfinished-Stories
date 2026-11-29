/**
 * One-time, strictly read-only Supabase PostgreSQL connectivity check.
 *
 * - Loads .env via dotenv
 * - Verifies DATABASE_URL is present and DB_CLIENT === 'postgres'
 * - Uses pg.Pool + buildPgPoolConfig() from src/config/pgConfig.js
 * - Executes ONLY: SELECT 1 AS ok
 * - Never prints credentials, URLs, passwords, or secrets
 * - Closes pool cleanly without touching SQLite or modifying any schema/data
 */

require('dotenv').config();
const { Pool } = require('pg');
const { buildPgPoolConfig } = require('../src/config/pgConfig');

function sanitizeErrorMessage(err) {
  const raw = err && err.message ? String(err.message) : 'Unknown error';
  return raw.replace(/postgres(?:ql)?:\/\/\S+/gi, '[REDACTED_URL]');
}

async function checkConnection() {
  if (!process.env.DATABASE_URL || !String(process.env.DATABASE_URL).trim()) {
    console.error('Connection check aborted: DATABASE_URL is not set.');
    process.exit(1);
  }

  if (String(process.env.DB_CLIENT || '').trim() !== 'postgres') {
    console.error('Connection check aborted: DB_CLIENT must be set to "postgres".');
    process.exit(1);
  }

  const poolConfig = buildPgPoolConfig(process.env.DATABASE_URL, process.env);
  const pool = new Pool(poolConfig);

  try {
    const result = await pool.query('SELECT 1 AS ok');
    console.log('PostgreSQL connection succeeded.');
    console.log('Query result:', JSON.stringify(result.rows[0]));
  } catch (err) {
    console.error('PostgreSQL connection failed:', sanitizeErrorMessage(err));
    if (err && err.code) {
      console.error('Error code:', err.code);
    }
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

checkConnection();
