// migration شماره ۰۶۸ — ساعت اختیاریِ انجام (شروع/پایان) روی لاگ روزانه‌ی تسک؛ هنگام تیک «انجام شد» از کارمند پرسیده می‌شود.
// روی لاگ (نه خودِ تسک) تا تسک روتین/هرروزه برای هر روز ساعت جدا داشته باشد. ستون‌ها NULL‌پذیرند؛ idempotent.
module.exports = {
  name: '068_task_log_times',
  up(db) {
    const cols = db.prepare("PRAGMA table_info('task_daily_logs')").all().map((c) => c.name);
    if (!cols.includes('start_time')) db.exec('ALTER TABLE task_daily_logs ADD COLUMN start_time TEXT');
    if (!cols.includes('end_time')) db.exec('ALTER TABLE task_daily_logs ADD COLUMN end_time TEXT');
  },
};
