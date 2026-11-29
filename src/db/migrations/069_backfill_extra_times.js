// migration شماره ۰۶۹ — «کار خارج از برنامه»هایی که ساعتشان در نسخه‌ی اولیه روی خودِ تسک (plan_tasks) ذخیره شده بود،
// به لاگ روزانه (start_time/end_time، migration ۰۶۸) منتقل می‌شوند تا همان‌جا که ساعتِ انجام نمایش داده می‌شود دیده شوند. idempotent.
module.exports = {
  name: '069_backfill_extra_times',
  up(db) {
    db.exec(`UPDATE task_daily_logs
      SET start_time = (SELECT t.scheduled_start_time FROM plan_tasks t WHERE t.id = task_daily_logs.task_id),
          end_time = (SELECT t.urgent_deadline_time FROM plan_tasks t WHERE t.id = task_daily_logs.task_id)
      WHERE status = 'done' AND start_time IS NULL AND end_time IS NULL
        AND task_id IN (SELECT id FROM plan_tasks WHERE system_key = 'out_of_plan' AND is_urgent = 0 AND scheduled_start_time IS NOT NULL AND urgent_deadline_time IS NOT NULL)`);
  },
};
