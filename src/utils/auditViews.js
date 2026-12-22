// S4-1b: «نمای قابل‌ثبت» موجودیت‌ها برای auditRepository.logChange (before/after).
// فقط ستون‌های بیزینسی که تغییرشان معنا دارد؛ زمان‌های سیستمی (created_at/updated_at) و ستون‌های حساس عمداً نیستند.
// خروجی null برای ورودی null ⇒ logChange آن را «ایجاد/حذف» حساب می‌کند.

function pick(row, fields) {
  if (row === null || row === undefined) return null;
  const out = {};
  fields.forEach((f) => { out[f] = row[f] === undefined ? null : row[f]; });
  return out;
}

const userView = (u) => pick(u, ['full_name', 'personnel_code', 'department', 'role', 'manager_id', 'is_active', 'telegram_user_id']);
// فاز C: جابه‌جایی عضو بین سرپرست‌ها (entityType='supervisor')؛ فقط manager_id تغییر می‌کند
const supervisorView = (u) => pick(u, ['manager_id']);
// فاز D: استثنای یک سرپرست (entityType='supervisor_override'؛ entityId = شناسه‌ی سرپرست، meta.key = کلید)
const supervisorOverrideView = (o) => pick(o, ['value']);
// فاز D (بخش ۲): جانشین یک سرپرست (entityType='supervisor_deputy'؛ entityId = شناسه‌ی سرپرست)
const supervisorDeputyView = (u) => pick(u, ['deputy_id']);
const attendanceRecordView = (r) => ({ ...pick(r, ['record_date', 'check_in_time', 'check_out_time', 'status']), ...(r && r.manual_effective_minutes != null ? { manual_effective_minutes: r.manual_effective_minutes } : {}) });
const breakView = (b) => pick(b, ['break_type', 'start_time', 'end_time']);
const leaveRequestView = (l) => pick(l, ['leave_type', 'start_date', 'end_date', 'status', 'reason', 'unit', 'half_day_part', 'start_time', 'end_time', 'duration_minutes', 'substitute_user_id', 'attachment_id']);
const disputeView = (d) => pick(d, ['status']);
// S4-7a: نوع مرخصی/مأموریت (ورودی = شیء camelCase خروجی leaveTypesRepository؛ code برای شناسایی در diff می‌آید)
const leaveTypeView = (t) => pick(t, ['code', 'title', 'kind', 'isPaid', 'requiresAttachment', 'countsAgainstBalance', 'allowedUnits', 'maxConsecutiveDays', 'isActive']);
// A2-۴ (فاز ۱۳): تسک برنامه‌ی هفتگی (ورودی = شیء camelCase خروجی presentTask سرویس ویرایش مدیر). فقط محتوای تسک؛
// علامت‌های سیستمی (managerLocked/editedAt/...) عمداً نیستند تا در diff نویز نشوند.
const planTaskView = (t) => pick(t, ['title', 'description', 'plannedDate', 'priority']);

module.exports = { pick, userView, supervisorView, supervisorOverrideView, supervisorDeputyView, attendanceRecordView, breakView, leaveRequestView, disputeView, leaveTypeView, planTaskView };
