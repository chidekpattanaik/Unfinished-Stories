require('dotenv').config();
const app = require('./app');
const { initializeDatabase, closeDatabase, isPostgres } = require('./config/database');

const PORT = process.env.PORT || 5000;

let server = null;
let shutdownInProgress = false;

const shutdown = async (signal) => {
  if (shutdownInProgress) return;
  shutdownInProgress = true;
  console.log(`\nReceived ${signal}. Gracefully shutting down...`);

  const forceTimer = setTimeout(() => {
    console.error('Graceful shutdown timed out; exiting forcefully.');
    process.exit(1);
  }, 10000);
  if (typeof forceTimer.unref === 'function') {
    forceTimer.unref();
  }

  try {
    if (server) {
      await new Promise((resolve) => server.close(() => resolve()));
    }
    await closeDatabase();
    console.log('HTTP server and database connections closed cleanly.');
    clearTimeout(forceTimer);
    process.exit(0);
  } catch (err) {
    console.error('Error during graceful shutdown:', err);
    clearTimeout(forceTimer);
    process.exit(1);
  }
};

const startServer = async () => {
  try {
    // Ensure database tables exist
    await initializeDatabase();

    server = app.listen(PORT, () => {
      console.log(`===============================================`);
      console.log(` Unfinished Stories Backend Server Running!     `);
      console.log(` Port:    http://localhost:${PORT}              `);
      console.log(` Env:     ${process.env.NODE_ENV || 'development'}`);
      console.log(` DB Mode: ${isPostgres ? 'PostgreSQL (DATABASE_URL)' : `SQLite (${process.env.DB_PATH || './database.sqlite'})`}`);
      console.log(`===============================================`);
    });

    process.once('SIGTERM', () => shutdown('SIGTERM'));
    process.once('SIGINT', () => shutdown('SIGINT'));
  } catch (err) {
    console.error('Failed to start server:', err);
    await closeDatabase().catch(() => {});
    process.exit(1);
  }
};

if (require.main === module) {
  startServer();
}

module.exports = {
  startServer,
  shutdown
};
