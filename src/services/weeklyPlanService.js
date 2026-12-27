// برنامه‌ی هفتگی (D3): خواندن/ذخیره‌ی پیش‌نویس/ثبت نهایی + پیشنهاد انتقال و کپی از هفته‌ی قبل.
// قواعد (سمت سرور، نه UI):
//   • هفته‌ی هدف: next (هفته‌ی بعد) | current؛ شروع هفته از تنظیم weekStartDay.
//   • قبل از شروع هفته‌ی هدف (today < weekStart): ویرایش آزاد (افزودن/ویرایش/حذف/انتقال تاریخ، حتی بعد از ثبت).
//     از روز شروع هفته به بعد (today >= weekStart): کل برنامه‌ی آن هفته فقط‌خواندنی است (editMode = readonly) و
//     saveDraft/submit با PLAN_LOCKED (۴۰۹) رد می‌شود. فقط هفته‌های آینده قابل ویرایش‌اند؛ (ویرایش توسط ادمین از مسیر weeklyPlanAdminService است و قفل «هفته شروع شده» را ندارد.)
//   • هر تغییرِ بعد از ثبت ⇒ audit (weekly_plan_changed) + اعلان به سرپرست.
//   • ماه بسته ⇒ فقط‌خواندنی (MONTH_CLOSED). حداکثر ۳۰ تسک؛ عنوان ≤۱۲۰؛ توضیح ≤۵۰۰؛ planned_date داخل همان هفته یا خالی («هر روز»).
//   • تسک سیستمی (is_system) هرگز حذف/ویرایش نمی‌شود و در شمارش حداقل/سقف نمی‌آید. (H5) getPlan برای سرپرست تسک واجب «بررسی گزارش تیم» را برای روزهای باقی‌مانده‌ی هفته می‌سازد.
//   • تسک فوری (is_urgent، E1) را مدیر/سرپرست می‌گذارد (urgentTaskService): در این سرویس فقط‌خواندنی است، در شمارش حداقل/سقف نمی‌آید،
//     و اگر کلاینت آن را در فهرست tasks برگرداند نادیده گرفته می‌شود (نه حذف می‌شود نه خطا می‌دهد).
//   • (A3-۱، فاز ۱۳) تسکِ قفل‌شده‌ی مدیر (manager_locked: تسکی که ادمین/سرپرست اضافه یا ویرایش کرده) برای کارمند دقیقاً مثل تسک فوری رفتار می‌کند:
//     فقط‌خواندنی، بیرون از شمارش حداقل، ولی داخل سقف ۳۰ (مجموعِ برنامه)، و اگر کلاینتِ کهنه آن را برگرداند یا نفرستد نه بازنویسی/حذف می‌شود نه خطا می‌دهد.
//     تسکی که مدیر soft-delete کرده و هنوز در فهرست کهنه‌ی کلاینت هست نادیده گرفته می‌شود (خطای TASK_NOT_FOUND فقط برای تسک متعلق به برنامه‌ی دیگری/ناموجود است)؛ پاسخ همیشه برنامه‌ی تازه است.
const settingsRepository = require('../repositories/settingsRepository');
const plansRepo = require('../repositories/weeklyPlanRepository');
const logsRepo = require('../repositories/taskLogRepository');
const monthClosuresRepository = require('../repositories/monthClosuresRepository');
const auditRepository = require('../repositories/auditRepository');
const calendarService = require('../engine/calendarService');
const notificationEvents = require('./notificationEvents');
const teamReview = require('./teamReviewService');
const planAccess = require('./planAccessService');
const teamReviewProgress = require('./teamReviewProgress');
const { sanitizeText } = require('../utils/sanitize');
const { todayInZone } = require('../utils/time');
const { addDays, dayNumber } = require('../utils/shiftDay');

const MAX_TASKS = null; // بدون سقف (قبلاً ۳۰)؛ null = نامحدود و در API هم maxTasks:null برمی‌گردد
const TITLE_MAX = 120;
const DESC_MAX = 500;
const PRIORITIES = ['low', 'normal', 'high'];

const fail = (code, error, extra = {}) => ({ ok: false, code, error, ...extra });
const clean = (v, max) => sanitizeText(v == null ? '' : String(v), max + 1).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();

function context(now = new Date()) {
  const settings = settingsRepository.getAll();
  const today = todayInZone(settings.timezone, now);
  return { settings, today, thisWeek: calendarService.weekStartOf(today, settings.weekStartDay) };
}

function targetWeek(which, ctx) {
  if (which === 'current') return ctx.thisWeek;
  if (which === 'next' || which === undefined) return addDays(ctx.thisWeek, 7);
  return null;
}

const presentTask = (t) => ({
  id: t.id, title: t.title, description: t.description || '', plannedDate: t.planned_date || null, priority: t.priority,
  isSystem: !!t.is_system, systemKey: t.system_key || null, carriedFromTaskId: t.carried_from_task_id || null,
  isUrgent: !!t.is_urgent, assignedByUserId: t.assigned_by_user_id || null, assignedByName: t.assigned_by_name || null, urgentNote: t.urgent_note || null, urgentDeadlineTime: t.urgent_deadline_time || null,
  // A3-۱: علامت «قفل‌شده‌ی مدیر» (migration ۰۳۳) برای Mini App؛ مستقل از isUrgent
  managerLocked: !!t.manager_locked, editedByUserId: t.edited_by_user_id || null, editedAt: t.edited_at || null,
});

// آخرین پاسخ هر تسک (برای «ناتمام»)
function lastLogStatus(taskId) {
  const logs = logsRepo.listByTask(taskId);
  return logs.length ? logs[logs.length - 1].status : null;
}

// A2 (فاز ۱۵): تسکی که آخرین پاسخش «حذف» (drop) یا «انتقال به روزی از weekStart به بعد» است، خودش در روز مقصد می‌آید
// (buildList) یا عمداً کنار گذاشته شده؛ پیشنهادِ «کپی» برای آن‌ها تسک تکراری می‌سازد.
function handledByReschedule(taskId, weekStart) {
  const logs = logsRepo.listByTask(taskId);
  const last = logs.length ? logs[logs.length - 1] : null;
  return !!(last && last.reschedule_to && (last.reschedule_to === 'drop' || last.reschedule_to >= weekStart));
}

// تسک‌های هفته‌ی قبل که تمام نشده‌اند (بدون پاسخ، نیمه‌کاره یا انجام‌نشده) و هنوز به هفته‌ی دیگری منتقل نشده‌اند
function carryOverCandidates(userId, weekStart) {
  const prev = plansRepo.findByUserWeek(userId, addDays(weekStart, -7));
  if (!prev) return [];
  const alreadyCarried = new Set();
  const cur = plansRepo.findByUserWeek(userId, weekStart);
  if (cur) plansRepo.listTasks(cur.id).forEach((t) => { if (t.carried_from_task_id) alreadyCarried.add(t.carried_from_task_id); });
  return plansRepo.listTasks(prev.id)
    .filter((t) => t.planned_date && !t.is_system && !t.is_urgent && !alreadyCarried.has(t.id) && lastLogStatus(t.id) !== 'done' && !handledByReschedule(t.id, weekStart))
    .map(presentTask);
}

function copyCandidates(userId, weekStart) {
  const prev = plansRepo.findByUserWeek(userId, addDays(weekStart, -7));
  return prev ? plansRepo.listTasks(prev.id).filter((t) => t.planned_date && !t.is_system && !t.is_urgent).map(presentTask) : [];
}

function isMonthClosed(weekStart) {
  return monthClosuresRepository.findClosedOverlapping(weekStart, addDays(weekStart, 6)).length > 0;
}

// دلیل قفل‌بودن هفته‌ی هدف: month_closed (ماه بسته) | week_started (هفته شروع شده) | null (قابل ویرایش)
function lockReason(weekStart, ctx) {
  if (isMonthClosed(weekStart)) return 'month_closed';
  return ctx.today >= weekStart ? 'week_started' : null;
}

// وضعیت ویرایش برای هفته‌ی هدف: free | readonly
function editMode(weekStart, ctx) {
  return lockReason(weekStart, ctx) ? 'readonly' : 'free';
}

// خطای مشخصِ قفل (یا null اگر ویرایش مجاز است): تنها نقطه‌ی اعمال قفل برای همه‌ی مسیرهای نوشتن
function lockFailure(weekStart, ctx) {
  const reason = lockReason(weekStart, ctx);
  if (reason === 'month_closed') return fail('MONTH_CLOSED', 'این هفته در ماهِ بسته‌شده است و فقط‌خواندنی است.');
  if (reason === 'week_started') return fail('PLAN_LOCKED', 'هفته شروع شده و برنامه‌اش قابل ویرایش نیست. فقط برنامه‌ی هفته‌های آینده قابل ویرایش است.');
  return null;
}

// قفل از دیدِ خودِ کارمند: ماه بسته همیشه قفل است؛ بعد «باز شده توسط ادمین» ⇒ آزاد؛ «بسته توسط ادمین» ⇒ access_closed؛ وگرنه قاعده‌ی عادی.
// (ویرایش مدیر از weeklyPlanAdminService همان lockReason عادی است و از این قانون‌ها اثر نمی‌گیرد.)
function userLockReason(user, weekStart, ctx) {
  if (isMonthClosed(weekStart)) return 'month_closed';
  if (planAccess.isOpened(user, weekStart, ctx.today)) return null;
  if (planAccess.isClosed(user, ctx.today)) return 'access_closed';
  if (user.role === 'manager') return null; // سرپرست برنامه‌ی خودش را در طول هفته هم می‌نویسد
  return lockReason(weekStart, ctx);
}

function userLockFailure(user, weekStart, ctx) {
  const reason = userLockReason(user, weekStart, ctx);
  if (reason === 'access_closed') return fail('PLAN_LOCKED', 'ثبت برنامه برای شما فعلاً بسته است و لازم نیست برنامه وارد کنید.');
  return reason ? lockFailure(weekStart, ctx) : null;
}

// A3-۲: خلاصه‌ی تغییرهای مدیر بعد از آخرین مشاهده‌ی کارمند. برنامه‌ی ناموجود ⇒ بدون تغییر.
function managerChangeOf(plan) {
  if (!plan) return { changed: false, count: 0, lastEditedAt: null };
  const { count, lastEditedAt } = plansRepo.managerChangesSince(plan.id, plan.employee_seen_at);
  return { changed: count > 0, count, lastEditedAt };
}

/**
 * A3-۲: «دیده شد» — کارمند تغییرهای مدیر را دیده است (بنر خاموش می‌شود). قفل هفته/ماه را رد نمی‌کند (دیدن همیشه مجاز است)،
 * محتوای برنامه و version را تغییر نمی‌دهد (migration ۰۳۵). برنامه‌ی ناموجود ⇒ چیزی برای دیدن نیست؛ بدون خطا و بدون ساختن برنامه.
 */
function markSeen(user, which, { now } = {}) {
  const ctx = context(now);
  const weekStart = targetWeek(which, ctx);
  if (!weekStart) return fail('INVALID_WEEK', 'week باید next یا current باشد.');
  const plan = plansRepo.findByUserWeek(user.id, weekStart);
  if (!plan) return { ok: true, employeeSeenAt: null, managerChange: managerChangeOf(null) };
  const updated = plansRepo.markEmployeeSeen(plan.id);
  return { ok: true, employeeSeenAt: updated.employee_seen_at, managerChange: managerChangeOf(updated) };
}

function getPlan(user, which, { now } = {}) {
  const ctx = context(now);
  const weekStart = targetWeek(which, ctx);
  if (!weekStart) return fail('INVALID_WEEK', 'week باید next یا current باشد.');
  // H5: تسک واجبِ «بررسی گزارش تیم» سرپرست حتی اگر هنوز برنامه‌ای ثبت نکرده در همین نما دیده شود (ساخت idempotent؛ ضدخطا)
  if (teamReview.isReviewer(user)) {
    try { teamReview.ensureWeek(user, weekStart, { today: ctx.today, settings: ctx.settings }); } catch (err) { console.error('[weeklyPlan] ساخت تسک واجب سرپرست ناموفق (نادیده گرفته شد):', err.message); }
  }
  try { require('./routineService').ensureRoutines(user.id, weekStart); } catch (err) { console.error('[routine] ', err.message); }
  const plan = plansRepo.findByUserWeek(user.id, weekStart);
  const planDay = calendarService.getPlanDay(user, weekStart, { settings: ctx.settings });
  // C1: روزهای هفته با نوع روز (working|half|weekend|holiday) برای کارت‌های روزانه‌ی UI؛ از همان تقویمِ کاربر (شیفت/آخر هفته/نیم‌روز/تعطیلی) می‌آید
  const days = Array.from({ length: 7 }, (_, i) => {
    const date = addDays(weekStart, i);
    const cal = calendarService.getCalendarDay(user, date, { settings: ctx.settings });
    return { date, kind: cal.kind, isWorkingDay: !!cal.isWorkingDay, holidayTitle: cal.holidayTitle || null };
  });
  return {
    ok: true,
    week: which === 'current' ? 'current' : 'next',
    weekStart, weekEnd: addDays(weekStart, 6),
    planDay,
    days,
    status: plan ? plan.status : 'draft',
    managerConfigured: !!(plan && plansRepo.countManagerTasks(plan.id) > 0),
    submittedAt: plan ? plan.submitted_at : null,
    supervisorSeenAt: plan ? plan.supervisor_seen_at : null,
    supervisorComment: plan ? plan.supervisor_comment : null,
    // A3-۲: آیا مدیر/سرپرست بعد از آخرین «دیده شد»ِ کارمند چیزی را (افزودن/ویرایش/حذف تسک) عوض کرده؟ (بنر Mini App)
    employeeSeenAt: plan ? plan.employee_seen_at || null : null,
    managerChange: managerChangeOf(plan),
    editMode: userLockReason(user, weekStart, ctx) ? 'readonly' : 'free',
    lockReason: userLockReason(user, weekStart, ctx),
    minTasks: ctx.settings.planMinTasks,
    maxTasks: MAX_TASKS,
    // H5-ب: تسک واجبِ سرپرست با پیشرفت زنده‌ی «x از y گزارش مشاهده شد» (فقط برای تسک review_team_reports؛ بقیه بی‌تغییر)
    tasks: plan ? teamReviewProgress.decorate(user, plansRepo.listTasks(plan.id).map(presentTask), ctx.today, { settings: ctx.settings }) : [],
    carryOver: carryOverCandidates(user.id, weekStart),
    previousWeekTasks: copyCandidates(user.id, weekStart),
    frequentTitles: plansRepo.topTitles(user.id, 5),
  };
}

// قواعد «یک تسک» (عنوان/توضیح/اولویت/تاریخ داخل هفته) — منبع واحد؛ هم saveDraft (کارمند) و هم weeklyPlanAdminService (A1، مدیر) از همین استفاده می‌کنند.
// label در متن خطا می‌آید (مثلاً «تسک ۳»)؛ خروجی { task } یا { error }. id/carriedFromTaskId عمداً اینجا نیست (مخصوص saveDraft است).
function validateTask(t, label, weekStart) {
  t = t || {};
  const title = clean(t.title, TITLE_MAX);
  if (!title) return { error: fail('TITLE_REQUIRED', `عنوان ${label} الزامی است.`) };
  if (title.length > TITLE_MAX) return { error: fail('TITLE_TOO_LONG', `عنوان ${label} حداکثر ${TITLE_MAX} نویسه است.`) };
  const description = clean(t.description, DESC_MAX);
  if (description.length > DESC_MAX) return { error: fail('DESCRIPTION_TOO_LONG', `توضیح ${label} حداکثر ${DESC_MAX} نویسه است.`) };
  const priority = t.priority === undefined || t.priority === null || t.priority === '' ? 'normal' : t.priority;
  if (!PRIORITIES.includes(priority)) return { error: fail('INVALID_PRIORITY', `اولویت ${label} نامعتبر است.`) };
  const weekEnd = addDays(weekStart, 6);
  const plannedDate = t.plannedDate === undefined || t.plannedDate === '' ? null : t.plannedDate;
  if (plannedDate !== null) {
    if (typeof plannedDate !== 'string' || dayNumber(plannedDate) === null) return { error: fail('INVALID_DATE', `تاریخ ${label} نامعتبر است.`) };
    if (plannedDate < weekStart || plannedDate > weekEnd) return { error: fail('DATE_OUT_OF_WEEK', `تاریخ ${label} باید داخل همین هفته باشد.`) };
  }
  return { task: { title, description: description || null, plannedDate, priority } };
}

function validateTasks(input, weekStart, user) {
  if (!Array.isArray(input)) return { error: fail('INVALID_TASKS', 'tasks باید آرایه باشد.') };
  const out = [];
  for (let i = 0; i < input.length; i += 1) {
    const t = input[i] || {};
    const n = i + 1;
    const one = validateTask(t, `تسک ${n}`, weekStart);
    if (one.error) return { error: one.error };
    let id = null;
    if (t.id !== undefined && t.id !== null) {
      id = Number(t.id);
      if (!Number.isInteger(id) || id <= 0) return { error: fail('INVALID_ID', `شناسه‌ی تسک ${n} نامعتبر است.`) };
    }
    let carried = null;
    if (t.carriedFromTaskId !== undefined && t.carriedFromTaskId !== null) {
      carried = Number(t.carriedFromTaskId);
      const src = Number.isInteger(carried) ? plansRepo.findTask(carried) : null;
      const srcPlan = src ? plansRepo.findById(src.plan_id) : null;
      if (!srcPlan || srcPlan.user_id !== user.id) return { error: fail('INVALID_CARRY', `منبع انتقال تسک ${n} معتبر نیست.`) };
    }
    out.push({ id, ...one.task, carriedFromTaskId: carried });
  }
  return { tasks: out };
}

// تغییرِ بعد از ثبت: audit + اعلان به سرپرست (ضدخطا)
function reportChange(user, plan, summary) {
  try {
    auditRepository.logEvent({ userId: user.id, action: 'weekly_plan_changed', details: { planId: plan.id, weekStart: plan.week_start_date, ...summary } });
    notificationEvents.weeklyPlanChanged(user, plan, summary);
  } catch (err) {
    console.error('[weeklyPlan] ثبت تغییر ناموفق (نادیده گرفته شد):', err.message);
  }
}

/**
 * ذخیره‌ی پیش‌نویس/ویرایش. input.tasks = وضعیت مطلوب فهرست تسک‌ها.
 * فقط وقتی هفته‌ی هدف free باشد (هنوز شروع نشده و ماهش بسته نیست)؛ تسک‌های حذف‌شده از فهرست soft-delete می‌شوند.
 * هفته‌ی شروع‌شده ⇒ PLAN_LOCKED؛ ماه بسته ⇒ MONTH_CLOSED.
 */
function saveDraft(user, which, tasksInput, { now } = {}) {
  const ctx = context(now);
  const weekStart = targetWeek(which, ctx);
  if (!weekStart) return fail('INVALID_WEEK', 'week باید next یا current باشد.');
  const locked = userLockFailure(user, weekStart, ctx);
  if (locked) return locked;
  // E1 + A3-۱: تسک فوری و تسکِ قفل‌شده‌ی مدیر فقط‌خواندنی‌اند، و تسکی که قبلاً soft-delete شده (مثلاً مدیر حذفش کرده) دیگر وجود ندارد؛
  // اگر کلاینت (کهنه) این‌ها را همراه فهرست برگرداند نادیده گرفته می‌شوند (نه خطا، نه بازنویسی). شناسه‌ی تسکِ برنامه‌ی دیگران همچنان TASK_NOT_FOUND می‌دهد.
  const existingPlan = plansRepo.findByUserWeek(user.id, weekStart);
  const ignoredIds = new Set(existingPlan
    ? plansRepo.listTasks(existingPlan.id, { includeDeleted: true }).filter((t) => t.is_urgent || t.manager_locked || t.deleted_at).map((t) => t.id)
    : []);
  const input = Array.isArray(tasksInput) ? tasksInput.filter((t) => !(t && t.id != null && ignoredIds.has(Number(t.id)))) : tasksInput;
  const v = validateTasks(input, weekStart, user);
  if (v.error) return v.error;

  const plan = plansRepo.getOrCreate(user.id, weekStart);
  const existing = plansRepo.listTasks(plan.id);
  const userTasks = existing.filter((t) => !t.is_system && !t.is_urgent && !t.manager_locked);
  const lockedCount = existing.filter((t) => t.manager_locked && !t.is_system && !t.is_urgent).length; // در سقفِ مجموع می‌آید، قابل ویرایش/حذف توسط کارمند نیست
  const byId = new Map(userTasks.map((t) => [t.id, t]));
  const keepIds = new Set();
  for (const t of v.tasks) {
    if (t.id !== null) {
      if (!byId.has(t.id)) return fail('TASK_NOT_FOUND', 'تسکِ ارسال‌شده در برنامه‌ی شما نیست.');
      keepIds.add(t.id);
    }
  }
  const adds = v.tasks.filter((t) => t.id === null);
  const edits = [];
  const removes = userTasks.filter((t) => !keepIds.has(t.id));
  for (const t of v.tasks.filter((x) => x.id !== null)) {
    const cur = byId.get(t.id);
    const changedMeta = cur.title !== t.title || (cur.description || null) !== t.description || cur.priority !== t.priority;
    const changedDate = (cur.planned_date || null) !== t.plannedDate;
    if (changedMeta || changedDate) edits.push({ cur, t });
  }

  const { getDb } = require('../db/connection');
  getDb().transaction(() => {
    for (const r of removes) plansRepo.softDeleteTask(r.id);
    for (const { cur, t } of edits) plansRepo.updateTask(cur.id, { title: t.title, description: t.description, plannedDate: t.plannedDate, priority: t.priority });
    for (const t of adds) plansRepo.addTask(plan.id, { title: t.title, description: t.description, plannedDate: t.plannedDate, priority: t.priority, carriedFromTaskId: t.carriedFromTaskId });
    plansRepo.touch(plan.id);
  })();
  if (plan.status === 'submitted' && (adds.length || edits.length || removes.length)) {
    reportChange(user, plan, { added: adds.length, edited: edits.length, removed: removes.length });
  }
  return getPlan(user, which, { now });
}

function submit(user, which, { now } = {}) {
  const ctx = context(now);
  const weekStart = targetWeek(which, ctx);
  if (!weekStart) return fail('INVALID_WEEK', 'week باید next یا current باشد.');
  const locked = userLockFailure(user, weekStart, ctx);
  if (locked) return locked;
  const plan = plansRepo.findByUserWeek(user.id, weekStart);
  const count = plan ? plansRepo.listTasks(plan.id).filter((t) => !t.is_system && !t.is_urgent).length : 0;
  const min = Math.max(0, ctx.settings.planMinTasks);
  if (count < min) return fail('TOO_FEW_TASKS', `برای ثبت برنامه حداقل ${min} تسک لازم است.`, { count, min });
  if (plan.status === 'submitted') return getPlan(user, which, { now }); // idempotent
  plansRepo.markSubmitted(plan.id);
  auditRepository.logEvent({ userId: user.id, action: 'weekly_plan_submitted', details: { planId: plan.id, weekStart, tasks: count } });
  return getPlan(user, which, { now });
}

// A1 (فاز ۱۳): lockFailure/lockReason/editMode/validateTask/fail/PRIORITIES/presentTask فقط برای weeklyPlanAdminService صادر شده‌اند تا منطق قفل و اعتبارسنجی کپی نشود.
module.exports = {
  getPlan, saveDraft, submit, markSeen, targetWeek, context, MAX_TASKS, TITLE_MAX, DESC_MAX,
  lockFailure, lockReason, editMode, validateTask, fail, PRIORITIES, presentTask,
};
