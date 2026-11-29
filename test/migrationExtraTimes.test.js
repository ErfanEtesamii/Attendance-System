const { resetDb, cleanup } = require('./helpers/testEnv');
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const F = require('./helpers/factories');

describe('migration 069: انتقال ساعت کارهای خارج از برنامه به لاگ', () => {
  let db; before(() => { db = resetDb(); }); after(cleanup);
  test('ساعتِ ذخیره‌شده روی تسک به لاگ کپی می‌شود؛ دوباره اجرا بی‌اثر است', () => {
    const u = F.makeUser({}); const plans = require('../src/repositories/weeklyPlanRepository'); const logs = require('../src/repositories/taskLogRepository');
    const plan = plans.getOrCreate(u.id, '2026-11-28');
    const a = plans.addTask(plan.id, { title: 'الف', plannedDate: '2026-11-29', systemKey: 'out_of_plan', scheduledStartTime: '09:00', urgentDeadlineTime: '10:00' });
    const b = plans.addTask(plan.id, { title: 'ب', plannedDate: '2026-11-29', systemKey: 'out_of_plan' });
    logs.upsert({ taskId: a.id, userId: u.id, logDate: '2026-11-29', status: 'done' });
    logs.upsert({ taskId: b.id, userId: u.id, logDate: '2026-11-29', status: 'done' });
    const m = require('../src/db/migrations/069_backfill_extra_times');
    m.up(db); m.up(db);
    assert.equal(logs.findByTaskDate(a.id, '2026-11-29').start_time, '09:00');
    assert.equal(logs.findByTaskDate(a.id, '2026-11-29').end_time, '10:00');
    assert.equal(logs.findByTaskDate(b.id, '2026-11-29').start_time, null);
  });
});
