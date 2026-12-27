// کارمندان: لیست، افزودن، خروجی CSV، پروفایل، ویرایش، حذف، پرونده‌ی کامل و پیام به کارمند.
// (تقسیم‌شده از admin.js/adminPanel.js؛ URLها و رفتار بدون تغییر. احراز هویت در index.js یک‌بار اعمال می‌شود.)

const express = require('express');
const router = express.Router();

const { requirePermission, hasPermission, ROLES } = require('../../../middleware/permissions');
const usersRepository = require('../../../repositories/usersRepository');
const attendanceRepository = require('../../../repositories/attendanceRepository');
const leaveRepository = require('../../../repositories/leaveRepository');
const holidaysRepository = require('../../../repositories/holidaysRepository');
const disputeRepository = require('../../../repositories/disputeRepository');
const auditRepository = require('../../../repositories/auditRepository');
const dayService = require('../../../engine/dayService');
const shiftsRepository = require('../../../repositories/shiftsRepository');
const lateLimitService = require('../../../services/lateLimitService');
const settingsRepository = require('../../../repositories/settingsRepository');
const { getCalendarDay } = require('../../../engine/calendarService');
const { todayDateString } = require('../../../utils/serverTime');
const { isoDateToJalaliString } = require('../../../utils/jalali');
const { sendMessage } = require('../../../bot/notifier');
const { sendSheets, exportAuditFields } = require('../../../utils/xlsx');
const { withCard } = require('../../../utils/exportCards'); // S5-1a: پیش‌فرض CSV؛ ?format=xlsx ⇒ xlsx (بدون exceljs ⇒ CSV + اعلام fallback)
const { buildClearCookie } = require('../../../utils/sessionCookie');
const { scopedUserIds, canAccessUser, parseRange, userBrief, enrichRecord, audit, auditChange, aggregateRecords, requireReason } = require('./common');
const { userView } = require('../../../utils/auditViews');
const teamReviewService = require('../../../services/teamReviewService');

const { isAdmin } = require('../../../utils/roles');
const { generateCode, hashCode } = require('../../../utils/demoAccess');

// مدیریت adminها فقط با مجوز «admins.manage» (فقط owner). نقش owner هرگز از طریق API/پنل داده یا گرفته نمی‌شود
// (فقط با اسکریپت promote-owner یا OWNER_TELEGRAM_ID)، و کاربر owner را کس دیگری نمی‌تواند تغییر دهد.
// targetRole = نقش فعلی هدف (یا null برای کاربر جدید)؛ nextRole = نقش درخواستی (یا undefined اگر تغییر نمی‌کند).
function adminManagementDenied(req, targetRole, nextRole) {
  // ادمین دمو همه‌چیز را می‌بیند ⇒ مثل admin فقط owner مدیریتش می‌کند؛ و تبدیل نقش از/به demo ممنوع (فقط ساخت تازه)
  if (targetRole !== null && nextRole !== undefined && nextRole !== targetRole && (targetRole === 'demo' || nextRole === 'demo')) {
    return 'تبدیل نقش از/به «ادمین دمو» ممکن نیست؛ یک حساب تازه بسازید.';
  }
  const touchesPrivileged = ['admin', 'owner', 'demo'].includes(targetRole) || ['admin', 'owner', 'demo'].includes(nextRole);
  if (!touchesPrivileged) return null;
  if (targetRole === 'owner' && req.adminUser.role !== 'owner') return 'حساب owner را فقط خود owner می‌تواند مدیریت کند.';
  if (nextRole === 'owner' && targetRole !== 'owner') return 'نقش owner از طریق پنل قابل تعیین نیست.';
  if (targetRole === 'owner' && nextRole !== undefined && nextRole !== 'owner') return 'نقش owner از طریق پنل قابل تغییر نیست.';
  if (!hasPermission(req.adminUser.role, 'admins.manage')) return 'مدیریت adminها فقط برای owner مجاز است.';
  return null;
}
// H5: بعد از افزودن/جابه‌جایی زیردست یا تغییر نقش/فعال‌بودن، تسک واجبِ «بررسی گزارش تیم» سرپرست‌های مرتبط بلافاصله ساخته شود (ضدخطا)
function refreshTeamReview(ids) {
  try { teamReviewService.refreshReviewersOf(ids); } catch (err) { console.error('[users] بازسازی تسک واجب سرپرست ناموفق (نادیده گرفته شد):', err.message); }
}

// ---------- لیست کارمندان ----------

router.get('/admin/users', requirePermission('users.read'), (req, res) => {
  const allowedIds = scopedUserIds(req.adminUser);
  let users = usersRepository.listUsers({});
  if (allowedIds !== null) users = users.filter((u) => allowedIds.includes(u.id));
  // حساب‌های دمو فقط با درخواست صریح صفحه‌ی «کارمندان» و فقط برای دارنده‌ی admins.manage
  if (req.query.demo === '1' && hasPermission(req.adminUser.role, 'admins.manage')) users = users.concat(usersRepository.listDemoUsers());

  const today = todayDateString();
  // S3-7c: «تعطیل» بودن امروز برای هر کاربر از getCalendarDay (تعطیلی کامل؛ شامل دامنه‌ی دپارتمان). یک‌بار خواندن تنظیمات/ردیف‌های امروز
  const calSettings = settingsRepository.getAll();
  const calHolidays = holidaysRepository.listByDate(today);
  const shiftOnDate = shiftsRepository.makeShiftResolver(users.map((u) => u.id)); // B1: «شیفت مؤثر» امروز هر کارمند (بدون N+1)
  const withToday = users.map((u) => {
    const record = attendanceRepository.findTodayRecord(u.id);
    const effShift = shiftOnDate(u.id, today);
    let todayStatus = 'not_checked_in';
    if (record) {
      todayStatus = record.check_out_time ? 'checked_out' : 'checked_in';
      if (record.status === 'incomplete') todayStatus = 'incomplete';
      if (record.status === 'holiday') todayStatus = 'holiday';
      if (record.status === 'leave') todayStatus = 'leave';
    } else if (getCalendarDay(u, today, { settings: calSettings, holidays: calHolidays }).kind === 'holiday') {
      todayStatus = 'holiday';
    } else if (leaveRepository.hasApprovedLeaveOnDate(u.id, today, 'leave')) {
      todayStatus = 'leave';
    }
    return {
      id: u.id,
      fullName: u.full_name,
      personnelCode: u.personnel_code,
      department: u.department,
      role: u.role,
      isActive: !!u.is_active,
      telegramUserId: u.telegram_user_id,
      managerId: u.manager_id,
      createdAt: u.created_at,
      shiftId: effShift ? effShift.id : null,
      shiftName: effShift ? effShift.name : null,
      shiftTime: effShift ? `${effShift.startTime}–${effShift.endTime}` : null,
      todayStatus,
      todayCheckIn: record ? record.check_in_time || null : null,
      todayCheckOut: record ? record.check_out_time || null : null,
    };
  });

  res.json(withToday);
});

// ---------- افزودن کارمند (فقط ادمین کل) ----------

router.post('/admin/users', requirePermission('users.write'), (req, res) => {
  const { telegramUserId, fullName, personnelCode, department, role, managerId } = req.body || {};
  if (!fullName || !fullName.trim()) {
    return res.status(400).json({ error: 'fullName الزامی است.' });
  }
  const denied = adminManagementDenied(req, null, ROLES.includes(role) ? role : 'employee');
  if (denied) return res.status(403).json({ error: denied });
  if (telegramUserId && usersRepository.findByTelegramId(String(telegramUserId))) {
    return res.status(409).json({ error: 'این آیدی تلگرام قبلاً ثبت شده است.' });
  }

  const user = usersRepository.createUser({
    telegramUserId: telegramUserId && role !== 'demo' ? String(telegramUserId) : null,
    fullName: fullName.trim(),
    personnelCode,
    department,
    role: ROLES.includes(role) ? role : 'employee',
    managerId: role === 'demo' ? null : managerId || null,
  });
  refreshTeamReview([user.manager_id, user.id]);

  auditChange(req, {
    action: 'employee_added',
    entityType: 'user',
    entityId: user.id,
    before: null,
    after: userView(user),
    meta: { newUserId: user.id, targetUserId: user.id },
  });

  res.status(201).json(user);
});

// ---------- لینک/کد ورود ادمین دمو (فقط owner؛ کد فقط همین یک‌بار برگردانده می‌شود) ----------

router.post('/admin/users/:id/demo-code', requirePermission('admins.manage'), (req, res) => {
  const user = usersRepository.findById(parseInt(req.params.id, 10));
  if (!user || user.role !== 'demo') return res.status(404).json({ error: 'حساب دمو یافت نشد.' });
  const code = generateCode();
  usersRepository.setDemoAccessHash(user.id, hashCode(code));
  auditChange(req, { action: 'demo_access_code_issued', entityType: 'user', entityId: user.id, before: null, after: null, meta: { targetUserId: user.id } });
  res.set('Cache-Control', 'no-store');
  res.json({ code });
});

// ---------- فاز ۶: خروجی CSV کارمندان (باید قبل از /admin/users/:id ثبت شود، وگرنه
// اکسپرس "export" را به‌عنوان مقدار :id تفسیر می‌کند) ----------

// فیلتر خروجی کارمندان (q روی نام/کد پرسنلی، department دقیق، role، isActive=1|0)؛ پارامتر خالی/نامعتبر = بدون فیلتر
function filterUsersForExport(users, query) {
  const one = (v) => (typeof v === 'string' ? v.trim() : '');
  const q = one(query.q).toLowerCase();
  const department = one(query.department);
  const role = one(query.role);
  const isActive = one(query.isActive);
  return users.filter((u) => (!q || (u.full_name || '').toLowerCase().includes(q) || (u.personnel_code || '').toLowerCase().includes(q))
    && (!department || (u.department || '') === department)
    && (!role || u.role === role)
    && (isActive !== '0' && isActive !== '1' ? true : (u.is_active ? '1' : '0') === isActive));
}

router.get('/admin/users/export', requirePermission('users.read'), (req, res) => {
  const allowedIds = scopedUserIds(req.adminUser);
  const allUsers = usersRepository.listUsers({});
  let users = allUsers;
  if (allowedIds !== null) users = users.filter((u) => allowedIds.includes(u.id));
  const byId = new Map(allUsers.map((x) => [x.id, x]));
  users = filterUsersForExport(users, req.query); // S5-5b: همان فیلترهای صفحه‌ی کارمندان

  const rows = users.map((u) => [
    u.full_name,
    u.personnel_code || '',
    u.department || '',
    u.role,
    u.telegram_user_id || '',
    u.is_active ? 'فعال' : 'غیرفعال',
    u.id,
    (u.manager_id && byId.get(u.manager_id) && byId.get(u.manager_id).full_name) || '',
    u.created_at || '',
    u.created_at ? (() => { try { return isoDateToJalaliString(String(u.created_at).slice(0, 10)); } catch (_) { return ''; } })() : '',
  ]);

  // CSV: جدول تخت قبلی. xlsx (کارتکس): کادر اطلاعاتی (تعداد کل/فعال/غیرفعال و نقش‌ها) + جدول؛ زمان ایجاد میلادی حذف (شمسی کافی است)
  const CSV_HEADERS = ['نام کارمند', 'کد پرسنلی', 'دپارتمان', 'نقش', 'آیدی تلگرام', 'وضعیت', 'شناسه‌ی سیستمی', 'مدیر مستقیم', 'زمان ایجاد', 'تاریخ ایجاد (شمسی)'];
  const sheets = () => {
    const keep = [0, 1, 2, 3, 4, 5, 6, 7, 9];
    const count = (fn) => rows.filter(fn).length;
    const roles = [...new Set(rows.map((r) => r[3]))].map((role) => `${role}:  ${count((r) => r[3] === role)}`);
    return [withCard({ name: 'کارمندان', headers: keep.map((i) => CSV_HEADERS[i]), rows: rows.map((r) => keep.map((i) => r[i])) },
      { title: 'فهرست کارمندان', lines: [`تعداد کل:  ${rows.length}`, `فعال:  ${count((r) => r[5] === 'فعال')}`, `غیرفعال:  ${count((r) => r[5] === 'غیرفعال')}`, ...roles], footer: false })];
  };
  return sendSheets(req, res, 'employees.csv', sheets, {
    csv: { headers: CSV_HEADERS, rows },
    // S5-1c: خروجی فهرست کارمندان (شامل آیدی تلگرام) تا حالا audit نداشت
    onExport: (info) => audit(req, 'users_exported', { count: rows.length, ...exportAuditFields(info) }),
  });
});

// ---------- پروفایل یک کارمند ----------

router.get('/admin/users/:id', requirePermission('users.read'), (req, res) => {
  const id = parseInt(req.params.id, 10);
  const user = usersRepository.findById(id);
  if (!user) return res.status(404).json({ error: 'کارمند یافت نشد.' });

  const allowedIds = scopedUserIds(req.adminUser);
  if (allowedIds !== null && !allowedIds.includes(user.id)) {
    return res.status(403).json({ error: 'به این کارمند دسترسی ندارید.' });
  }

  const to = todayDateString();
  const fromDate = new Date();
  fromDate.setDate(fromDate.getDate() - 30);
  const from = fromDate.toISOString().slice(0, 10);
  const records = attendanceRepository.listByUserAndRange(user.id, from, to);
  const enrichedRecords = records.map((r) => ({ ...r, summary: dayService.summarizeRecord(r) }));
  const rangeSummary = dayService.summarizeRange(records);

  res.json({
    id: user.id,
    telegramUserId: user.telegram_user_id,
    fullName: user.full_name,
    personnelCode: user.personnel_code,
    department: user.department,
    role: user.role,
    managerId: user.manager_id,
    isActive: !!user.is_active,
    createdAt: user.created_at,
    last30Days: { from, to, ...rangeSummary },
    recentRecords: enrichedRecords,
  });
});

// ---------- نرخ ساعتی (Phase 20؛ فقط نقش‌های دارای users.write) ----------
// نرخ هرگز در پاسخ‌های عمومی کاربر (لیست/پروفایل/export/جزئیات) نمی‌آید؛ فقط همین مسیر و PATCH پایین.
// پاسخ: { hourlyRateKt: عدد | null }  (هزار تومان در ساعت)

const MAX_HOURLY_RATE_KT = 100000;
// undefined ⇒ دست‌نخورده | null/'' ⇒ حذف نرخ | عدد صحیح نامنفی (یا رشته‌ی ارقام) ⇒ همان | غیر از این ⇒ { error }
function parseHourlyRateKt(raw) {
  if (raw === undefined) return { skip: true };
  if (raw === null || (typeof raw === 'string' && raw.trim() === '')) return { value: null };
  const n = typeof raw === 'number' ? raw : (typeof raw === 'string' && /^\d{1,6}$/.test(raw.trim()) ? Number(raw.trim()) : NaN);
  if (!Number.isInteger(n) || n < 0 || n > MAX_HOURLY_RATE_KT) return { error: `نرخ ساعتی باید عدد صحیح بین ۰ و ${MAX_HOURLY_RATE_KT} (هزار تومان) باشد.` };
  return { value: n };
}

// تاریخ شروع اعمال نرخ/بیمه (میلادی YYYY-MM-DD، اختیاری). پیش‌فرض برای «تغییرِ نرخِ موجود»: روز اول ماه شمسیِ جاری؛ یعنی ماه‌های قبل با
// مقدار قبلی می‌مانند و ماه جاری کامل با مقدار تازه حساب می‌شود. تعیین «اولین نرخ» (قبلاً تعریف نشده) پیش‌فرض ندارد: برای همه‌ی ماه‌ها اعمال می‌شود.
function parseRateEffectiveFrom(raw) {
  if (raw === undefined || raw === null || raw === '') return { value: undefined };
  if (typeof raw !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw) || Number.isNaN(Date.parse(`${raw}T00:00:00Z`))) return { error: 'تاریخ شروع اعمال باید میلادی و به شکل YYYY-MM-DD باشد.' };
  return { value: raw };
}
function rateFromFor(before, explicit) {
  if (explicit) return explicit;
  if (before === undefined || before === null) return undefined;
  return require('../../../utils/jalali').jalaliMonthRange({ date: new Date() }).from;
}

const MAX_INSURANCE_TOMAN = 1000000000;
function parseInsuranceToman(raw) {
  if (raw === undefined) return { skip: true };
  if (raw === null || (typeof raw === 'string' && raw.trim() === '')) return { value: null };
  const n = typeof raw === 'number' ? raw : (typeof raw === 'string' && /^\d{1,10}$/.test(raw.trim()) ? Number(raw.trim()) : NaN);
  if (!Number.isInteger(n) || n < 0 || n > MAX_INSURANCE_TOMAN) return { error: 'کسر بیمه باید عدد صحیح نامنفی (تومان) باشد.' };
  return { value: n };
}

router.get('/admin/users/:id/hourly-rate', requirePermission('users.write'), (req, res) => {
  const id = parseInt(req.params.id, 10);
  const rate = usersRepository.getHourlyRateKt(id);
  if (rate === undefined) return res.status(404).json({ error: 'کارمند یافت نشد.' });
  res.json({ hourlyRateKt: rate, insuranceDeductionToman: usersRepository.getInsuranceDeductionToman(id) ?? null });
});

// ---------- ویرایش پروفایل کارمند (فقط ادمین کل) ----------

router.patch('/admin/users/:id', requirePermission('users.write'), (req, res) => {
  const id = parseInt(req.params.id, 10);
  const user = usersRepository.findById(id);
  if (!user) return res.status(404).json({ error: 'کارمند یافت نشد.' });

  const { fullName, personnelCode, department, role, managerId, isActive, telegramUserId } =
    req.body || {};
  const rateIn = parseHourlyRateKt((req.body || {}).hourlyRateKt);
  if (rateIn.error) return res.status(400).json({ error: rateIn.error });
  const insIn = parseInsuranceToman((req.body || {}).insuranceDeductionToman);
  if (insIn.error) return res.status(400).json({ error: insIn.error });
  const rateFromIn = parseRateEffectiveFrom((req.body || {}).rateEffectiveFrom);
  if (rateFromIn.error) return res.status(400).json({ error: rateFromIn.error });
  const nextRole = role !== undefined && ROLES.includes(role) ? role : undefined;
  const selfNoRoleChange = id === req.adminUser.id && (nextRole === undefined || nextRole === user.role);
  const denied = selfNoRoleChange ? null : adminManagementDenied(req, user.role, nextRole);
  if (denied) return res.status(403).json({ error: denied });
  // جلوگیری از قفل شدن پنل: ادمین نباید خودش را غیرفعال یا تنزل نقش کند
  if (id === req.adminUser.id) {
    if (isActive !== undefined && !isActive) {
      return res.status(400).json({ error: 'نمی‌توانید حساب خودتان را غیرفعال کنید.' });
    }
    if (role !== undefined && role !== req.adminUser.role) {
      return res.status(400).json({ error: 'نمی‌توانید نقش خودتان را تغییر دهید.' });
    }
  }
  if (telegramUserId) {
    const other = usersRepository.findByTelegramId(String(telegramUserId));
    if (other && other.id !== id) {
      return res.status(409).json({ error: 'این آیدی تلگرام برای کارمند دیگری ثبت شده است.' });
    }
  }
  if (managerId && Number(managerId) === id) {
    return res.status(400).json({ error: 'کارمند نمی‌تواند مدیر خودش باشد.' });
  }

  const fields = {};
  if (fullName !== undefined) fields.full_name = fullName;
  if (personnelCode !== undefined) fields.personnel_code = personnelCode;
  if (department !== undefined) fields.department = department;
  if (role !== undefined && ROLES.includes(role)) fields.role = role;
  if (managerId !== undefined) fields.manager_id = managerId || null;
  if (isActive !== undefined) fields.is_active = isActive ? 1 : 0;
  if (telegramUserId !== undefined) fields.telegram_user_id = telegramUserId || null;
  if (user.role === 'demo') {
    delete fields.telegram_user_id; // دمو فقط سایت: بدون بات و بدون سرپرست
    delete fields.manager_id;
  }

  let updated;
  try {
    updated = usersRepository.updateUser(id, fields);
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) {
      return res.status(409).json({ error: 'کد پرسنلی یا آیدی تلگرام تکراری است.' });
    }
    throw err;
  }
  if (fields.manager_id !== undefined || fields.role !== undefined || fields.is_active !== undefined) {
    refreshTeamReview([updated.manager_id, updated.id, user.manager_id]);
  }

  // Phase 20: نرخ ساعتی جدا از بقیه‌ی فیلدها ذخیره و ممیزی می‌شود (مقدار قبل/بعد فقط در before/after ساختاریافته؛ نه در meta/متن آزاد و نه در پاسخ)
  if (!rateIn.skip) {
    const beforeRate = usersRepository.getHourlyRateKt(id);
    // اگر تاریخ اعمال صریح داده شده، مقدارِ مؤثر «در همان تاریخ» هم مقایسه می‌شود (نرخ فعلی ممکن است قبلاً از ماه جاری عوض شده باشد و برای ماه‌های قبل هنوز قدیمی بماند)
    const effectiveAtFrom = rateFromIn.value ? usersRepository.rateOn(usersRepository.getRateTimeline(id, 'rate'), rateFromIn.value) : undefined;
    if ((beforeRate === undefined ? null : beforeRate) !== rateIn.value || (rateFromIn.value && effectiveAtFrom !== rateIn.value)) {
      usersRepository.setHourlyRateKt(id, rateIn.value, { effectiveFrom: rateFromFor(beforeRate, rateFromIn.value) });
      auditChange(req, {
        action: 'employee_hourly_rate_changed',
        entityType: 'user',
        entityId: id,
        before: { hourly_rate_kt: beforeRate === undefined ? null : beforeRate },
        after: { hourly_rate_kt: rateIn.value },
        meta: { targetUserId: id },
      });
    }
  }

  if (!insIn.skip) {
    const beforeIns = usersRepository.getInsuranceDeductionToman(id);
    if ((beforeIns === undefined ? null : beforeIns) !== insIn.value) {
      usersRepository.setInsuranceDeductionToman(id, insIn.value, { effectiveFrom: rateFromFor(beforeIns, rateFromIn.value) });
      auditChange(req, {
        action: 'employee_insurance_deduction_changed',
        entityType: 'user',
        entityId: id,
        before: { insurance_deduction_toman: beforeIns === undefined ? null : beforeIns },
        after: { insurance_deduction_toman: insIn.value },
        meta: { targetUserId: id },
      });
    }
  }

  auditChange(req, {
    action: 'employee_profile_edited',
    entityType: 'user',
    entityId: id,
    before: userView(user),
    after: userView(updated),
    meta: { targetUserId: id, fields: Object.keys(fields) },
  });

  res.json(updated);
});

// ---------- باطل‌کردن همه‌ی نشست‌های پنل یک کاربر (فقط ادمین کل، با دلیل اجباری) ----------
// کاربر در درخواست بعدی‌اش ۴۰۱ می‌گیرد و باید دوباره وارد شود. اگر ادمین نشست‌های خودش را باطل کند، خودش هم خارج می‌شود.
router.post('/admin/users/:id/revoke-sessions', requirePermission('users.write'), (req, res) => {
  const id = parseInt(req.params.id, 10);
  const user = usersRepository.findById(id);
  if (!user) return res.status(404).json({ error: 'کارمند یافت نشد.' });
  const denied = adminManagementDenied(req, user.role, undefined);
  if (denied && id !== req.adminUser.id) return res.status(403).json({ error: denied });
  const reason = requireReason(req, res);
  if (reason === null) return undefined;

  const version = usersRepository.revokeSessions(id);
  auditChange(req, {
    action: 'user_sessions_revoked',
    entityType: 'user',
    entityId: id,
    before: { session_version: user.session_version },
    after: { session_version: version },
    reason,
    meta: { targetUserId: id },
  });
  const selfLoggedOut = id === req.adminUser.id;
  if (selfLoggedOut) res.setHeader('Set-Cookie', buildClearCookie(req));
  res.json({ ok: true, selfLoggedOut });
});

// ---------- حذف کارمند (فقط ادمین کل) ----------
// بدون ?force=1: اگر کارمند سابقه‌ی تردد/مرخصی/اعتراض داشته باشد، ۴۰۹ با شمارش سوابق برمی‌گردد
// تا پنل هشدار بدهد. با ?force=1: حذف دائمی همراه با سوابق.

router.delete('/admin/users/:id', requirePermission('users.write'), (req, res) => {
  const id = parseInt(req.params.id, 10);
  const user = usersRepository.findById(id);
  if (!user) return res.status(404).json({ error: 'کارمند یافت نشد.' });
  if (id === req.adminUser.id) {
    return res.status(400).json({ error: 'نمی‌توانید حساب خودتان را حذف کنید.' });
  }
  const denied = adminManagementDenied(req, user.role, undefined);
  if (denied) return res.status(403).json({ error: denied });

  const counts = usersRepository.getHistoryCounts(id);
  const hasHistory = counts.attendance + counts.leave + counts.disputes > 0;
  if (hasHistory && req.query.force !== '1') {
    return res.status(409).json({
      code: 'HAS_HISTORY',
      counts,
      error: 'این کارمند سوابق ثبت‌شده دارد.',
    });
  }

  usersRepository.deleteUserPermanently(id);

  auditChange(req, {
    action: 'employee_deleted',
    entityType: 'user',
    entityId: id,
    before: userView(user),
    after: null,
    meta: { targetUserId: id, removed: counts },
  });

  res.json({ ok: true, removed: counts });
});

// ---------- پرونده‌ی کامل یک کارمند ----------

router.get('/admin/users/:id/details', requirePermission('users.details.read'), (req, res) => {
  const user = usersRepository.findById(parseInt(req.params.id, 10));
  if (!user) return res.status(404).json({ error: 'کارمند یافت نشد.' });
  if (user.id !== req.adminUser.id && !canAccessUser(req.adminUser, user.id)) {
    return res.status(403).json({ error: 'به این کارمند دسترسی ندارید.' });
  }
  const { from, to } = parseRange(req.query, 30);
  const records = attendanceRepository.listByUserAndRange(user.id, from, to);
  const manager = user.manager_id ? usersRepository.findById(user.manager_id) : null;
  const team = usersRepository.listUsers({ managerId: user.id }).map(userBrief);
  const today = todayDateString();
  const todayRecord = attendanceRepository.findTodayRecord(user.id);

  let audits = [];
  if (isAdmin(req.adminUser)) {
    const own = auditRepository.search({ userId: user.id, limit: 100 });
    const about = auditRepository.search({ q: `"targetUserId":${user.id}`, limit: 100 });
    const seen = new Set();
    audits = [...own, ...about]
      .filter((r) => (seen.has(r.id) ? false : seen.add(r.id)))
      .sort((a, b) => (a.occurred_at < b.occurred_at ? 1 : -1))
      .slice(0, 100)
      .map((r) => ({ ...r, userFullName: r.user_id ? usersRepository.findById(r.user_id)?.full_name : null }));
  }

  res.json({
    user: {
      ...userBrief(user),
      managerId: user.manager_id,
      managerName: manager ? manager.full_name : null,
      shiftId: (shiftsRepository.findByUserId(user.id) || {}).id ?? null, // B1: شیفتِ مؤثر امروز (طبق تاریخ اعمال)
      createdAt: user.created_at,
      updatedAt: user.updated_at,
    },
    range: { from, to },
    todayState: todayRecord ? enrichRecord(todayRecord) : null,
    stats: aggregateRecords(records),
    records: records.map((r) => enrichRecord(r)),
    remoteDays: (() => { try { return require('../../../services/remoteDayDetailService').buildRemoteDays(user.id, from, to); } catch (err) { console.error('[remoteDays]', err.message); return []; } })(),
    leaves: leaveRepository.listByUser(user.id),
    disputes: disputeRepository.listByUser(user.id),
    team,
    audit: audits,
    onLeaveToday: leaveRepository.hasApprovedLeaveOnDate(user.id, today, 'leave'),
    lateLimit: (() => { try { return lateLimitService.monthSummary(user.id); } catch (_) { return null; } })(), // D3: «۲ از ۳» (limit=۰ ⇒ سقف تعریف نشده)
  });
});

router.post('/admin/users/:id/message', requirePermission('users.message'), (req, res) => {
  const user = usersRepository.findById(parseInt(req.params.id, 10));
  if (!user) return res.status(404).json({ error: 'کارمند یافت نشد.' });
  if (!canAccessUser(req.adminUser, user.id)) {
    return res.status(403).json({ error: 'به این کارمند دسترسی ندارید.' });
  }
  const text = ((req.body && req.body.text) || '').trim();
  if (!text) return res.status(400).json({ error: 'متن پیام خالی است.' });
  if (!user.telegram_user_id) return res.status(400).json({ error: 'این کارمند آیدی تلگرام ثبت‌شده ندارد.' });
  sendMessage(user.telegram_user_id, `📩 پیام از ${req.adminUser.full_name}:\n\n${text}`).then((ok) => {
    audit(req, 'admin_message_sent', { targetUserId: user.id, delivered: ok });
    if (!ok) return res.status(502).json({ error: 'ارسال پیام ناموفق بود (بات تنظیم نشده یا کاربر بات را مسدود کرده).' });
    res.json({ ok: true });
  });
});

module.exports = router;
