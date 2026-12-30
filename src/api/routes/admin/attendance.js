// رکوردهای تردد و استراحت‌ها: جستجو، خروجی، جزئیات، ایجاد/اصلاح/حذف.
// (تقسیم‌شده از admin.js/adminPanel.js؛ URLها و رفتار بدون تغییر. احراز هویت در index.js یک‌بار اعمال می‌شود.)

const express = require('express');
const router = express.Router();

const { getDb } = require('../../../db/connection');
const { requirePermission } = require('../../../middleware/permissions');
const usersRepository = require('../../../repositories/usersRepository');
const attendanceRepository = require('../../../repositories/attendanceRepository');
const dayService = require('../../../engine/dayService');
const breakRepository = require('../../../repositories/breakRepository');
const disputeRepository = require('../../../repositories/disputeRepository');
const auditRepository = require('../../../repositories/auditRepository');
const { notifyUser } = require('../../../bot/notifier');
const { buildRangeCardSheets } = require('../../../services/employeeCardService');
const { sendSheets, exportAuditFields } = require('../../../utils/xlsx'); // S5-1a: پیش‌فرض CSV؛ ?format=xlsx ⇒ xlsx (بدون exceljs ⇒ CSV + اعلام fallback)
const { isoDateToJalaliString, jalaliRangeLabel } = require('../../../utils/jalali');
const { DATE_RE, STATUSES, scopedUserIds, visibleUsers, canAccessUser, parseRange, isoOrNull, enrichRecord, requireReason, audit, auditChange } = require('./common');
const { attendanceRecordView, breakView } = require('../../../utils/auditViews');
const quotaGuard = require('./recordEditQuota'); // مرحله ۲: سقف ماهانه‌ی اصلاح رکورد سرپرست
const recordEditQuotaService = require('../../../services/recordEditQuotaService');
const monthLock = require('./monthLock'); // S5-3c: قفل ماه بسته
const remoteRepo = require('../../../repositories/remoteWorkRepository');
const { reviewScopeFailure } = require('../../../services/remoteWorkAdminService');

const { isAdmin, isOwner } = require('../../../utils/roles');
// تایم پرت دستی: مقدار نهایی روز به دقیقه (عدد صحیح ۰ تا ۱۴۴۰). نبودن ⇒ undefined (بدون تغییر)
function parseIdle(v) {
  if (v === undefined || v === null || v === '') return undefined;
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 && n <= 1440 ? n : NaN;
}
const IDLE_ERROR = 'تایم پرت باید عددی بین ۰ تا ۱۴۴۰ دقیقه باشد.';

// ---------- اصلاح دستی رکورد تردد (فقط ادمین کل) ----------

router.patch('/admin/attendance-records/:id', requirePermission('records.edit'), quotaGuard.forRecord, (req, res) => {
  const id = parseInt(req.params.id, 10);
  const record = attendanceRepository.findById(id);
  if (!record) return res.status(404).json({ error: 'رکورد یافت نشد.' });
  const allowedIds = scopedUserIds(req.adminUser);
  if (allowedIds !== null && !allowedIds.includes(record.user_id)) {
    return res.status(403).json({ error: 'به این کارمند دسترسی ندارید.' });
  }

  const { checkInTime, checkOutTime, status } = req.body || {};
  // مالک مجبور به ذکر دلیل نیست؛ بقیه (ادمین/سرپرست) هنوز الزامی است.
  const reason = typeof (req.body || {}).reason === 'string' ? req.body.reason.trim() : '';
  if (!reason && !isOwner(req.adminUser)) {
    return res.status(400).json({ error: 'ذکر دلیل اصلاح الزامی است.' });
  }

  if (status !== undefined && !['normal', 'late', 'incomplete', 'leave', 'holiday'].includes(status)) {
    return res.status(400).json({ error: 'وضعیت نامعتبر است.' });
  }
  for (const v of [checkInTime, checkOutTime]) {
    if (v && Number.isNaN(new Date(v).getTime())) {
      return res.status(400).json({ error: 'ساعت نامعتبر است.' });
    }
  }
  const fields = {};
  if (checkInTime !== undefined) fields.check_in_time = checkInTime;
  if (checkOutTime !== undefined) fields.check_out_time = checkOutTime;
  if (status !== undefined) fields.status = status;
  const idle = parseIdle((req.body || {}).idleMinutes);
  if (Number.isNaN(idle)) return res.status(400).json({ error: IDLE_ERROR });
  const oldIdle = Number(record.idle_minutes) || 0;
  if (idle !== undefined && idle !== oldIdle) {
    fields.idle_minutes = idle;
    // ساعت مفیدِ دستی عدد نهایی است؛ برای اینکه تغییر تایم پرت اثر کند، به همان اندازه جابه‌جا می‌شود
    if (record.manual_effective_minutes != null) {
      const eff = record.manual_effective_minutes - (idle - oldIdle);
      if (eff < 0) return res.status(400).json({ error: 'تایم پرت از ساعت مفید ثبت‌شده‌ی این روز بیشتر است.' });
      fields.manual_effective_minutes = Math.min(eff, 1440);
    }
  }

  const lock = monthLock.guard(req, res, { from: record.record_date, reason });
  if (lock === false) return undefined;
  const updated = attendanceRepository.manualUpdate(id, fields);
  monthLock.adjust(req, lock, { action: 'attendance_record_manually_fixed', entityType: 'attendance_record', entityId: id, userId: record.user_id, date: record.record_date, details: { fields: Object.keys(fields) } });

  auditChange(req, {
    action: 'attendance_record_manually_fixed',
    entityType: 'attendance_record',
    entityId: id,
    before: { ...attendanceRecordView(record), ...('idle_minutes' in fields ? { idle_minutes: oldIdle } : {}) },
    after: { ...attendanceRecordView(updated), ...('idle_minutes' in fields ? { idle_minutes: updated.idle_minutes } : {}) },
    reason,
    meta: { recordId: id, targetUserId: record.user_id, fields: Object.keys(fields) },
  });

  const employee = usersRepository.findById(record.user_id);
  if (employee?.telegram_user_id) {
    notifyUser(
      employee.telegram_user_id,
      `رکورد تردد شما در تاریخ ${record.record_date} توسط ${isAdmin(req.adminUser) ? 'ادمین' : 'سرپرست'} اصلاح شد.${reason ? `\nدلیل: ${reason}` : ''}`
    );
  }

  res.json(updated);
});

// سهمیه‌ی باقی‌مانده‌ی اصلاح رکورد در ماه شمسی جاری (برای نوار مودال رکورد). ادمین/مالک: exempt=true.
router.get('/admin/me/record-edit-quota', requirePermission('records.edit'), (req, res) => {
  res.json({ ok: true, ...recordEditQuotaService.getUsage(req.adminUser) });
});

// ---------- جستجو و مرور همه‌ی رکوردهای تردد ----------

function filteredAttendance(req) {
  const { from, to } = parseRange(req.query, 7);
  const { userId, department, status, q } = req.query;
  let users = visibleUsers(req.adminUser);
  if (userId) users = users.filter((u) => String(u.id) === String(userId));
  if (department) users = users.filter((u) => (u.department || '') === department);
  if (q) {
    const needle = q.toString().trim().toLowerCase();
    users = users.filter(
      (u) =>
        (u.full_name || '').toLowerCase().includes(needle) ||
        (u.personnel_code || '').toLowerCase().includes(needle)
    );
  }
  const limit = Math.min(parseInt(req.query.limit, 10) || 500, 2000);
  const records = attendanceRepository.search({
    from,
    to,
    userIds: users.map((u) => u.id),
    status: STATUSES.includes(status) ? status : null,
    limit,
  });
  const userMap = new Map(users.map((u) => [u.id, u]));
  return { from, to, records, userMap };
}

// نمایش ساعت‌های دورکاری در ردیف همان روز: هر رکورد فیلد remoteSessions می‌گیرد (بدون IP).
// روزی که فقط نشست دورکاری دارد (مثلاً هنوز در انتظار تأیید یا ردشده) یک ردیف «فقط دورکاری» (id = null، remoteOnly = true) می‌سازد.
// با فیلتر وضعیت، ردیف‌های فقط‌دورکاری نمی‌آیند (وضعیت ندارند). رکورد رسمی و محاسبات تغییر نمی‌کنند.
function remoteSessionView(s) {
  return {
    id: s.id, status: s.status, autoClosed: s.auto_closed === 1,
    startAt: s.approved_start_at || s.start_at, endAt: s.approved_end_at || s.end_at,
    open: !s.end_at,
  };
}

router.get('/admin/attendance', requirePermission('attendance.read'), (req, res) => {
  const { from, to, records, userMap } = filteredAttendance(req);
  const userIds = [...userMap.keys()];
  const byDay = new Map();
  for (const s of remoteRepo.listInRangeForRecords(userIds, from, to)) {
    const key = `${s.user_id}|${s.work_date}`;
    if (!byDay.has(key)) byDay.set(key, []);
    byDay.get(key).push(remoteSessionView(s));
  }
  const used = new Set();
  const rows = records.map((r) => {
    const segments = attendanceRepository.listSegments(r.id);
    const key = `${r.user_id}|${r.record_date}`;
    used.add(key);
    return { ...enrichRecord(r, userMap), segments, segmentCount: segments.length, remoteSessions: byDay.get(key) || [] };
  });
  if (!req.query.status) {
    for (const [key, sessions] of byDay) {
      if (used.has(key)) continue;
      const [uid, date] = key.split('|');
      const u = userMap.get(Number(uid));
      rows.push({
        id: null, remoteOnly: true, user_id: Number(uid), record_date: date,
        check_in_time: null, check_out_time: null, check_in_ip: null, status: null, via_remote: 0,
        user: u ? { id: u.id, fullName: u.full_name, department: u.department || '', personnelCode: u.personnel_code || '' } : null,
        breaks: [], segments: [], segmentCount: 0, breakMinutes: 0, idleMinutes: 0, summary: { effectiveMinutes: null, lateMinutes: 0 },
        remoteSessions: sessions,
      });
    }
    rows.sort((a, b) => (a.record_date < b.record_date ? 1 : a.record_date > b.record_date ? -1 : 0));
  }
  res.json({ from, to, count: rows.length, records: rows });
});

const EXPORT_WEEKDAYS = ['شنبه', 'یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه'];
const EXPORT_STATUS = { normal: 'عادی', late: 'تأخیر', incomplete: 'ناقص (بدون خروج)', leave: 'مرخصی', holiday: 'تعطیل' };

router.get('/admin/attendance/export', requirePermission('attendance.read'), (req, res) => {
  const { from, to, records, userMap } = filteredAttendance(req);
  const fmt = (iso) => (iso ? new Date(iso).toLocaleString('fa-IR') : '');
  const rows = records.map((r) => {
    const e = enrichRecord(r, userMap);
    return [
      e.user?.fullName || '', e.user?.personnelCode || '', e.user?.department || '',
      r.record_date, isoDateToJalaliString(r.record_date), fmt(r.check_in_time), r.check_in_ip || '', fmt(r.check_out_time),
      r.check_out_ip || '', e.breakMinutes, e.summary.effectiveMinutes ?? '', e.summary.lateMinutes,
      e.summary.earlyLeaveMinutes, e.summary.overtimeMinutes, r.status,
      ...(() => { const s = e.summary.effectiveMinutes === null ? null : dayService.breakSplit(r); return [s ? s.paid : '', s ? s.unpaid : '']; })(), // C1
      EXPORT_WEEKDAYS[(new Date(`${r.record_date}T00:00:00Z`).getUTCDay() + 1) % 7], EXPORT_STATUS[r.status] || r.status || '', e.user?.role || '', r.created_at || '', r.updated_at || '', e.idleMinutes,
    ];
  });
  // CSV: همان جدول تخت قبلی (بدون تغییر). xlsx: کارتکس — برای هر کارمند یک شیت (مشخصات بالا + همه‌ی روزهای بازه + جمع کل)
  // کارمندان شیت: همان‌هایی که فیلتر اسکوپ/دپارتمان/کارمند انتخاب کرده (حتی بدون رکورد در بازه ⇒ همه‌ی روزها «غیبت»).
  const csv = {
    headers: ['نام', 'کد پرسنلی', 'دپارتمان', 'تاریخ', 'تاریخ شمسی', 'ورود', 'IP ورود', 'خروج', 'IP خروج',
      'دقیقه استراحت', 'دقیقه مفید', 'دقیقه تأخیر', 'دقیقه خروج زودهنگام', 'دقیقه اضافه‌کاری', 'وضعیت',
      'استراحت با حقوق (دقیقه)', 'استراحت بدون حقوق (دقیقه)',
      'روز هفته', 'وضعیت (فارسی)', 'نقش', 'زمان ایجاد رکورد', 'آخرین ویرایش', 'تایم پرت (دقیقه)'],
    rows,
  };
  const sheets = () => buildRangeCardSheets({ users: [...userMap.values()], from, to });
  // S5-1c: audit درست قبل از ارسال بدنه و با قالب واقعاً تحویل‌شده (csv/xlsx/fallback/streamed)
  // نام فایل: «نام کارمند - ماه/بازه» (مثلاً «افرا آقاداود - آبان 1405»)؛ برای چند کارمند «رکوردهای تردد - بازه»
  const exportPeople = [...userMap.values()];
  const exportWho = exportPeople.length === 1 ? (exportPeople[0].full_name || 'کارمند') : 'رکوردهای تردد';
  return sendSheets(req, res, `${exportWho} - ${jalaliRangeLabel(from, to)}.csv`, sheets, {
    csv,
    onExport: (info) => audit(req, 'attendance_exported', { from, to, count: rows.length, ...exportAuditFields(info) }),
  });
});

// ---------- جزئیات یک رکورد (استراحت‌ها، IPها، تاریخچه‌ی تغییرات) ----------

router.get('/admin/attendance-records/:id', requirePermission('attendance.read'), (req, res) => {
  const record = attendanceRepository.findById(parseInt(req.params.id, 10));
  if (!record) return res.status(404).json({ error: 'رکورد یافت نشد.' });
  if (!canAccessUser(req.adminUser, record.user_id)) {
    return res.status(403).json({ error: 'به این رکورد دسترسی ندارید.' });
  }
  let history = [];
  if (isAdmin(req.adminUser)) {
    history = auditRepository
      .search({ q: `"recordId":${record.id}`, limit: 50 })
      .map((r) => ({ ...r, userFullName: r.user_id ? usersRepository.findById(r.user_id)?.full_name : null }));
  }
  const disputes = disputeRepository
    .listByUser(record.user_id)
    .filter((d) => d.attendance_record_id === record.id);
  const segments = attendanceRepository.listSegments(record.id);
  // دورکاری همان روز (همه‌ی وضعیت‌ها) برای اصلاح ساعت در مودال رکورد؛ بدون IP. canReview = مجوز و اسکوپ تأیید/اصلاح (سرور دوباره بررسی می‌کند)
  const target = usersRepository.findById(record.user_id) || null;
  const canReview = !reviewScopeFailure(req.adminUser, target);
  const onsiteOverlap = record.via_remote === 0 && Boolean(record.check_in_time);
  const remoteSessions = remoteRepo.listForUserDate(record.user_id, record.record_date)
    .filter((x) => x.work_date === record.record_date)
    .map((x) => ({
      id: x.id, status: x.status, autoClosed: x.auto_closed === 1, open: !x.end_at,
      startAt: x.start_at, endAt: x.end_at, approvedStartAt: x.approved_start_at, approvedEndAt: x.approved_end_at,
      reviewNote: x.review_note || null, overlapsOnsite: onsiteOverlap, canReview,
    }));
  res.json({ ...enrichRecord(record), history, disputes, segments, segmentCount: segments.length, remoteSessions });
});

router.delete('/admin/attendance-records/:id/segments/:seq', requirePermission('records.edit'), quotaGuard.forRecord, (req, res) => {
  const reason = requireReason(req, res);
  if (reason === null) return undefined;
  const record = attendanceRepository.findById(parseInt(req.params.id, 10));
  const seq = parseInt(req.params.seq, 10);
  if (!record) return res.status(404).json({ error: 'رکورد یافت نشد.' });
  if (!canAccessUser(req.adminUser, record.user_id)) return res.status(403).json({ error: 'به این کارمند دسترسی ندارید.' });
  if (!Number.isInteger(seq) || seq <= 1) return res.status(400).json({ error: 'فقط نوبت ورود مجدد قابل حذف است.' });
  const lock = monthLock.guard(req, res, { from: record.record_date, reason });
  if (lock === false) return undefined;
  const removed = attendanceRepository.removeReEntrySegment(record.id, seq);
  if (!removed) return res.status(404).json({ error: 'نوبت ورود مجدد یافت نشد.' });
  monthLock.adjust(req, lock, { action: 'attendance_segment_deleted', entityType: 'attendance_segment', entityId: removed.id, userId: record.user_id, date: record.record_date });
  auditChange(req, {
    action: 'attendance_segment_deleted', entityType: 'attendance_segment', entityId: removed.id,
    before: removed, after: null, reason,
    meta: { recordId: record.id, segmentId: removed.id, segmentSeq: seq, targetUserId: record.user_id },
  });
  return res.json({ ok: true, segments: attendanceRepository.listSegments(record.id) });
});

// ---------- اصلاح دستی نوبت‌ها: افزودن نوبت دوم/بعدی و ویرایش ساعت‌های هر نوبت ----------

function segmentErrorStatus(code) { return code === 'NOT_FOUND' ? 404 : 409; }

function notifySegmentChange(req, record, reason, what) {
  const employee = usersRepository.findById(record.user_id);
  if (employee?.telegram_user_id) {
    notifyUser(employee.telegram_user_id, `${what} در رکورد تردد شما (${record.record_date}) توسط ${isAdmin(req.adminUser) ? 'ادمین' : 'سرپرست'} ثبت/اصلاح شد.${reason ? `\nدلیل: ${reason}` : ''}`);
  }
}

router.post('/admin/attendance-records/:id/segments', requirePermission('records.edit'), quotaGuard.forRecord, (req, res) => {
  const reason = requireReason(req, res);
  if (reason === null) return undefined;
  const record = attendanceRepository.findById(parseInt(req.params.id, 10));
  if (!record) return res.status(404).json({ error: 'رکورد یافت نشد.' });
  if (!canAccessUser(req.adminUser, record.user_id)) return res.status(403).json({ error: 'به این کارمند دسترسی ندارید.' });
  const ci = isoOrNull((req.body || {}).checkInTime);
  const co = isoOrNull((req.body || {}).checkOutTime);
  if (!ci || ci === 'INVALID' || co === 'INVALID') return res.status(400).json({ error: 'ساعت ورود (و در صورت وجود خروج) باید معتبر باشد.' });
  if (co && new Date(co) < new Date(ci)) return res.status(400).json({ error: 'ساعت خروج نمی‌تواند قبل از ورود باشد.' });
  const lock = monthLock.guard(req, res, { from: record.record_date, reason });
  if (lock === false) return undefined;
  const result = attendanceRepository.addManualSegment(record.id, { checkInTime: ci, checkOutTime: co || null });
  if (result.error) return res.status(segmentErrorStatus(result.error)).json({ code: result.error, error: result.message });
  const seg = result.segment;
  monthLock.adjust(req, lock, { action: 'attendance_segment_manually_created', entityType: 'attendance_segment', entityId: seg.id, userId: record.user_id, date: record.record_date });
  auditChange(req, {
    action: 'attendance_segment_manually_created', entityType: 'attendance_segment', entityId: seg.id,
    before: null, after: { seq: seg.seq, check_in_time: seg.check_in_time, check_out_time: seg.check_out_time }, reason,
    meta: { recordId: record.id, segmentId: seg.id, segmentSeq: seg.seq, targetUserId: record.user_id },
  });
  notifySegmentChange(req, record, reason, `نوبت ${seg.seq}`);
  return res.status(201).json({ ok: true, segment: seg, segments: attendanceRepository.listSegments(record.id), record: enrichRecord(attendanceRepository.findById(record.id)) });
});

router.patch('/admin/attendance-records/:id/segments/:seq', requirePermission('records.edit'), quotaGuard.forRecord, (req, res) => {
  const reason = requireReason(req, res);
  if (reason === null) return undefined;
  const record = attendanceRepository.findById(parseInt(req.params.id, 10));
  const seq = parseInt(req.params.seq, 10);
  if (!record) return res.status(404).json({ error: 'رکورد یافت نشد.' });
  if (!canAccessUser(req.adminUser, record.user_id)) return res.status(403).json({ error: 'به این کارمند دسترسی ندارید.' });
  if (!Number.isInteger(seq) || seq < 1) return res.status(400).json({ error: 'شماره نوبت نامعتبر است.' });
  const ci = isoOrNull((req.body || {}).checkInTime);
  const co = isoOrNull((req.body || {}).checkOutTime);
  if (ci === 'INVALID' || co === 'INVALID') return res.status(400).json({ error: 'ساعت نامعتبر است.' });
  if (ci === null) return res.status(400).json({ error: 'ساعت ورود نوبت نمی‌تواند خالی باشد.' });
  if (ci === undefined && co === undefined) return res.status(400).json({ error: 'ساعتی برای اصلاح ارسال نشده است.' });
  const before = attendanceRepository.listSegments(record.id).find((s) => s.seq === seq);
  if (!before) return res.status(404).json({ error: 'نوبت یافت نشد.' });
  const lock = monthLock.guard(req, res, { from: record.record_date, reason });
  if (lock === false) return undefined;
  const result = attendanceRepository.updateSegmentManual(record.id, seq, { checkInTime: ci, checkOutTime: co });
  if (result.error) return res.status(segmentErrorStatus(result.error)).json({ code: result.error, error: result.message });
  const seg = result.segment;
  monthLock.adjust(req, lock, { action: 'attendance_segment_manually_edited', entityType: 'attendance_segment', entityId: seg.id ?? null, userId: record.user_id, date: record.record_date, details: { seq } });
  auditChange(req, {
    action: 'attendance_segment_manually_edited', entityType: 'attendance_segment', entityId: seg.id ?? record.id,
    before: { seq, check_in_time: before.check_in_time, check_out_time: before.check_out_time },
    after: { seq, check_in_time: seg.check_in_time, check_out_time: seg.check_out_time }, reason,
    meta: { recordId: record.id, segmentId: seg.id ?? null, segmentSeq: seq, targetUserId: record.user_id },
  });
  notifySegmentChange(req, record, reason, `نوبت ${seq}`);
  return res.json({ ok: true, segment: seg, segments: attendanceRepository.listSegments(record.id), record: enrichRecord(attendanceRepository.findById(record.id)) });
});

router.post('/admin/attendance-records', requirePermission('records.edit'), quotaGuard.forNewRecord, (req, res) => {
  const reason = requireReason(req, res);
  if (reason === null) return undefined;
  const { userId, date, checkInTime, checkOutTime, status, effectiveMinutes } = req.body || {};
  const user = usersRepository.findById(parseInt(userId, 10));
  if (!user) return res.status(404).json({ error: 'کارمند یافت نشد.' });
  if (!canAccessUser(req.adminUser, user.id)) return res.status(403).json({ error: 'به این کارمند دسترسی ندارید.' });
  if (!DATE_RE.test(date || '')) return res.status(400).json({ error: 'تاریخ نامعتبر است (YYYY-MM-DD).' });
  const ci = isoOrNull(checkInTime);
  const co = isoOrNull(checkOutTime);
  if (ci === 'INVALID' || co === 'INVALID') return res.status(400).json({ error: 'ساعت نامعتبر است.' });
  if (ci && co && new Date(co) < new Date(ci)) {
    return res.status(400).json({ error: 'ساعت خروج نمی‌تواند قبل از ورود باشد.' });
  }
  const eff = effectiveMinutes === undefined || effectiveMinutes === null || effectiveMinutes === '' ? null : Number(effectiveMinutes);
  if (eff !== null && (!Number.isInteger(eff) || eff < 0 || eff > 1440)) {
    return res.status(400).json({ error: 'ساعت مفید نامعتبر است (بین ۰ تا ۲۴ ساعت).' });
  }
  if (eff !== null && (!ci || !co)) {
    return res.status(400).json({ error: 'برای ثبت ساعت مفید، ساعت ورود و خروج هر دو لازم است.' });
  }
  const idle = parseIdle((req.body || {}).idleMinutes);
  if (Number.isNaN(idle)) return res.status(400).json({ error: IDLE_ERROR });
  if (eff !== null && idle > 0) {
    return res.status(400).json({ error: 'وقتی ساعت مفید را دستی وارد می‌کنید، تایم پرت را خالی بگذارید (عدد دستی نهایی است).' });
  }
  const st = STATUSES.includes(status) ? status : 'normal';
  const existing = getDb()
    .prepare('SELECT id FROM attendance_records WHERE user_id = ? AND record_date = ?')
    .get(user.id, date);
  if (existing) {
    return res.status(409).json({ error: 'برای این کارمند در این تاریخ از قبل رکورد وجود دارد.', recordId: existing.id });
  }
  const lock = monthLock.guard(req, res, { from: date, reason });
  if (lock === false) return undefined;
  const created = attendanceRepository.createManual({
    userId: user.id, recordDate: date, checkInTime: ci, checkOutTime: co, status: st, effectiveMinutes: eff, idleMinutes: idle || 0,
  });
  monthLock.adjust(req, lock, { action: 'attendance_record_manually_created', entityType: 'attendance_record', entityId: created.id, userId: user.id, date });
  auditChange(req, {
    action: 'attendance_record_manually_created',
    entityType: 'attendance_record',
    entityId: created.id,
    before: null,
    after: { ...attendanceRecordView(created), ...(created.idle_minutes ? { idle_minutes: created.idle_minutes } : {}) },
    reason,
    meta: { recordId: created.id, targetUserId: user.id },
  });
  res.status(201).json(enrichRecord(created));
});

router.delete('/admin/attendance-records/:id', requirePermission('records.edit'), quotaGuard.forRecord, (req, res) => {
  const reason = requireReason(req, res);
  if (reason === null) return undefined;
  const record = attendanceRepository.findById(parseInt(req.params.id, 10));
  if (!record) return res.status(404).json({ error: 'رکورد یافت نشد.' });
  if (!canAccessUser(req.adminUser, record.user_id)) return res.status(403).json({ error: 'به این کارمند دسترسی ندارید.' });
  const lock = monthLock.guard(req, res, { from: record.record_date, reason });
  if (lock === false) return undefined;
  attendanceRepository.removeWithBreaks(record.id);
  monthLock.adjust(req, lock, { action: 'attendance_record_deleted', entityType: 'attendance_record', entityId: record.id, userId: record.user_id, date: record.record_date });
  auditChange(req, {
    action: 'attendance_record_deleted',
    entityType: 'attendance_record',
    entityId: record.id,
    before: attendanceRecordView(record),
    after: null,
    reason,
    meta: { recordId: record.id, targetUserId: record.user_id },
  });
  res.json({ ok: true });
});

// ---------- استراحت‌ها ----------

router.post('/admin/attendance-records/:id/breaks', requirePermission('records.edit'), quotaGuard.forRecord, (req, res) => {
  const reason = requireReason(req, res);
  if (reason === null) return undefined;
  const record = attendanceRepository.findById(parseInt(req.params.id, 10));
  if (!record) return res.status(404).json({ error: 'رکورد یافت نشد.' });
  if (!canAccessUser(req.adminUser, record.user_id)) return res.status(403).json({ error: 'به این کارمند دسترسی ندارید.' });
  const { breakType, startTime, endTime } = req.body || {};
  const st = isoOrNull(startTime);
  const en = isoOrNull(endTime);
  if (!st || st === 'INVALID' || en === 'INVALID') return res.status(400).json({ error: 'زمان استراحت نامعتبر است.' });
  if (en && new Date(en) < new Date(st)) return res.status(400).json({ error: 'پایان استراحت قبل از شروع است.' });
  const lock = monthLock.guard(req, res, { from: record.record_date, reason });
  if (lock === false) return undefined;
  const created = breakRepository.createManual({
    attendanceRecordId: record.id,
    breakType: breakType === 'short_break' ? 'short_break' : 'lunch',
    startTime: st,
    endTime: en,
  });
  auditChange(req, {
    action: 'break_record_manually_created',
    entityType: 'break_record',
    entityId: created.id,
    before: null,
    after: breakView(created),
    reason,
    meta: { recordId: record.id, breakId: created.id, targetUserId: record.user_id },
  });
  monthLock.adjust(req, lock, { action: 'break_record_manually_created', entityType: 'break_record', entityId: created.id, userId: record.user_id, date: record.record_date });
  res.status(201).json(created);
});

router.patch('/admin/break-records/:id', requirePermission('records.edit'), quotaGuard.forBreak, (req, res) => {
  const reason = requireReason(req, res);
  if (reason === null) return undefined;
  const br = breakRepository.findById(parseInt(req.params.id, 10));
  if (!br) return res.status(404).json({ error: 'استراحت یافت نشد.' });
  const ownerRec = attendanceRepository.findById(br.attendance_record_id);
  if (!ownerRec || !canAccessUser(req.adminUser, ownerRec.user_id)) return res.status(403).json({ error: 'به این کارمند دسترسی ندارید.' });
  const { breakType, startTime, endTime } = req.body || {};
  const fields = {};
  if (breakType !== undefined) fields.break_type = breakType === 'short_break' ? 'short_break' : 'lunch';
  const st = isoOrNull(startTime);
  const en = isoOrNull(endTime);
  if (st === 'INVALID' || en === 'INVALID') return res.status(400).json({ error: 'زمان نامعتبر است.' });
  if (st) fields.start_time = st;
  if (en !== undefined) fields.end_time = en;
  const startFinal = fields.start_time || br.start_time;
  const endFinal = fields.end_time !== undefined ? fields.end_time : br.end_time;
  if (endFinal && new Date(endFinal) < new Date(startFinal)) {
    return res.status(400).json({ error: 'پایان استراحت قبل از شروع است.' });
  }
  const lock = monthLock.guard(req, res, { from: ownerRec.record_date, reason });
  if (lock === false) return undefined;
  const updated = breakRepository.updateManual(br.id, fields);
  monthLock.adjust(req, lock, { action: 'break_record_manually_edited', entityType: 'break_record', entityId: br.id, userId: ownerRec.user_id, date: ownerRec.record_date, details: { fields: Object.keys(fields) } });
  const record = attendanceRepository.findById(br.attendance_record_id);
  auditChange(req, {
    action: 'break_record_manually_edited',
    entityType: 'break_record',
    entityId: br.id,
    before: breakView(br),
    after: breakView(updated),
    reason,
    meta: { recordId: br.attendance_record_id, breakId: br.id, targetUserId: record?.user_id, fields: Object.keys(fields) },
  });
  res.json(updated);
});

router.delete('/admin/break-records/:id', requirePermission('records.edit'), quotaGuard.forBreak, (req, res) => {
  const reason = requireReason(req, res);
  if (reason === null) return undefined;
  const br = breakRepository.findById(parseInt(req.params.id, 10));
  if (!br) return res.status(404).json({ error: 'استراحت یافت نشد.' });
  const ownerRec = attendanceRepository.findById(br.attendance_record_id);
  if (!ownerRec || !canAccessUser(req.adminUser, ownerRec.user_id)) return res.status(403).json({ error: 'به این کارمند دسترسی ندارید.' });
  const lock = monthLock.guard(req, res, { from: ownerRec.record_date, reason });
  if (lock === false) return undefined;
  breakRepository.remove(br.id);
  monthLock.adjust(req, lock, { action: 'break_record_deleted', entityType: 'break_record', entityId: br.id, userId: ownerRec.user_id, date: ownerRec.record_date });
  const record = attendanceRepository.findById(br.attendance_record_id);
  auditChange(req, {
    action: 'break_record_deleted',
    entityType: 'break_record',
    entityId: br.id,
    before: breakView(br),
    after: null,
    reason,
    meta: { recordId: br.attendance_record_id, breakId: br.id, targetUserId: record?.user_id },
  });
  res.json({ ok: true });
});

module.exports = router;
