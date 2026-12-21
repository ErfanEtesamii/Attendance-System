// ساعت اختیاریِ تسک‌های عادی برنامه‌ی هفتگی: ذخیره (کارمند)، افزودن/ویرایش (مدیر)، اعتبارسنجی، حذف ساعت
const { resetDb, cleanup } = require('./helpers/testEnv');
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const F = require('./helpers/factories');
const { zonedTimeToUtc } = require('../src/utils/time');

describe('ساعت اختیاریِ تسک برنامه‌ی هفتگی', () => {
  let svc; let admin; let boss; let u;
  const NOW = zonedTimeToUtc('2026-08-02', '10:00', 'Asia/Tehran');
  before(() => {
    resetDb();
    svc = require('../src/services/weeklyPlanService');
    admin = require('../src/services/weeklyPlanAdminService');
    boss = F.makeUser({ role: 'manager' });
    u = F.makeUser({ managerId: boss.id });
  });
  after(cleanup);

  test('بدون ساعت مثل قبل؛ با ساعت ذخیره و برگردانده می‌شود؛ پاک‌کردن ساعت', () => {
    let r = svc.saveDraft(u, 'next', [{ title: 'الف' }, { title: 'ب', startTime: '09:00', endTime: '10:30' }], { now: NOW });
    assert.equal(r.ok === false, false, JSON.stringify(r));
    const a = r.tasks.find((t) => t.title === 'الف'); const b = r.tasks.find((t) => t.title === 'ب');
    assert.equal(a.startTime, null); assert.equal(b.startTime, '09:00'); assert.equal(b.endTime, '10:30');
    r = svc.saveDraft(u, 'next', [{ id: a.id, title: 'الف', startTime: '', endTime: '' }, { id: b.id, title: 'ب', startTime: '', endTime: '' }], { now: NOW });
    assert.equal(r.tasks.find((t) => t.title === 'ب').startTime, null);
  });

  test('ناقص، معکوس و قالب نامعتبر رد می‌شود', () => {
    for (const bad of [{ startTime: '09:00' }, { endTime: '10:00' }, { startTime: '11:00', endTime: '10:00' }, { startTime: '9:00', endTime: '10:00' }, { startTime: '25:00', endTime: '26:00' }]) {
      const r = svc.saveDraft(u, 'next', [{ title: 'ج', ...bad }], { now: NOW });
      assert.equal(r.code, 'INVALID_TIME', JSON.stringify(bad));
    }
  });

  test('مدیر: افزودن با ساعت و ویرایش جزئی (فقط ساعت)', () => {
    const w = '2026-08-08';
    const add = admin.addTask(boss, u.id, w, { title: 'کار مدیر', startTime: '14:00', endTime: '15:00' }, { now: NOW });
    assert.equal(add.ok, true, JSON.stringify(add));
    assert.equal(add.task.startTime, '14:00');
    const up = admin.updateTask(boss, u.id, add.task.id, { startTime: '15:00', endTime: '16:00' }, { now: NOW });
    assert.equal(up.ok, true, JSON.stringify(up)); assert.equal(up.task.endTime, '16:00');
    assert.equal(admin.updateTask(boss, u.id, add.task.id, { startTime: '17:00' }, { now: NOW }).code, 'INVALID_TIME');
  });
});
