// مرخصی برای کاربرِ شیفت چرخشی: «هیچ روز کاری وجود ندارد» نباید بیاید (روزِ ساعت‌ثابت و روزِ بدون ساعت هر دو شمرده شوند).
const { resetDb, cleanup } = require('./helpers/testEnv');
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');

describe('مدت مرخصی در شیفت چرخشی', () => {
  before(() => { resetDb(); });
  after(cleanup);

  test('بازه‌ی چند روزه روی شیفت چرخشی (بدون ساعت و با ساعت ثابت) روز کاری دارد', () => {
    const shifts = require('../src/repositories/shiftsRepository');
    const { makeUser } = require('./helpers/factories');
    const { computeDuration } = require('../src/utils/leaveUnits');
    const svc = require('../src/services/leaveDurationService');
    const user = makeUser();
    const s = shifts.createShift({ name: 'چرخشی', isUntimed: true, startTime: '08:00', endTime: '16:30', workDays: [6, 0, 1, 2, 3, 4], weekdayHours: { 3: { startTime: '08:30', endTime: '16:00' } } });
    shifts.assignShift({ userId: user.id, shiftId: s.id, effectiveFrom: '2026-01-01' });
    const r = svc.prepare({ userId: user.id, startDate: '2026-10-25', endDate: '2026-10-28', unit: 'day', leaveType: 'leave' });
    assert.ok(!r.errors || !r.errors.some((e) => e.code === 'NO_WORKING_TIME'), JSON.stringify(r.errors));
    assert.ok(r.durationMinutes > 0);
  });
});
