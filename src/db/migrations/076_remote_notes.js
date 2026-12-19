// migration شماره ۰۷۶ — یادداشت ورود و درخواست اصلاح ساعت خروج در نشست‌های دورکاری.
//   start_note : توضیح اختیاری کارمند هنگام ورود («امروز روی چه کاری/کجا هستم»)؛ حداکثر ۲۰۰ نویسه (سمت سرویس تمیز می‌شود).
//   req_end_at / req_note / req_at : «درخواست اصلاح ساعت خروج» (مثلاً خروج فراموش‌شده)؛ فقط درخواست است و هیچ ساعتی را عوض نمی‌کند،
//     سرپرست با «اصلاح ساعت» تصمیم می‌گیرد. idempotent: ستون‌های موجود دوباره ساخته نمی‌شوند.
module.exports = {
  name: '076_remote_notes',
  up(db) {
    const have = new Set(db.prepare("PRAGMA table_info('remote_work_sessions')").all().map((c) => c.name));
    for (const col of ['start_note', 'req_end_at', 'req_note', 'req_at']) {
      if (!have.has(col)) db.exec(`ALTER TABLE remote_work_sessions ADD COLUMN ${col} TEXT;`);
    }
  },
};
