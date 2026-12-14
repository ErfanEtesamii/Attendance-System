// مدت کار در صف دورکاری: بعد از اصلاح ساعت، مدت از بازه‌ی اصلاح‌شده حساب می‌شود (نه ساعت اولیه‌ی ثبت‌شده‌ی کارمند).
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { sessionMinutes } = require('../src/services/remoteWorkAdminService');

describe('sessionMinutes دورکاری', () => {
  const brk = [{ start_at: '2026-12-13T06:00:00.000Z', end_at: '2026-12-13T06:26:00.000Z' }];

  test('بدون اصلاح: همان ساعت ثبت‌شده', () => {
    const r = sessionMinutes({ start_at: '2026-12-13T05:22:00.000Z', end_at: '2026-12-13T07:26:00.000Z' }, brk);
    assert.deepEqual(r, { breakMinutes: 26, workedMinutes: 98 });
  });

  test('ورودِ بدون خروجِ شبانه (۲۶ ساعت) و اصلاح به ۰۸:۵۲ تا ۱۴:۰۰ ⇒ مدت از بازه‌ی اصلاح‌شده', () => {
    const row = { start_at: '2026-12-13T05:22:00.000Z', end_at: '2026-12-14T07:26:00.000Z', approved_start_at: '2026-12-13T05:22:00.000Z', approved_end_at: '2026-12-13T10:30:00.000Z' };
    const r = sessionMinutes(row, brk);
    assert.equal(r.breakMinutes, 26);
    assert.equal(r.workedMinutes, 308 - 26); // ۵ ساعت و ۸ دقیقه − استراحت
  });

  test('استراحتِ بیرون از بازه‌ی اصلاح‌شده کم نمی‌شود', () => {
    const row = { start_at: '2026-12-13T05:22:00.000Z', end_at: '2026-12-14T07:26:00.000Z', approved_start_at: '2026-12-13T07:00:00.000Z', approved_end_at: '2026-12-13T10:00:00.000Z' };
    const r = sessionMinutes(row, brk);
    assert.equal(r.breakMinutes, 0);
    assert.equal(r.workedMinutes, 180);
  });

  test('نشست باز ⇒ workedMinutes = null', () => {
    assert.equal(sessionMinutes({ start_at: '2026-12-13T05:22:00.000Z', end_at: null }, []).workedMinutes, null);
  });
});
