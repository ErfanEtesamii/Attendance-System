// «زنگ فوری» مدیر/مالک برای اپ اندروید: به همه‌ی همکارانِ حاضر در شرکت همان لحظه زنگ می‌خورد (اپ با long-poll می‌گیرد).
module.exports = {
  name: '073_app_rings',
  up(db) {
    db.exec(`CREATE TABLE IF NOT EXISTS app_rings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      body TEXT NOT NULL DEFAULT '',
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );`);
  },
};
