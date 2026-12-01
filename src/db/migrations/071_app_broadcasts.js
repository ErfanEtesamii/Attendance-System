// آلارم یک‌باره‌ی مدیر برای اپ اندروید (مثلاً «جلسه ساعت ۱۱»): فقط به همکارانِ حاضر در شرکت در لحظه‌ی آلارم می‌خورد.
module.exports = {
  name: '071_app_broadcasts',
  up(db) {
    db.exec(`CREATE TABLE IF NOT EXISTS app_broadcasts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      body TEXT NOT NULL DEFAULT '',
      fire_date TEXT NOT NULL,
      fire_time TEXT NOT NULL,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      cancelled_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_app_broadcasts_date ON app_broadcasts (fire_date);`);
  },
};
