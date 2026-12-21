// admin/owner: ویرایش ساعت/توضیحِ انجامِ تسکِ انجام‌شده‌ی کارمند (tasks.edit_report)
const { resetDb, cleanup } = require('./helpers/testEnv');
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const F = require('./helpers/factories');

describe('ویرایش گزارش تسک توسط admin/owner', () => {
  let svc; let admin; let owner; let boss; let emp; let task; let logs; let date; let perms;
  before(() => {
    resetDb();
    svc = require('../src/services/adminTaskReportService'); logs = require('../src/repositories/taskLogRepository'); perms = require('../src/middleware/permissions');
    const plans = require('../src/repositories/weeklyPlanRepository'); const tr = require('../src/services/taskReportService'); const cal = require('../src/engine/calendarService');
    admin = F.makeUser({ role: 'admin' }); owner = F.makeUser({ role: 'owner' }); boss = F.makeUser({ role: 'manager' }); emp = F.makeUser({ managerId: boss.id });
    date = tr.getDailyTasks(emp, {}).date;
    const plan = plans.getOrCreate(emp.id, cal.weekStartOf(date, 6));
    task = plans.addTask(plan.id, { title: 'گزارش', plannedDate: date });
    logs.upsert({ taskId: task.id, userId: emp.id, logDate: date, status: 'done' });
  });
  after(cleanup);

  test('فقط admin/owner مجوز دارند؛ سرپرست/کارمند/hr ندارند', () => {
    assert.equal(perms.hasPermission('admin', 'tasks.edit_report'), true);
    assert.equal(perms.hasPermission('owner', 'tasks.edit_report'), true);
    for (const r of ['manager', 'employee', 'hr']) assert.equal(perms.hasPermission(r, 'tasks.edit_report'), false, r);
    assert.equal(svc.editDoneReport(boss, emp.id, task.id, { date, startTime: '09:00', endTime: '10:00' }).code, 'FORBIDDEN');
  });

  test('ثبت/ویرایش ساعت و توضیح؛ audit با before/after؛ پاک‌کردن؛ بدون تغییر ⇒ changed=false', () => {
    let r = svc.editDoneReport(admin, emp.id, task.id, { date, startTime: '09:00', endTime: '10:30', note: ' توضیح  ادمین ', reason: 'اصلاح' });
    assert.equal(r.ok, true, JSON.stringify(r)); assert.equal(r.changed, true); assert.equal(r.startTime, '09:00'); assert.equal(r.note, 'توضیح ادمین');
    const row = logs.findByTaskDate(task.id, date); assert.equal(row.start_time, '09:00'); assert.equal(row.end_time, '10:30');
    const a = require('../src/db/connection').getDb().prepare("SELECT details FROM audit_log WHERE action = 'task_report_edited_by_admin' ORDER BY id DESC LIMIT 1").get();
    assert.match(a.details, /09:00/); assert.match(a.details, /اصلاح/);
    assert.equal(svc.editDoneReport(owner, emp.id, task.id, { date, startTime: '09:00', endTime: '10:30' }).changed, false);
    r = svc.editDoneReport(owner, emp.id, task.id, { date, startTime: '', endTime: '' });
    assert.equal(r.ok, true); assert.equal(r.startTime, null); assert.equal(r.note, 'توضیح ادمین', 'توضیح دست‌نخورده');
  });

  test('اعتبارسنجی: ساعت ناقص/معکوس، تاریخ، تسک بی‌پاسخ، کارمند دیگر، بدون فیلد', () => {
    assert.equal(svc.editDoneReport(admin, emp.id, task.id, { date, startTime: '09:00' }).code, 'INVALID_TIME');
    assert.equal(svc.editDoneReport(admin, emp.id, task.id, { date, startTime: '11:00', endTime: '10:00' }).code, 'INVALID_TIME');
    assert.equal(svc.editDoneReport(admin, emp.id, task.id, { date: 'x', startTime: '09:00', endTime: '10:00' }).code, 'INVALID_DATE');
    assert.equal(svc.editDoneReport(admin, emp.id, task.id, { date }).code, 'NOTHING_TO_UPDATE');
    assert.equal(svc.editDoneReport(admin, boss.id, task.id, { date, startTime: '09:00', endTime: '10:00' }).code, 'TASK_NOT_FOUND', 'لاگ مال کارمند دیگری است');
    assert.equal(svc.editDoneReport(admin, 999999, task.id, { date, startTime: '09:00', endTime: '10:00' }).code, 'USER_NOT_FOUND');
    logs.upsert({ taskId: task.id, userId: emp.id, logDate: date, status: 'partial', reasonCode: 'no_time' });
    assert.equal(svc.editDoneReport(admin, emp.id, task.id, { date, startTime: '09:00', endTime: '10:00' }).code, 'TIME_ONLY_FOR_DONE');
  });

  test('تغییر وضعیت توسط admin/owner: روز گذشته‌ی بی‌پاسخ ⇒ done دیرهنگام؛ علت؛ audit؛ اعتبارسنجی', () => {
    const plans = require('../src/repositories/weeklyPlanRepository'); const cal = require('../src/engine/calendarService'); const tr = require('../src/services/taskReportService');
    const { addDays } = require('../src/utils/shiftDay');
    const past = addDays(tr.reportDateFor(emp), -1);
    const plan = plans.getOrCreate(emp.id, cal.weekStartOf(past, 6));
    const t = plans.addTask(plan.id, { title: 'تسک دیروز', plannedDate: past });
    assert.equal(logs.findByTaskDate(t.id, past), null, 'بی‌پاسخ');

    assert.equal(svc.setTaskStatus(boss, emp.id, t.id, { date: past, status: 'done' }).code, 'FORBIDDEN');
    assert.equal(svc.setTaskStatus(admin, emp.id, t.id, { date: past, status: 'x' }).code, 'INVALID_STATUS');
    assert.equal(svc.setTaskStatus(admin, emp.id, t.id, { date: addDays(tr.reportDateFor(emp), 1), status: 'done' }).code, 'DATE_IN_FUTURE');
    assert.equal(svc.setTaskStatus(admin, boss.id, t.id, { date: past, status: 'done' }).code, 'TASK_NOT_FOUND', 'تسک مال کارمند دیگری است');
    assert.equal(svc.setTaskStatus(admin, emp.id, t.id, { date: addDays(past, -3), status: 'done' }).code, 'TASK_NOT_IN_DAY', 'تسک جزو آن روز نیست');
    assert.equal(svc.setTaskStatus(admin, emp.id, t.id, { date: past, status: 'not_done' }).code, 'REASON_REQUIRED');
    assert.equal(svc.setTaskStatus(admin, emp.id, t.id, { date: past, status: 'partial', reasonCode: 'other' }).code, 'REASON_TEXT_REQUIRED');

    let r = svc.setTaskStatus(owner, emp.id, t.id, { date: past, status: 'done', reason: 'روز شنبه انجام شده بود' });
    assert.equal(r.ok, true, JSON.stringify(r)); assert.equal(r.changed, true); assert.equal(r.status, 'done');
    let row = logs.findByTaskDate(t.id, past); assert.equal(row.status, 'done'); assert.equal(row.answered_late, 1);
    const a = require('../src/db/connection').getDb().prepare("SELECT details FROM audit_log WHERE action = 'task_status_set_by_admin' ORDER BY id DESC LIMIT 1").get();
    assert.match(a.details, /روز شنبه/);
    assert.equal(svc.setTaskStatus(owner, emp.id, t.id, { date: past, status: 'done' }).changed, false, 'بدون تغییر');

    r = svc.setTaskStatus(admin, emp.id, t.id, { date: past, status: 'not_done', reasonCode: 'no_time' });
    assert.equal(r.ok, true); row = logs.findByTaskDate(t.id, past); assert.equal(row.status, 'not_done'); assert.equal(row.reason_code, 'no_time');
  });

  test('دفترچه‌ی برنامه (getPlanState): ساعتِ انجام روزبه‌روز در days[i].doneTimes می‌آید', () => {
    const planAdmin = require('../src/services/weeklyPlanAdminService'); const cal = require('../src/engine/calendarService');
    logs.upsert({ taskId: task.id, userId: emp.id, logDate: date, status: 'done' });
    const er = svc.editDoneReport(admin, emp.id, task.id, { date, startTime: '13:15', endTime: '14:00' }); assert.equal(er.ok, true, JSON.stringify(er));
    const ws = cal.weekStartOf(date, 6);
    const st = planAdmin.getPlanState(admin, emp.id, ws);
    assert.equal(st.ok, true, JSON.stringify(st).slice(0, 200));
    const day = st.days.find((d) => d.date === date); assert.ok(day, 'day');
    assert.deepEqual(day.doneTimes[task.id], { startTime: '13:15', endTime: '14:00' });
    assert.deepEqual(st.days.find((d) => d.date !== date).doneTimes, {}, 'روزهای دیگر خالی');
  });
});
