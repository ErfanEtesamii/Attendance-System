// migration شماره ۰۷۹ — ساعت مفیدِ دستی در «ثبت دستی رکورد تردد».
//   شماره‌ی ۰۷۸ مخصوص نسخه‌ی بله است (078_bale_user_id).
//   manual_effective_minutes : دقیقه؛ NULL = محاسبه‌ی خودکار (رفتار قبلی). اگر مقدار داشته باشد همان «ساعت مفید» روز است.
//   trigger : اگر ساعت ورود/خروج رکورد بعداً عوض شود، مقدار دستی پاک می‌شود تا عدد کهنه روی ساعت‌های جدید نماند.
module.exports = {
  name: '079_manual_effective_minutes',
  up(db, { columnsOf }) {
    if (!columnsOf(db, 'attendance_records').includes('manual_effective_minutes')) {
      db.exec('ALTER TABLE attendance_records ADD COLUMN manual_effective_minutes INTEGER');
    }
    db.exec(`
      CREATE TRIGGER IF NOT EXISTS trg_attendance_clear_manual_effective
      AFTER UPDATE OF check_in_time, check_out_time ON attendance_records
      WHEN OLD.check_in_time IS NOT NEW.check_in_time OR OLD.check_out_time IS NOT NEW.check_out_time
      BEGIN
        UPDATE attendance_records SET manual_effective_minutes = NULL WHERE id = NEW.id;
      END;
    `);
  },
};
