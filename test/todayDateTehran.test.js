// todayDateString باید «امروزِ شرکت» (Asia/Tehran) را بدهد، نه UTC: ورودِ بین ۰۰:۰۰ و ۰۳:۳۰ تهران با تاریخ «دیروز» ثبت نشود.
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { todayDateString } = require('../src/utils/serverTime');

describe('todayDateString به وقت شرکت', () => {
  test('۰۱:۰۰ تهران (۲۱:۳۰Z روز قبل) ⇒ تاریخ روز جدید تهران', () => {
    assert.equal(todayDateString(new Date('2026-06-10T21:30:00Z')), '2026-06-11');
  });
  test('ظهر تهران ⇒ همان روز', () => {
    assert.equal(todayDateString(new Date('2026-06-10T08:30:00Z')), '2026-06-10');
  });
  test('مرز دقیق ۰۰:۰۰ تهران (۲۰:۳۰Z)', () => {
    assert.equal(todayDateString(new Date('2026-06-10T20:29:59Z')), '2026-06-10');
    assert.equal(todayDateString(new Date('2026-06-10T20:30:00Z')), '2026-06-11');
  });
  test('بدون آرگومان رشته‌ی YYYY-MM-DD می‌دهد', () => {
    assert.match(todayDateString(), /^\d{4}-\d{2}-\d{2}$/);
  });
});
