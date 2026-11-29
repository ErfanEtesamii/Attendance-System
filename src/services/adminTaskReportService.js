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

module.exports = { editDoneReport };
