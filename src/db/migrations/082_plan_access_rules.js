// migration ۰۸۲ — دسترسی ثبت برنامه‌ی هفتگی: بستن (closed) یا باز کردن موقت (open) برای شخص/دپارتمان/تیم. فقط جدول جدید.
module.exports = {
  name: '082_plan_access_rules',
  up(db) {
    db.exec(`CREATE TABLE IF NOT EXISTS plan_access_rules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      kind TEXT NOT NULL CHECK (kind IN ('closed','open')),
      scope TEXT NOT NULL CHECK (scope IN ('user','department','team')),
      target TEXT NOT NULL,
      week_start_date TEXT,
      until_date TEXT,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_date TEXT NOT NULL,
      revoked_date TEXT
    );`);
  },
};
