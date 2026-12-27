// S4-3a: ساختار مجوزها (نگاشت نقش → مجوز) و middleware requirePermission.
//
// فقط زیرساخت است؛ هنوز هیچ route ای از این فایل استفاده نمی‌کند (مهاجرت routeها در S4-3b/S4-3c).
// نگاشت عمداً دقیقاً با رفتار فعلی requireStaff / requireFullAdmin / لیست سفید کارمند برابر است
// تا بعد از مهاجرت، ماتریس تست قبلی (نقش × route) نتیجه‌ی یکسان بدهد.
//
// نکته‌ها:
//   - default-deny: نقش ناشناخته، مجوز ناشناخته یا نبودن نقش ⇒ همیشه رد.
//   - اسکوپ سرپرست (فقط تیم خودش) مجوز نیست؛ همچنان با scopedUserIds / canAccessUser در خود route اعمال می‌شود.
//   - لیست سفید کارمند (EMPLOYEE_ALLOWED در adminAuth.js) لایه‌ی بیرونی است و بدون تغییر می‌ماند؛
//     مجوزهای کارمند اینجا فقط همان خواندنی‌های «خود کارمند» هستند.
//   - اضافه‌شدن نقش جدید (مثل hr در S4-4a) فقط یک کلید تازه در ROLE_PERMISSIONS است (+ migration برای CHECK جدول users).

const { SUPERVISOR_TOGGLEABLE_CAPABILITIES } = require('../utils/supervisorCapabilities');

// فهرست کامل مجوزها (نام‌گذاری: «حوزه.عمل»).
const PERMISSIONS = Object.freeze([
  'me.read',
  'dashboard.read',
  'attendance.read',
  'records.edit', // ساخت/ویرایش/حذف رکورد تردد و استراحت
  'leave.read',
  'leave.approve', // تأیید/رد درخواست مرخصی
  'leave.approve.hr', // S4-11a: تصمیم «مرحله‌ی منابع انسانی» در زنجیره‌ی تأیید (فقط همان مرحله؛ سرپرست/ادمین با leave.approve)
  'leave.edit', // ثبت/ویرایش/حذف مرخصی توسط مدیر
  'disputes.read',
  'disputes.resolve',
  'overtime.approve',
  'reports.read',
  'users.read', // فهرست/خروجی/پروفایل کاربران
  'users.details.read', // جزئیات یک کاربر (برای کارمند: فقط خودش)
  'users.write', // ساخت/ویرایش/حذف کاربر، ابطال نشست‌ها
  'users.message',
  'shifts.read',
  'shifts.edit',
  'schedule.read', // B2: برنامه‌ی روزبه‌روز کارمند (خواندن؛ admin/hr همه، سرپرست زیرمجموعه — اسکوپ در سرویس)
  'schedule.manage', // B2: ثبت/ویرایش/حذف برنامه‌ی روز (admin همه، سرپرست فقط زیرمجموعه‌ی مستقیم؛ hr ندارد)
  'suspicious.read',
  'suspicious.review',
  'settings.read', // تنظیمات و تعطیلات (خواندن)
  'settings.edit', // تنظیمات و تعطیلات (نوشتن، import)
  'audit.read',
  'system.read',
  'system.manage', // ابطال همه‌ی نشست‌ها، بک‌آپ، ریست و پاک‌سازی تاریخچه (فقط owner)
  'broadcast.send', // ارسال پیام گروهی از طریق بات (admin/owner همه‌ی کارمندان؛ سرپرست فقط تیم خودش؛ اسکوپ در route)
  'admins.manage', // مدیریت adminها: ساخت/ویرایش/غیرفعال/حذف/ابطال نشست کاربرانی با نقش admin و تعیین نقش admin (فقط owner)
  'notifications.read', // S4-5b: فهرست/شمارنده‌ی اعلان‌های «خود کاربر» (اسکوپ سمت سرور؛ پارامتر کاربر ندارد)
  'notifications.mark', // S4-5b: علامت خوانده‌شدنِ اعلان‌های «خود کاربر» (برای همه‌ی نقش‌ها از جمله hr؛ روی داده‌ی دیگران اثر ندارد)
  'leave.balance.read', // S4-9c: مانده‌ی مرخصی؛ اسکوپ در route (کارمند خودش، سرپرست خودش+تیم، admin/hr همه)
  'leave.balance.edit', // S4-9c: تعدیل دستی و ثبت استحقاق/انتقالی (فقط admin)
  'monthclose.read', // S5-3a: وضعیت ماه‌های بسته و چک‌لیست پیش از بستن (admin و hr؛ کل شرکت، نه اسکوپ تیم)
  'monthclose.close', // S5-3b: بستن ماه (فقط admin)
  'monthclose.reopen', // S5-3c: بازکردن ماه بسته با دلیل (فقط admin)
  'analytics.read', // S5-6a: روند/مقایسه‌ی تأخیر و تحلیل‌ها؛ admin/hr همه، سرپرست فقط تیم خودش (اسکوپ در route)، کارمند ممنوع
  'plans.exempt', // D5: معافیت یک‌باره از گیت خروجِ برنامه‌ی هفتگی (admin همه، سرپرست فقط تیم خودش؛ اسکوپ در route)
  'reviews.read', // D9: وضعیت «مشاهده‌ی گزارش» اعضای تیم (admin و سرپرست؛ اسکوپ تیم در سرویس؛ کارمند/hr ممنوع تا D10)
  'taskreports.read', // D10: صفحه‌ی «گزارش‌های تیم» — کارمند فقط خودش، سرپرست تیم، admin/hr همه (hr فقط‌خواندنی؛ اسکوپ در teamReportsService)
  'reviews.write', // D9: ثبت «مشاهده شد» + کامنت/واکنش روی گزارش عضو تیم (admin و سرپرست؛ اسکوپ تیم در سرویس)
  'checkin_permissions.read', // D3: صف «اجازه‌ی ورود» (سقف تأخیر ماهانه)؛ admin/hr همه، سرپرست فقط تیم خودش (اسکوپ در route)
  'checkin_permissions.decide', // D3: تأیید/رد اجازه‌ی ورود (admin همه، سرپرست فقط کارمندان مستقیمش؛ hr ندارد)
  'tasks.assign_urgent', // E1: تعیین/حذف/فهرست «تسک فوری» (admin همه، سرپرست فقط کارمندان مستقیمش؛ اسکوپ در سرویس/route؛ hr و کارمند ندارند)
  'team.week_view', // F1: نمای هفتگی کامل یک کارمند (admin/hr همه، سرپرست فقط کارمندان مستقیمش؛ فقط‌خواندنی؛ اسکوپ در route؛ کارمند ندارد)
  'plan.edit_team', // A1 (فاز ۱۳): ویرایش برنامه‌ی هفته‌های آینده‌ی کارمند (admin همه از جمله سرپرست‌ها، سرپرست فقط کارمندان مستقیمش و نه خودش؛ اسکوپ در weeklyPlanAdminService؛ hr و کارمند ندارند)
  'remote_work.read', // R5-1 (فاز ۱۴): صف و جزئیات ثبت‌های دورکاری (admin/hr همه، سرپرست فقط کارمندان مستقیمش؛ فقط‌خواندنی؛ اسکوپ در remoteWorkAdminService؛ کارمند ندارد)
  'performance.read', // صفحه‌ی «عملکرد کارمندان» (نمودارها/بینش‌ها/بازرسی روز): فقط admin؛ سرپرست/hr/کارمند ندارند
  'payroll.read', // حقوق دقیق هر کارمند (نرخ ساعتی × ساعت مفید): فقط admin؛ سرپرست/hr/کارمند ندارند (نرخ هرگز در خروجی‌های دیگر نمی‌آید)
  'payroll.adjust', // تعدیل دستی حقوق ماهانه (کسر/اضافه به ساعت با دلیل): فقط owner
  'remote_work.create', // ثبت دستی دورکاری برای یک کارمند (فقط admin: مثل بقیه‌ی مجوزهای admin فقط در PERMISSIONS است؛ سرپرست/hr/کارمند ندارند)
  'remote_work.review', // R5-1 (فاز ۱۴): تأیید/رد/اصلاح ساعت دورکاری (admin همه، سرپرست فقط کارمندان مستقیمش؛ هیچ‌کس برای خودش؛ hr و کارمند ندارند)
  'tasks.edit_report', // ویرایش ساعت/توضیحِ انجامِ تسک‌های انجام‌شده‌ی هر کارمند (فقط admin/owner؛ سرپرست/hr/کارمند ندارند؛ در audit ثبت می‌شود)
  'supervisors.manage', // فاز C: مدیریت سرپرست‌ها و تیم‌ها (فهرست، افزودن عضو، انتقال تیم) — فقط admin/owner؛ سرپرست/hr/کارمند ندارند
  'plans.access', // بستن/باز کردن دسترسی ثبت برنامه‌ی هفتگی برای شخص/دپارتمان/تیم: فقط admin/owner
  'ai.assistant', // ایجنت هوش مصنوعی پنل (تحلیل نمودارها/گزارش عملکرد): فقط admin؛ ابزارهای ایجنت هم جداگانه مجوز performance.read/analytics.read را چک می‌کنند
]);

// مجوزهای «خود کارمند»؛ هر چه خارج از اینجاست برای employee بسته است.
const EMPLOYEE_PERMISSIONS = [
  'me.read',
  'attendance.read',
  'leave.read',
  'disputes.read',
  'reports.read',
  'users.details.read',
  'notifications.read',
  'notifications.mark',
  'leave.balance.read',
  'taskreports.read', // D10: اسکوپ نقش در teamReportsService
];

// سرپرست: همه‌ی مجوزهای کارمند + عملیات مدیریتی روی تیم خودش (اسکوپ در route).
const MANAGER_PERMISSIONS = [
  ...EMPLOYEE_PERMISSIONS,
  'dashboard.read',
  'records.edit',
  'leave.approve',
  'leave.edit',
  'disputes.resolve',
  'overtime.approve',
  'users.read',
  'users.message',
  'shifts.read',
  'schedule.read', // B2: فقط تیم خودش
  'schedule.manage', // B2: فقط تیم خودش
  'suspicious.read',
  'suspicious.review',
  'settings.read',
  'analytics.read', // S5-6a: فقط تیم خودش
  'plans.exempt', // D5: فقط تیم خودش
  'reviews.read', // D9: فقط تیم خودش (اسکوپ در teamReviewService)
  'reviews.write', // D9: فقط تیم خودش
  'checkin_permissions.read', // D3: فقط تیم خودش
  'checkin_permissions.decide', // D3: فقط کارمندان مستقیمش
  'tasks.assign_urgent', // E1: فقط کارمندان مستقیمش
  'team.week_view', // F1: فقط کارمندان مستقیمش
  'plan.edit_team', // A1: فقط کارمندان مستقیمش (نه برنامه‌ی خودش)
  'remote_work.read', // R5-1: فقط کارمندان مستقیمش
  'remote_work.review', // R5-1: فقط کارمندان مستقیمش (نه دورکاری خودش)
  'broadcast.send', // پیام گروهی: فقط به اعضای تیم خودش (اسکوپ در route)
];

// منابع انسانی (S4-4a): فقط‌خواندنی روی همه‌ی کاربران (بدون اسکوپ تیم؛ scopedUserIds برای hr مثل admin همه را برمی‌گرداند).
// هیچ مجوز نوشتن/تأیید/تنظیمات/ممیزی/سیستم ندارد. «مانده»ی مرخصی: هنوز endpoint جدایی ندارد (leave.read فعلاً آن را می‌پوشاند).
const HR_PERMISSIONS = [
  ...EMPLOYEE_PERMISSIONS,
  'dashboard.read',
  'users.read',
  'schedule.read', // B2: فقط‌خواندنی روی همه
  'monthclose.read', // S5-3a: فقط‌خواندنی
  'analytics.read', // S5-6a: فقط‌خواندنی روی همه
  'leave.approve.hr', // تنها استثنای «فقط‌خواندنی» (S4-11a): فقط مرحله‌ای که تنظیمات به hr سپرده؛ سایر مراحل ⇒ ۴۰۳ از سرویس
  'checkin_permissions.read', // D3: فقط‌خواندنی روی همه (تصمیم ندارد)
  'team.week_view', // F1: فقط‌خواندنی روی همه
  'remote_work.read', // R5-1: فقط‌خواندنی روی همه (تأیید/رد ندارد)
];

// مجوزهای «فقط owner»: سیستم و امنیت + مدیریت adminها. admin کل این‌ها را ندارد.
const OWNER_ONLY_PERMISSIONS = Object.freeze(['system.manage', 'admins.manage', 'payroll.adjust']);

// admin = همه‌ی مجوزها به‌جز «فقط owner»؛ owner = همه‌ی مجوزها (فراتر از admin).
const ADMIN_PERMISSIONS = PERMISSIONS.filter((p) => !OWNER_ONLY_PERMISSIONS.includes(p));

const ROLE_PERMISSIONS = Object.freeze({
  employee: Object.freeze(new Set(EMPLOYEE_PERMISSIONS)),
  manager: Object.freeze(new Set(MANAGER_PERMISSIONS)),
  admin: Object.freeze(new Set(ADMIN_PERMISSIONS)),
  owner: Object.freeze(new Set(PERMISSIONS)),
  hr: Object.freeze(new Set(HR_PERMISSIONS)),
  // ادمین دمو: خودش مجوزی ندارد؛ فقط requireAdminAuth پنل او را (فقط‌خواندنی) به دید owner می‌برد. بقیه‌جا ⇒ default-deny.
  demo: Object.freeze(new Set()),
});

// فهرست نقش‌های معتبر (منبع واحد برای اعتبارسنجی نقش در route ها و middleware)
const ROLES = Object.freeze(Object.keys(ROLE_PERMISSIONS));

const PERMISSION_SET = new Set(PERMISSIONS);

// ---------- مجوزهای پویای سرپرست (فاز B) ----------
// ROLE_PERMISSIONS.manager «سقف» ثابت است (همه‌ی مجوزهای ممکن سرپرست). مجوز مؤثر = سقف منهای قابلیت‌هایی که
// ادمین در تنظیم supervisorEnabledCapabilities خاموش کرده است. فقط قابلیت‌های SUPERVISOR_TOGGLEABLE_CAPABILITIES خاموش می‌شوند.
// کش کوتاه (۵ ثانیه) + ابطال هنگام ذخیره‌ی تنظیم (settingsRepository). خطای DB یا دیتابیسِ باز‌نشده ⇒ لیست کامل (نه خالی).
const MANAGER_CACHE_TTL_MS = 5000;
const FULL_MANAGER_SET = ROLE_PERMISSIONS.manager;
let managerCache = null; // { db, at, set }

function invalidateManagerPermissionsCache() {
  managerCache = null;
}

function effectiveManagerSet() {
  try {
    const { peekDb } = require('../db/connection');
    const db = peekDb();
    if (!db) return FULL_MANAGER_SET; // هرگز برای خواندن مجوز، دیتابیس باز/ساخته نمی‌شود
    const now = Date.now();
    if (managerCache && managerCache.db === db && now - managerCache.at < MANAGER_CACHE_TTL_MS) return managerCache.set;
    const enabled = new Set(require('../repositories/settingsRepository').getSupervisorEnabledCapabilities());
    const set = Object.freeze(new Set(MANAGER_PERMISSIONS.filter((p) => !SUPERVISOR_TOGGLEABLE_CAPABILITIES.includes(p) || enabled.has(p))));
    managerCache = { db, at: now, set };
    return set;
  } catch (_) {
    return FULL_MANAGER_SET;
  }
}

// مجموعه‌ی مجوزهای مؤثر یک نقش (نقش ناشناخته ⇒ null)
function permissionSetFor(role) {
  if (typeof role !== 'string' || !Object.prototype.hasOwnProperty.call(ROLE_PERMISSIONS, role)) return null;
  return role === 'manager' ? effectiveManagerSet() : ROLE_PERMISSIONS[role];
}

// آیا این نقش این مجوز را دارد؟ ورودی نامعتبر ⇒ false (default-deny).
function hasPermission(role, permission) {
  if (typeof permission !== 'string') return false;
  const set = permissionSetFor(role);
  return set ? set.has(permission) : false;
}

// فهرست مجوزهای مؤثر یک نقش (نقش ناشناخته ⇒ آرایه‌ی خالی).
function permissionsFor(role) {
  const set = permissionSetFor(role);
  return set ? PERMISSIONS.filter((p) => set.has(p)) : [];
}

// همان permissionsFor با نام صریح فاز B (سرپرست ⇒ سقف منهای قابلیت‌های خاموش)
const permissionsForRole = permissionsFor;

// middleware: همه‌ی مجوزهای داده‌شده لازم است. باید بعد از requireAdminAuth بیاید (req.adminUser).
// نام مجوز ناشناخته در زمان ثبت route خطا می‌دهد تا اشتباه تایپی بی‌صدا همه را رد/قبول نکند.
function requirePermission(...required) {
  if (required.length === 0) throw new Error('requirePermission: حداقل یک مجوز لازم است.');
  for (const p of required) {
    if (!PERMISSION_SET.has(p)) throw new Error(`requirePermission: مجوز ناشناخته «${p}».`);
  }
  return function permissionGuard(req, res, next) {
    const role = req.adminUser && req.adminUser.role;
    if (!required.every((p) => hasPermission(role, p))) {
      return res.status(403).json({ error: 'برای این عملیات مجوز لازم را ندارید.' });
    }
    next();
  };
}

// middleware: «هرکدام» از مجوزهای داده‌شده کافی است (S4-11a؛ مثلاً leave.approve یا leave.approve.hr).
function requireAnyPermission(...anyOf) {
  if (anyOf.length === 0) throw new Error('requireAnyPermission: حداقل یک مجوز لازم است.');
  for (const p of anyOf) {
    if (!PERMISSION_SET.has(p)) throw new Error(`requireAnyPermission: مجوز ناشناخته «${p}».`);
  }
  return function anyPermissionGuard(req, res, next) {
    const role = req.adminUser && req.adminUser.role;
    if (!anyOf.some((p) => hasPermission(role, p))) {
      return res.status(403).json({ error: 'برای این عملیات مجوز لازم را ندارید.' });
    }
    next();
  };
}

module.exports = { PERMISSIONS, OWNER_ONLY_PERMISSIONS, ROLES, ROLE_PERMISSIONS, hasPermission, permissionsFor, permissionsForRole, invalidateManagerPermissionsCache, requirePermission, requireAnyPermission };
