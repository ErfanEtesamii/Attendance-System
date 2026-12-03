// دستگاه‌های اپ آلارم اندروید: توکن بلند (فقط هش ذخیره می‌شود) که با کد یک‌بارمصرف بات صادر می‌شود.
module.exports = {
  name: '070_app_devices',
  up(db) {
    db.exec(`CREATE TABLE IF NOT EXISTS app_devices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      device_name TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      last_seen_at TEXT,
      revoked_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_app_devices_user ON app_devices (user_id);`);
  },
};
