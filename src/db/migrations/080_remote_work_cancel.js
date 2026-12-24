// migration شماره ۰۸۰ — افزودن وضعیت «cancelled» به نشست‌های دورکاری.
//   هدف: نشستِ «باز» (end_at IS NULL — یعنی هنوز خروج ثبت نشده) قابل لغو باشد، چه توسط خودِ کارمند و چه توسط ادمین/سرپرست،
//   بدون نیاز به گزارش تسک (که برای «پایان» عادی اجباری است). لغو هیچ رکورد رسمی‌ای نمی‌سازد و در صفِ بررسی/گزارش‌ها شرکت نمی‌کند.
//   پیاده‌سازی: end_at با همان لحظه‌ی لغو پر می‌شود (ایندکس یکتای «یک نشست باز» آزاد می‌شود تا کارمند بتواند دوباره دورکاری را شروع کند)،
//   status = 'cancelled'، و ستون‌های موجودِ reviewed_by/reviewed_at/review_note برای لغوکننده/زمان/یادداشتِ لغو استفاده می‌شوند
//   (لغو توسطِ خودِ کارمند ⇒ reviewed_by = خودش؛ منطق و audit در remoteWorkService/remoteWorkAdminService).
// SQLite امکان ALTER کردنِ CHECK را نمی‌دهد ⇒ rebuildTable با تعریفِ کاملِ فعلیِ جدول (036 + ستون‌های افزوده‌شده در 045/051/076) + 'cancelled'.
module.exports = {
  name: '080_remote_work_cancel',
  foreignKeys: false,
  up(db, { rebuildTable }) {
    const row = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'remote_work_sessions'").get();
    if (row && /'cancelled'/.test(row.sql)) return; // قبلاً اعمال شده

    rebuildTable(
      db,
      'remote_work_sessions',
      `CREATE TABLE remote_work_sessions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        work_date TEXT NOT NULL CHECK (work_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
        start_at TEXT NOT NULL,
        end_at TEXT,
        status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
        ip_address TEXT,
        auto_closed INTEGER NOT NULL DEFAULT 0 CHECK (auto_closed IN (0, 1)),
        reviewed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        reviewed_at TEXT,
        review_note TEXT CHECK (review_note IS NULL OR length(review_note) <= 500),
        approved_start_at TEXT,
        approved_end_at TEXT,
        attendance_record_id INTEGER REFERENCES attendance_records(id) ON DELETE SET NULL,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        source TEXT NOT NULL DEFAULT 'miniapp' CHECK (source IN ('miniapp', 'bot')),
        onsite_in_at TEXT,
        onsite_out_at TEXT,
        start_note TEXT,
        req_end_at TEXT,
        req_note TEXT,
        req_at TEXT,
        CHECK (end_at IS NULL OR end_at >= start_at),
        CHECK (approved_end_at IS NULL OR approved_start_at IS NULL OR approved_end_at >= approved_start_at)
      )`
    );
  },
};
