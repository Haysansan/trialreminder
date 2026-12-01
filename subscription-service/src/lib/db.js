// MySQL connection pool and start-up schema creation. Each service owns its
// own database and never reads another service's database.
const mysql = require('mysql2/promise');
const logger = require('./logger');

function createPool() {
  return mysql.createPool({
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    waitForConnections: true,
    connectionLimit: 10,
    connectTimeout: 5000,
    timezone: 'Z',
    dateStrings: ['DATE'],
    // MySQL 8.4 logs in with caching_sha2_password, which needs TLS (or an
    // insecure RSA key fetch). The server's certificate is self-signed and the
    // database is only reachable on the private Docker network, so it is
    // encrypted but not verified.
    ssl: { rejectUnauthorized: false },
  });
}

// The database container may still be starting, so retry for about a minute.
async function initSchema(pool, statements, { attempts = 30, delayMs = 2000 } = {}) {
  for (let i = 1; i <= attempts; i += 1) {
    try {
      for (const sql of statements) await pool.query(sql);
      logger.info('database schema ready');
      return;
    } catch (err) {
      if (i === attempts) throw err;
      logger.warn({ err: err.code || err.message, attempt: i }, 'database not ready, retrying');
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
}

module.exports = { createPool, initSchema };
