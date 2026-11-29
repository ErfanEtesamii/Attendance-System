const { resetDb, cleanup } = require('./helpers/testEnv');
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const F = require('./helpers/factories');

describe('رشد من (growthService)', () => {
  let svc; let u;
  before(() => { resetDb(); svc = require('../src/services/growthService'); u = F.makeUser({ role: 'employee' }); });
  after(cleanup);

  test('delta: بدون ماه قبل، صفر قبلی، رشد، افت', () => {
    assert.equal(svc.delta(5, null), null); assert.equal(svc.delta(0, 0), 0); assert.equal(svc.delta(3, 0), 'new');
    assert.equal(svc.delta(150, 100), 50); assert.equal(svc.delta(50, 100), -50);
  });
  test('lastMonths: ۶ ماه پشت‌سرهم و عبور از اسفند به فروردین', () => {
    const ms = svc.lastMonths(6, new Date('2026-04-10')); // ۲۱ فروردین ۱۴۰۵
    assert.equal(ms.length, 6); assert.deepEqual(ms[5], { jy: 1405, jm: 1 }); assert.deepEqual(ms[4], { jy: 1404, jm: 12 });
  });
  test('بدون ایمیل دیدار ⇒ hasSales=false و صفر؛ با ایمیل و بدون معامله ⇒ صفر', () => {
    const a = svc.myGrowth({ ...u, didar_email: '' });
    assert.equal(a.months.length, 6); assert.equal(a.hasSales, false); assert.equal(a.summary.sales.current, 0);
    const b = svc.myGrowth({ ...u, didar_email: 'x@y.com' });
    assert.equal(b.hasSales, true); assert.equal(b.summary.deals.current, 0); assert.equal(b.summary.sales.delta, 0);
  });

  test('دموی مالک: sampleGrowth ساختار کامل و رشدِ ماه جاری دارد', () => {
    const g = svc.sampleGrowth();
    assert.equal(g.months.length, 6); assert.equal(g.demo, true); assert.equal(g.hasSales, true);
    assert.equal(g.summary.sales.delta, Math.round(((780 - 560) / 560) * 100)); assert.equal(g.summary.sales.isBest, true);
  });
});
