// «امروز من» (پنل): کار انجام‌شده‌ی خارج از برنامه قبل از خروج — همان extra گزارش روزانه؛ همان لحظه done.
const { describe, test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { resetDb, cleanup } = require('./helpers/testEnv');

describe('مینی‌اپ: extra با ساعت از مسیر /daily-report', () => {
  test('بدنه‌ی extra با startTime/endTime پذیرفته و در answered برمی‌گردد', () => {
    const { resetDb: r } = require('./helpers/testEnv'); r();
    const F = require('./helpers/factories'); const tr = require('../src/services/taskReportService');
    const u = F.makeUser({ name: 'مینی' });
    const out = tr.submitDailyReport(u, { answers: [], extra: [{ title: 'کار ساعتی', startTime: '09:00', endTime: '10:00' }] });
    assert.equal(out.ok, true, JSON.stringify(out));
    const t = out.answered.find((x) => x.title === 'کار ساعتی');
    assert.equal(t.scheduledStartTime, '09:00'); assert.equal(t.urgentDeadlineTime, '10:00');
  });
});

describe('پنل: افزودن کار خارج از برنامه', () => {
  let F; let svc; let tr; let emp; let other;
  before(() => {
    resetDb();
    F = require('./helpers/factories');
    svc = require('../src/services/panelTasksService');
    tr = require('../src/services/taskReportService');
    emp = F.makeUser({ name: 'کارمند' });
    other = F.makeUser({ name: 'دیگری' });
  });
  after(() => cleanup());

  test('ثبت موفق: در «پاسخ‌داده‌شده» با علامت خارج از برنامه و done؛ فقط برای خودِ کاربر', () => {
    const r = svc.addExtra(emp, { title: '  پیگیری مرجوعی  ', description: 'تماس با مشتری' });
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(r.saved.extra, 1);
    const day = tr.getDailyTasks(emp, {});
    const mine = day.answered.filter((t) => t.outOfPlan);
    assert.equal(mine.length, 1);
    assert.equal(mine[0].title, 'پیگیری مرجوعی'); assert.equal(mine[0].status, 'done');
    assert.equal(tr.getDailyTasks(other, {}).answered.filter((t) => t.outOfPlan).length, 0, 'برای کاربر دیگر دیده نمی‌شود');
  });

  test('عنوان خالی/بلند و بدنه‌ی نامعتبر رد می‌شود؛ userId کلاینت نادیده گرفته می‌شود', () => {
    assert.equal(svc.addExtra(emp, { title: '   ' }).code, 'TITLE_REQUIRED');
    assert.equal(svc.addExtra(emp, null).code, 'TITLE_REQUIRED');
    assert.ok(svc.addExtra(emp, { title: 'x'.repeat(200) }).ok === false);
    const r = svc.addExtra(emp, { title: 'کار با شناسه‌ی جعلی', userId: other.id });
    assert.equal(r.ok, true);
    assert.equal(tr.getDailyTasks(other, {}).answered.filter((t) => t.outOfPlan).length, 0);
  });

  test('ساعت شروع/پایان: ذخیره و نمایش؛ ناقص یا معکوس رد می‌شود', () => {
    const r = svc.addExtra(emp, { title: 'جلسه‌ی ساعتی', startTime: '10:00', endTime: '11:30' });
    assert.equal(r.ok, true, JSON.stringify(r));
    const t = tr.getDailyTasks(emp, {}).answered.find((x) => x.title === 'جلسه‌ی ساعتی');
    assert.equal(t.scheduledStartTime, '10:00'); assert.equal(t.urgentDeadlineTime, '11:30');
    assert.equal(svc.addExtra(emp, { title: 'الف', startTime: '10:00' }).code, 'INVALID_TIME');
    assert.equal(svc.addExtra(emp, { title: 'ب', startTime: '12:00', endTime: '11:00' }).code, 'INVALID_TIME');
    assert.equal(svc.addExtra(emp, { title: 'ج', startTime: '25:00', endTime: '26:00' }).code, 'INVALID_TIME');
  });

  test('مسیر API: POST /admin/me/tasks/extra با نشست کاربر؛ audit بدون عنوان', async () => {
    const router = require('../src/api/routes/admin/myTasks');
    const layer = router.stack.find((l) => l.route && l.route.path === '/admin/me/tasks/extra' && l.route.methods.post);
    assert.ok(layer, 'مسیر وجود دارد');
    const handler = layer.route.stack[layer.route.stack.length - 1].handle;
    const out = await new Promise((resolve) => {
      const res = { status(c) { this.code = c; return this; }, json(b) { resolve({ code: this.code || 200, body: b }); } };
      handler({ adminUser: emp, body: { title: 'کار از API' }, ip: '127.0.0.1' }, res);
    });
    assert.equal(out.code, 200); assert.equal(out.body.ok, true);
    const row = require('../src/db/connection').getDb().prepare("SELECT details FROM audit_log WHERE action = 'daily_report_submitted' ORDER BY id DESC LIMIT 1").get();
    assert.match(row.details, /panel/); assert.doesNotMatch(row.details, /کار از API/);
  });
});
