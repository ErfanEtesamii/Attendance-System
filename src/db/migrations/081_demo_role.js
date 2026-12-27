// migration ۰۸۱ — نقش «demo» (ادمین دمو: فقط‌خواندنی، فقط پنل سایت) + هش کد ورود آن.
module.exports = {
  name: '081_demo_role',
  foreignKeys: false,
  up(db, { rebuildTable }) {
    const row = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='users'").get();
    if (!row || !row.sql) throw new Error('جدول users پیدا نشد.');
    if (!/'demo'/.test(row.sql)) {
      const next = row.sql.replace(
        /CHECK\s*\(\s*role\s+IN\s*\(([^)]*)\)\s*\)/i,
        (_m, list) => `CHECK (role IN (${list.trim()}, 'demo'))`
      );
      if (next === row.sql) throw new Error('CHECK نقش در تعریف جدول users پیدا نشد.');
      rebuildTable(db, 'users', next);
    }
    db.exec(`CREATE TABLE IF NOT EXISTS demo_access (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      code_hash TEXT NOT NULL UNIQUE
    )`);
  },
};
