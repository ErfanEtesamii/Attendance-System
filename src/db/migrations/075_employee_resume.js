// رزومه‌ی کارمند (پنل ← پروفایل ← «اطلاعات و ویرایش»): یک سند JSON برای هر کارمند + نتیجه‌ی آزمون MBTI.
// فیلدها را خودِ کارمند (یا ادمین) پر می‌کند؛ هیچ مقداری از قبل حدس زده نمی‌شود.
module.exports = {
  name: '075_employee_resume',
  up(db) {
    db.exec(`CREATE TABLE IF NOT EXISTS employee_resume (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      data TEXT NOT NULL DEFAULT '{}',
      mbti_type TEXT,
      mbti_scores TEXT,
      mbti_at TEXT,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_by INTEGER
    );`);
  },
};
