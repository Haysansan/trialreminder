// stats_db access: cached summaries per user and month.
const schema = [
  `CREATE TABLE IF NOT EXISTS summaries (
    user_id INT NOT NULL,
    month CHAR(7) NOT NULL,
    data JSON NOT NULL,
    computed_at DATETIME NOT NULL,
    PRIMARY KEY (user_id, month)
  )`,
];

function createRepo(pool) {
  return {
    ping: () => pool.query('SELECT 1'),

    async getSummary(userId, month) {
      const [rows] = await pool.query('SELECT data, computed_at FROM summaries WHERE user_id = ? AND month = ?', [userId, month]);
      if (!rows[0]) return null;
      const { data } = rows[0];
      return {
        data: typeof data === 'string' ? JSON.parse(data) : data,
        computedAt: new Date(rows[0].computed_at).toISOString(),
      };
    },

    async saveSummary(userId, month, data, computedAt) {
      await pool.query(
        `INSERT INTO summaries (user_id, month, data, computed_at) VALUES (?, ?, ?, ?) AS new
         ON DUPLICATE KEY UPDATE data = new.data, computed_at = new.computed_at`,
        [userId, month, JSON.stringify(data), computedAt],
      );
    },
  };
}

module.exports = { schema, createRepo };
