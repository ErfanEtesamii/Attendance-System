// ویرایش ساعت/توضیحِ انجامِ تسکِ «انجام‌شده»ی یک کارمند توسط admin/owner (مجوز tasks.edit_report).
// فقط ردیف لاگِ همان کارمند و همان روز؛ ماهِ بسته قفل است؛ هیچ تغییرِ بی‌audit نیست (before/after + دلیل اختیاری).
const usersRepository = require('../repositories/usersRepository');
const logsRepo = require('../repositories/taskLogRepository');
const plansRepo = require('../repositories/weeklyPlanRepository');
const auditRepository = require('../repositories/auditRepository');
const monthClosuresRepository = require('../repositories/monthClosuresRepository');
const { hasPermission } = require('../middleware/permissions');
const { sanitizeText } = require('../utils/sanitize');
const taskReportService = require('./taskReportService');

const fail = (code, error, status = 400) => ({ ok: false, code, error, status });
const MAX_NOTE = 500;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * @param {object} actor ردیف کاربر ادمین
 * @param {number|string} employeeId
 * @param {number|string} taskId
 * @param {{date:string, startTime?:string, endTime?:string, note?:string, reason?:string, ip?:string}} body
 */
function editDoneReport(actor, employeeId, taskId, body = {}) {
  if (!actor || !hasPermission(actor.role, 'tasks.edit_report')) return fail('FORBIDDEN', 'برای ویرایش گزارش تسک‌ها مجوز لازم را ندارید.', 403);
  const eid = Number(employeeId); const tid = Number(taskId);
  const target = Number.isInteger(eid) && eid > 0 ? usersRepository.findById(eid) : null;
  if (!target) return fail('USER_NOT_FOUND', 'کارمند یافت نشد.', 404);
  if (!Number.isInteger(tid) || tid <= 0) return fail('INVALID_TASK', 'شناسه‌ی تسک نامعتبر است.');
  const date = typeof body.date === 'string' ? body.date : '';
  if (!DATE_RE.test(date)) return fail('INVALID_DATE', 'تاریخ نامعتبر است.');
  if (monthClosuresRepository.findClosedOverlapping(date, date).length > 0) return fail('MONTH_CLOSED', 'این روز در ماهِ بسته‌شده است و فقط‌خواندنی است.', 409);
  const log = logsRepo.findByTaskDate(tid, date);
  if (!log || log.user_id !== target.id) return fail('TASK_NOT_FOUND', 'پاسخی برای این تسک در این روز پیدا نشد.', 404);
  if (log.status !== 'done') return fail('TIME_ONLY_FOR_DONE', 'ساعت انجام فقط برای تسکِ «انجام‌شده» ثبت می‌شود.', 409);
  const task = plansRepo.findTask(tid);

  const hasTimes = body.startTime !== undefined || body.endTime !== undefined;
  const hasNote = body.note !== undefined;
  if (!hasTimes && !hasNote) return fail('NOTHING_TO_UPDATE', 'هیچ فیلدی برای ویرایش ارسال نشده است.');
  const before = { startTime: log.start_time || null, endTime: log.end_time || null, note: log.note || null };
  let times = null; let note;
  if (hasTimes) {
    const v = taskReportService.validateTimes(body.startTime, body.endTime);
    if (v.error) return { ...v.error, status: 400 };
    times = v;
  }
  if (hasNote) {
    if (body.note !== null && typeof body.note !== 'string') return fail('INVALID_NOTE', 'توضیح باید متن باشد.');
    const text = body.note === null ? '' : sanitizeText(String(body.note), MAX_NOTE + 1).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
    if (text.length > MAX_NOTE) return fail('NOTE_TOO_LONG', `توضیح انجام حداکثر ${MAX_NOTE} نویسه است.`);
    note = text || null;
  }
  if (times) logsRepo.setTimes(tid, date, times.start, times.end);
  if (hasNote) logsRepo.setNote(tid, date, note);
  const row = logsRepo.findByTaskDate(tid, date);
  const after = { startTime: row.start_time || null, endTime: row.end_time || null, note: row.note || null };
  const changed = before.startTime !== after.startTime || before.endTime !== after.endTime || before.note !== after.note;
  if (changed) {
    const reason = body.reason ? sanitizeText(String(body.reason), 300).trim() || null : null;
    auditRepository.logChange({ actor, action: 'task_report_edited_by_admin', entityType: 'task_log', entityId: tid, before, after, reason, ip: body.ip || null,
      meta: { employeeId: target.id, date, taskTitle: task ? task.title : null } });
  }
  return { ok: true, changed, taskId: tid, date, ...after };
}

const STATUSES = ['done', 'partial', 'not_done'];
const STATUS_FA = { done: 'انجام شد', partial: 'ناقص', not_done: 'انجام نشد' };

/**
 * ثبت/تغییر «وضعیتِ» تسکِ یک روز برای کارمند توسط admin/owner (tasks.edit_report).
 * کاربرد: تسکی که بعد از خروج به برنامه‌ی آن روز اضافه شده یا مهلت پاسخ دیرهنگامش گذشته و دیگر از پنل/Mini App قابل تغییر نیست.
 * قواعد: روز آینده ممنوع، ماهِ بسته قفل، تسک سیستمی (مرور گزارش‌ها) فقط‌خواندنی، تسک باید متعلق به برنامه‌ی همان کارمند و در فهرست همان روز باشد
 * (یا از قبل پاسخ داشته باشد). پاسخ ثبت‌شده answered_late=1 است و همیشه در audit (before/after + دلیل اختیاری) می‌ماند.
 * partial/not_done علت لازم دارند (reasonCode از REASON_CODES؛ برای «other» حداقل ۵ نویسه توضیح). تغییر به غیرِ done ساعت/توضیحِ انجام را پاک می‌کند.
 * @param {{date:string, status:string, reasonCode?:string, reasonText?:string, reason?:string, ip?:string}} body
 */
function setTaskStatus(actor, employeeId, taskId, body = {}) {
  if (!actor || !hasPermission(actor.role, 'tasks.edit_report')) return fail('FORBIDDEN', 'برای ویرایش گزارش تسک‌ها مجوز لازم را ندارید.', 403);
  const eid = Number(employeeId); const tid = Number(taskId);
  const target = Number.isInteger(eid) && eid > 0 ? usersRepository.findById(eid) : null;
  if (!target) return fail('USER_NOT_FOUND', 'کارمند یافت نشد.', 404);
  if (!Number.isInteger(tid) || tid <= 0) return fail('INVALID_TASK', 'شناسه‌ی تسک نامعتبر است.');
  const date = typeof body.date === 'string' ? body.date : '';
  if (!DATE_RE.test(date)) return fail('INVALID_DATE', 'تاریخ نامعتبر است.');
  if (!STATUSES.includes(body.status)) return fail('INVALID_STATUS', 'وضعیت نامعتبر است (done | partial | not_done).');
  if (date > taskReportService.reportDateFor(target)) return fail('DATE_IN_FUTURE', 'ثبت وضعیت برای روزِ آینده ممکن نیست.', 409);
  if (monthClosuresRepository.findClosedOverlapping(date, date).length > 0) return fail('MONTH_CLOSED', 'این روز در ماهِ بسته‌شده است و فقط‌خواندنی است.', 409);

  const task = plansRepo.findTask(tid);
  const plan = task && !task.deleted_at ? plansRepo.findById(task.plan_id) : null;
  if (!plan || plan.user_id !== target.id) return fail('TASK_NOT_FOUND', 'تسک این کارمند یافت نشد.', 404);
  if (task.is_system) return fail('SYSTEM_TASK_READONLY', 'تسک سیستمی را نمی‌توان دستی تغییر داد.', 403);

  const before = logsRepo.findByTaskDate(tid, date);
  if (!before) { // پاسخ‌نداده: باید واقعاً جزو تسک‌های همان روز باشد
    const settings = require('../repositories/settingsRepository').getAll();
    if (!taskReportService.buildList(target, date, settings).some((t) => t.id === tid)) return fail('TASK_NOT_IN_DAY', 'این تسک جزو تسک‌های این روز نیست.', 409);
  }

  let reasonCode = null; let reasonText = null;
  if (body.status !== 'done') {
    reasonCode = body.reasonCode;
    if (!taskReportService.REASON_CODES.includes(reasonCode)) return fail('REASON_REQUIRED', 'برای «ناقص/انجام نشد» انتخاب علت الزامی است.');
    reasonText = body.reasonText ? sanitizeText(String(body.reasonText), 300).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim() || null : null;
    if (reasonCode === 'other' && (!reasonText || reasonText.length < 5)) return fail('REASON_TEXT_REQUIRED', 'برای علت «سایر» حداقل ۵ نویسه توضیح بنویسید.');
  }
  const keep = body.status === 'done' && before && before.status === 'done'; // done ← done: ساعت/توضیح قبلی بماند
  const row = logsRepo.upsert({
    taskId: tid, userId: target.id, logDate: date, status: body.status, reasonCode, reasonText,
    rescheduleTo: null, encouragementText: null, answeredLate: true,
    note: keep ? before.note : null, startTime: keep ? before.start_time : null, endTime: keep ? before.end_time : null,
  });
  const view = (l) => (l ? { status: l.status, reasonCode: l.reason_code || null, reasonText: l.reason_text || null, startTime: l.start_time || null, endTime: l.end_time || null, note: l.note || null } : null);
  const b = view(before); const a = view(row);
  const changed = !b || b.status !== a.status || b.reasonCode !== a.reasonCode || b.reasonText !== a.reasonText;
  if (changed) {
    const reason = body.reason ? sanitizeText(String(body.reason), 300).trim() || null : null;
    auditRepository.logChange({ actor, action: 'task_status_set_by_admin', entityType: 'task_log', entityId: tid, before: b, after: a, reason, ip: body.ip || null,
      meta: { employeeId: target.id, date, taskTitle: task.title } });
  }
  return { ok: true, changed, taskId: tid, date, status: row.status, statusLabel: STATUS_FA[row.status], reasonCode: row.reason_code || null, reasonText: row.reason_text || null };
}

module.exports = { editDoneReport, setTaskStatus };
