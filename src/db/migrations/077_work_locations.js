// migration شماره ۰۷۷ — ثبت تردد با لوکیشن (جایگزین تشخیص IP).
//   work_locations  : محدوده‌های مجاز که مدیر/مالک در تنظیمات تعریف می‌کند (مرکز + شعاع).
//   location_grants : مجوز کوتاه‌مدتِ «داخل محدوده» برای هر کاربر (یک ردیف)؛ فقط سرور بعد از بررسی مختصات می‌سازد.
module.exports = {
  name: '077_work_locations',
  up(db) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS work_locations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        latitude REAL NOT NULL CHECK (latitude BETWEEN -90 AND 90),
        longitude REAL NOT NULL CHECK (longitude BETWEEN -180 AND 180),
        radius_m INTEGER NOT NULL CHECK (radius_m > 0),
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TABLE IF NOT EXISTS location_grants (
        user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        location_id INTEGER NOT NULL REFERENCES work_locations(id) ON DELETE CASCADE,
        accuracy_m REAL,
        distance_m REAL NOT NULL,
        expires_at TEXT NOT NULL
      );
    `);
  },
};
