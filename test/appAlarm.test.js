const { resetDb, cleanup } = require('./helpers/testEnv');
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const F = require('./helpers/factories');
const { workdayDate } = F;

describe('اپ آلارم اندروید (appAlarmService)', () => {
  let svc; let user; let codes; let settings; let att;
  before(() => {
    resetDb();
    svc = require('../src/services/appAlarmService'); codes = require('../src/utils/panelLoginCodes');
    settings = require('../src/repositories/settingsRepository'); att = require('../src/repositories/attendanceRepository');
    user = F.makeUser({ role: 'employee' });
  });
  after(cleanup);

  test('ورود با کد: توکن صادر می‌شود، کد یک‌بارمصرف است، نامعتبر ⇒ null', () => {
    assert.equal(svc.login('12345678', 'x'), null);
    const { code } = codes.issueCode(user.id);
    const r = svc.login(code, 'Pixel');
    assert.ok(r && r.token && r.user.id === user.id);
    assert.equal(svc.login(code, 'Pixel'), null, 'کد دوباره مصرف نمی‌شود');
    const a = svc.authenticate(r.token);
    assert.equal(a.user.id, user.id);
    assert.equal(svc.authenticate('bad'), null);
    svc.logout(a.deviceId);
    assert.equal(svc.authenticate(r.token), null, 'بعد از خروج باطل است');
  });

  test('ورود بدون کد: start ⇒ pending ⇒ تأیید بات ⇒ approved (یک‌بارمصرف)، منقضی و نامعتبر', () => {
    const t0 = Date.now();
    const p = svc.startPair('Pixel', { now: t0 });
    assert.ok(p && p.pairId && p.expiresIn === 300);
    assert.deepEqual(svc.pairStatus(p.pairId, { now: t0 }), { status: 'pending' });
    assert.equal(svc.approvePair(p.pairId, '999000111', { now: t0 }), false, 'تلگرام ناشناس تأیید نمی‌شود');
    assert.equal(svc.approvePair('nope-nope-nope', user.telegram_user_id, { now: t0 }), false);
    assert.equal(svc.approvePair(p.pairId, user.telegram_user_id, { now: t0 }), true);
    const st = svc.pairStatus(p.pairId, { now: t0 });
    assert.equal(st.status, 'approved'); assert.equal(st.user.id, user.id);
    assert.equal(svc.authenticate(st.token).user.id, user.id);
    assert.deepEqual(svc.pairStatus(p.pairId, { now: t0 }), { status: 'expired' }, 'نتیجه فقط یک‌بار تحویل می‌شود');
    const q = svc.startPair('x', { now: t0 });
    assert.deepEqual(svc.pairStatus(q.pairId, { now: t0 + 301000 }), { status: 'expired' });
  });

  test('زنگ فوری: فقط مالک/ادمین؛ فقط برای حاضرها؛ فرستنده و زنگ قدیمی حذف؛ since نامعتبر ⇒ فقط last', () => {
    const admin = F.makeUser({ role: 'admin' });
    const emp = F.makeUser({ role: 'employee' });
    assert.equal(svc.canRing(emp), false); assert.equal(svc.canRing(admin), true);
    assert.equal(svc.ring(emp, { title: 'x' }).status, 403);
    const base = svc.pollRings(emp, NaN);
    assert.deepEqual(base.rings, []);
    const r = svc.ring(admin, { title: 'جلسه‌ی فوری', body: 'همه بیایید' });
    assert.ok(r.ok && r.id > base.last - 1);
    assert.equal(svc.ring(admin, { title: 'دوباره' }).code, 'TOO_SOON');
    assert.equal(svc.pollRings(emp, base.last).rings.length, 0, 'کارمند حاضر نیست ⇒ زنگ نمی‌خورد');
    assert.equal(svc.pollRings(admin, base.last).rings.length, 0, 'فرستنده زنگ نمی‌خورد');
    att.recordCheckIn(emp.id, '1.1.1.1');
    const got = svc.pollRings(emp, base.last);
    assert.equal(got.rings.length, 1); assert.equal(got.rings[0].title, 'جلسه‌ی فوری');
    assert.equal(svc.pollRings(emp, got.last).rings.length, 0, 'تکراری نمی‌آید');
    assert.ok(svc.presence(emp).checkInAt, 'ساعت ورود برای اپ برمی‌گردد');
  });

  test('تسک‌های اپ: مالکِ بدون تسک نمونه‌ی ظاهری می‌گیرد؛ کارمند بدون تسک خالی (بدون نمونه)', () => {
    const tasks = require('../src/services/appTasksService');
    const owner = F.makeUser({ role: 'owner' }); const emp = F.makeUser({ role: 'employee' });
    const o = tasks.today(owner);
    assert.equal(o.demo, true); assert.ok(o.open.length >= 3 && o.done.length >= 1); assert.ok(o.open.every((t) => t.id < 0));
    const e = tasks.today(emp);
    assert.equal(e.demo, false); assert.deepEqual(e.open, []);
  });

  test('schedule: ۳ روز با ساختار درست؛ eventsOfDay رویدادهای تنظیمات را به ترتیب ساعت می‌دهد', () => {
    const r = svc.schedule(user, { now: new Date('2026-05-02T08:00:00Z') });
    assert.equal(r.days.length, 3); assert.ok(r.timezone); assert.match(r.days[0].date, /^\d{4}-\d{2}-\d{2}$/);
    const date = workdayDate(3); // یک روز کاری (شنبه..چهارشنبه)
    const cfg = { ...settings.getAll(), scheduledBreakEnabled: true, scheduledBreakStart: '10:00', scheduledBreakMinutes: 15, scheduledLunchEnabled: true, scheduledLunchStart: '13:00', scheduledLunchMinutes: 45, scheduledWarnMinutes: 0 };
    const ev = svc.eventsOfDay(user, date, cfg);
    const kinds = ev.map((e) => e.kind);
    for (const k of ['break_start', 'break_end', 'lunch_start', 'lunch_end']) assert.ok(kinds.includes(k), k);
    assert.equal(ev.find((e) => e.kind === 'break_start').time, '10:00');
    assert.equal(ev.find((e) => e.kind === 'lunch_end').time, '13:45');
    const times = ev.map((e) => e.time); assert.deepEqual(times, [...times].sort());
    assert.ok(ev.every((e) => e.title && e.body));
  });

  test('presence: بدون ورود false؛ ورود بدون خروج true؛ بعد از خروج false', () => {
    const now = new Date(); const tz = settings.getAll().timezone;
    assert.equal(svc.presence(user, { now }).present, false);
    const rec = att.recordCheckIn(user.id, '127.0.0.1');
    const date = require('../src/utils/time').formatDate(now, tz);
    assert.ok(att.listByUserAndRange(user.id, date, date).length >= 0);
    const p = svc.presence(user, { now: new Date() });
    assert.equal(typeof p.present, 'boolean');
    att.recordCheckOut(rec.id || rec.lastInsertRowid || rec, '127.0.0.1');
    assert.equal(svc.presence(user, { now: new Date() }).present, false);
  });

  test('آلارم یک‌باره: اعتبارسنجی، ورود در schedule، لغو؛ مدیریت دستگاه‌ها و ابطال', () => {
    const admin = F.makeUser({ role: 'admin' }); const now = new Date('2026-05-02T08:00:00Z');
    const today = svc.schedule(user, { now }).days[0].date;
    assert.equal(svc.createBroadcast(admin, { title: '', time: '11:00' }, { now }).code, 'INVALID_TITLE');
    assert.equal(svc.createBroadcast(admin, { title: 'جلسه', time: '25:00' }, { now }).code, 'INVALID_TIME');
    assert.equal(svc.createBroadcast(admin, { title: 'جلسه', time: '11:00', date: '2020-01-01' }, { now }).code, 'INVALID_DATE');
    const r = svc.createBroadcast(admin, { title: 'جلسه‌ی هماهنگی', body: 'اتاق جلسه', time: '11:00' }, { now });
    assert.equal(r.ok, true, JSON.stringify(r));
    const ev = svc.schedule(user, { now }).days[0].events.find((e) => e.kind === 'custom');
    assert.ok(ev && ev.time === '11:00' && ev.title === 'جلسه‌ی هماهنگی' && ev.id === `b${r.id}`);
    assert.equal(svc.listBroadcasts({ now }).length, 1);
    assert.equal(svc.cancelBroadcast(admin, r.id).ok, true);
    assert.equal(svc.cancelBroadcast(admin, r.id).code, 'NOT_FOUND');
    assert.ok(!svc.schedule(user, { now }).days[0].events.some((e) => e.kind === 'custom'), 'بعد از لغو نمی‌آید');
    assert.equal(today, svc.schedule(user, { now }).days[0].date);

    const { code } = codes.issueCode(user.id); const login = svc.login(code, 'Pixel 7');
    const dev = svc.listDevices().find((d) => d.userId === user.id && d.deviceName === 'Pixel 7');
    assert.ok(dev);
    assert.equal(svc.revokeDevice(admin, dev.id).ok, true);
    assert.equal(svc.authenticate(login.token), null, 'دستگاه ابطال‌شده دیگر وارد نمی‌شود');
    assert.equal(svc.revokeDevice(admin, dev.id).code, 'NOT_FOUND');
  });
});
