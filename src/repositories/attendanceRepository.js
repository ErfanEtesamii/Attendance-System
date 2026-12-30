const { getDb } = require('../db/connection');
const { nowIso, todayDateString } = require('../utils/serverTime');
const shiftsRepository = require('./shiftsRepository');
const settingsRepository = require('./settingsRepository');
const { isOvernightShift, shiftRecordDate } = require('../utils/shiftDay');

// تاریخ رکورد «الان» برای این کاربر (S3-6c). شیفت شب ⇒ روزِ «شروع شیفت» به وقت شرکت (ورود ۲۲:۰۰ و خروج ۰۶:۰۰ روز بعد هر دو در یک رکورد؛
// تا «پایان شیفت + outsideShiftMarginMinutes» هنوز روز قبل است). بقیه (بدون شیفت/شیفت عادی) ⇒ دقیقاً مثل قبل todayDateString().
function currentRecordDate(userId, now = new Date()) {
  const shift = shiftsRepository.findByUserId(userId);
  if (!isOvernightShift(shift)) return todayDateString();
  const s = settingsRepository.getAll();
  return shiftRecordDate(now, shift, { timezone: s.timezone, marginMinutes: s.outsideShiftMarginMinutes });
}

// «رکورد امروز» = رکورد روز جاریِ کاربر طبق currentRecordDate (برای کاربر شیفت شب: رکورد شیفتِ در جریان)
function findTodayRecord(userId) {
  const db = getDb();
  return db
    .prepare('SELECT * FROM attendance_records WHERE user_id = ? AND record_date = ?')
    .get(userId, currentRecordDate(userId));
}

function findById(id) {
  const db = getDb();
  return db.prepare('SELECT * FROM attendance_records WHERE id = ?').get(id);
}

function listByUserAndRange(userId, fromDate, toDate) {
  const db = getDb();
  return db
    .prepare(
      `SELECT * FROM attendance_records
       WHERE user_id = ? AND record_date BETWEEN ? AND ?
       ORDER BY record_date DESC`
    )
    .all(userId, fromDate, toDate);
}

// ثبت ورود: در صورت نبود رکورد امروز برای این کاربر، یکی می‌سازد.
// توجه: IP و timestamp همیشه در همین لایه (سمت سرور) تولید می‌شوند.
// device (اختیاری، S2-3): { deviceId, userAgent } که قبلاً با utils/deviceInfo اعتبارسنجی شده؛
// فقط ذخیره می‌شود و روی منطق ثبت اثری ندارد. بات و فراخوانی بدون device ⇒ NULL.
function recordCheckIn(userId, ip, device = {}, { viaPendingMission = false } = {}) {
  const db = getDb();
  const recordDate = currentRecordDate(userId);
  const existing = db
    .prepare('SELECT * FROM attendance_records WHERE user_id = ? AND record_date = ?')
    .get(userId, recordDate);
  if (existing) return existing; // منطق «فقط یک بار در روز» در فاز API/بات نهایی می‌شود

  const result = db
    .prepare(
      `INSERT INTO attendance_records (user_id, record_date, check_in_time, check_in_ip, check_in_device, check_in_ua, status, via_pending_mission)
       VALUES (?, ?, ?, ?, ?, ?, 'normal', ?)`
    )
    .run(userId, recordDate, nowIso(), ip, device?.deviceId ?? null, device?.userAgent ?? null, viaPendingMission ? 1 : 0);
  return findById(result.lastInsertRowid);
}

// تایم پرت هنگام خروج: به مقدار قبلی روز اضافه می‌شود (خروج‌های چندباره)؛ ۰ یا نامعتبر ⇒ بدون تغییر
function addIdleMinutes(attendanceRecordId, minutes) {
  const n = Math.round(Number(minutes));
  if (!Number.isFinite(n) || n <= 0) return;
  getDb().prepare('UPDATE attendance_records SET idle_minutes = idle_minutes + ? WHERE id = ?').run(n, attendanceRecordId);
}

function recordCheckOut(attendanceRecordId, ip, device = {}, { viaPendingMission = false } = {}) {
  const db = getDb();
  db.prepare(
    `UPDATE attendance_records
     SET via_pending_mission = CASE WHEN ? = 1 THEN 1 ELSE via_pending_mission END, check_out_time = ?, check_out_ip = ?, check_out_device = ?, check_out_ua = ?, updated_at = datetime('now')
     WHERE id = ?`
  ).run(viaPendingMission ? 1 : 0, nowIso(), ip, device?.deviceId ?? null, device?.userAgent ?? null, attendanceRecordId);
  return findById(attendanceRecordId);
}

// فاز ۱۸: نوبت دوم روی همان رکورد روزانه نگه‌داری می‌شود تا قرارداد مصرف‌کننده‌های قدیمی نشکند.
function listSegments(attendanceRecordId) {
  const record = findById(attendanceRecordId);
  if (!record || !record.check_in_time) return [];
  const rows = getDb().prepare('SELECT * FROM attendance_segments WHERE attendance_record_id = ? ORDER BY seq').all(attendanceRecordId);
  return rows.length ? rows : [{ seq: 1, check_in_time: record.check_in_time, check_in_ip: record.check_in_ip, check_out_time: record.check_out_time, check_out_ip: record.check_out_ip }];
}

// نوبت‌های ثبت‌شده‌ی چند رکورد با یک کوئری (گروه‌های ۵۰۰تایی): Map(recordId ⇒ ردیف‌های نوبت به ترتیب seq).
// رکوردِ بدون ردیف نوبت (مدل قدیمی/تک‌نوبت) در Map نمی‌آید؛ مصرف‌کننده (computeDay) خودش از خود رکورد یک نوبت می‌سازد.
function listSegmentsByRecordIds(recordIds) {
  const out = new Map();
  const ids = [...new Set((recordIds || []).filter((x) => Number.isInteger(x)))];
  const db = getDb();
  for (let i = 0; i < ids.length; i += 500) {
    const chunk = ids.slice(i, i + 500);
    const rows = db.prepare(`SELECT * FROM attendance_segments WHERE attendance_record_id IN (${chunk.map(() => '?').join(',')}) ORDER BY attendance_record_id, seq`).all(...chunk);
    for (const row of rows) {
      if (!out.has(row.attendance_record_id)) out.set(row.attendance_record_id, []);
      out.get(row.attendance_record_id).push(row);
    }
  }
  return out;
}

function startReEntry(attendanceRecordId, ip, maxReEntries = null) {
  const db = getDb(); const record = findById(attendanceRecordId);
  if (!record || !record.check_out_time) return null;
  const tx = db.transaction(() => {
    const state = db.prepare('SELECT COUNT(*) AS count, COALESCE(MAX(seq), 0) AS seq FROM attendance_segments WHERE attendance_record_id = ?').get(attendanceRecordId);
    const used = state.count ? state.count - 1 : 0;
    if (maxReEntries !== null && used >= maxReEntries) return false;
    if (!state.count) {
      db.prepare(`INSERT INTO attendance_segments
        (attendance_record_id, seq, check_in_time, check_in_ip, check_out_time, check_out_ip)
        VALUES (?, 1, ?, ?, ?, ?)`).run(attendanceRecordId, record.check_in_time, record.check_in_ip, record.check_out_time, record.check_out_ip);
    }
    const seq = state.count ? state.seq + 1 : 2;
    db.prepare('INSERT INTO attendance_segments (attendance_record_id, seq, check_in_time, check_in_ip) VALUES (?, ?, ?, ?)').run(attendanceRecordId, seq, nowIso(), ip);
    db.prepare('UPDATE attendance_records SET check_out_time = NULL, check_out_ip = NULL, check_out_device = NULL, check_out_ua = NULL, temp_exit = 0, status = CASE WHEN status = \'incomplete\' THEN \'normal\' ELSE status END, updated_at = datetime(\'now\') WHERE id = ?').run(attendanceRecordId); // برگشتن کارمند ⇒ علامت «ناقص» (از Job پایان روز) برداشته می‌شود
    return true;
  });
  return tx() ? findById(attendanceRecordId) : null;
}

// temp=true ⇒ «خروج موقت» (temp_exit=1: خروج اصلی هنوز ثبت نشده)؛ در غیر این صورت «خروج اصلی» و temp_exit=0.
function closeLastSegment(attendanceRecordId, ip, device = {}, { viaPendingMission = false, temp = false } = {}) {
  const db = getDb();
  const flag = () => db.prepare('UPDATE attendance_records SET temp_exit = ? WHERE id = ?').run(temp ? 1 : 0, attendanceRecordId);
  const row = db.prepare('SELECT * FROM attendance_segments WHERE attendance_record_id = ? AND check_out_time IS NULL ORDER BY seq DESC LIMIT 1').get(attendanceRecordId);
  if (!row) { const rec = recordCheckOut(attendanceRecordId, ip, device, { viaPendingMission }); flag(); if (!temp) db.prepare("UPDATE attendance_records SET status = 'normal' WHERE id = ? AND status = 'incomplete'").run(attendanceRecordId); return findById(attendanceRecordId) || rec; }
  db.prepare('UPDATE attendance_segments SET check_out_time = ?, check_out_ip = ? WHERE id = ?').run(nowIso(), ip, row.id);
  const updated = db.prepare('SELECT check_out_time, check_out_ip FROM attendance_segments WHERE id = ?').get(row.id);
  db.prepare(`UPDATE attendance_records SET via_pending_mission = CASE WHEN ? = 1 THEN 1 ELSE via_pending_mission END,
    check_out_time = ?, check_out_ip = ?, check_out_device = ?, check_out_ua = ?, updated_at = datetime('now') WHERE id = ?`)
    .run(viaPendingMission ? 1 : 0, updated.check_out_time, updated.check_out_ip, device?.deviceId ?? null, device?.userAgent ?? null, attendanceRecordId);
  flag();
  if (!temp) db.prepare("UPDATE attendance_records SET status = 'normal' WHERE id = ? AND status = 'incomplete'").run(attendanceRecordId); // خروج اصلیِ واقعی ⇒ دیگر «بدون خروج» نیست
  return findById(attendanceRecordId);
}

function removeReEntrySegment(attendanceRecordId, seq) {
  const db = getDb();
  const tx = db.transaction(() => {
    const rows = db.prepare('SELECT * FROM attendance_segments WHERE attendance_record_id = ? ORDER BY seq').all(attendanceRecordId);
    const target = rows.find((row) => row.seq === seq);
    if (!target || seq <= 1) return null;
    db.prepare('DELETE FROM attendance_segments WHERE id = ?').run(target.id);
    const left = rows.filter((row) => row.id !== target.id);
    if (left.length === 1) {
      db.prepare('DELETE FROM attendance_segments WHERE attendance_record_id = ?').run(attendanceRecordId);
      db.prepare(`UPDATE attendance_records SET check_out_time = ?, check_out_ip = ?, updated_at = datetime('now') WHERE id = ?`)
        .run(left[0].check_out_time, left[0].check_out_ip, attendanceRecordId);
    } else {
      left.forEach((row, index) => db.prepare('UPDATE attendance_segments SET seq = ? WHERE id = ?').run(1000 + index, row.id));
      left.forEach((row, index) => db.prepare('UPDATE attendance_segments SET seq = ? WHERE id = ?').run(index + 1, row.id));
      const last = left[left.length - 1];
      db.prepare(`UPDATE attendance_records SET check_out_time = ?, check_out_ip = ?, updated_at = datetime('now') WHERE id = ?`)
        .run(last.check_out_time, last.check_out_ip, attendanceRecordId);
    }
    db.prepare('UPDATE attendance_records SET temp_exit = 0 WHERE id = ?').run(attendanceRecordId);
    return target;
  });
  return tx();
}

// اصلاح دستی توسط ادمین: افزودن «نوبت بعدی» (مثلاً نوبت دوم) به رکوردی که قبلاً خروج خورده است.
// برخلاف startReEntry (ورود زنده‌ی کارمند) زمان‌ها از ادمین می‌آیند و سقف maxReEntriesPerDay اعمال نمی‌شود.
// خروجی: { segment } یا { error: CODE, message }
function addManualSegment(attendanceRecordId, { checkInTime, checkOutTime = null } = {}) {
  const db = getDb();
  const tx = db.transaction(() => {
    const record = findById(attendanceRecordId);
    if (!record || !record.check_in_time) return { error: 'NO_CHECKIN', message: 'این رکورد ورود ندارد؛ ابتدا ساعت ورود را ثبت کنید.' };
    const segs = listSegments(attendanceRecordId);
    const last = segs[segs.length - 1];
    if (!last.check_out_time) return { error: 'OPEN_SEGMENT', message: 'نوبت قبلی هنوز خروج ندارد؛ ابتدا خروج آن را ثبت کنید.' };
    const inMs = new Date(checkInTime).getTime();
    const outMs = checkOutTime ? new Date(checkOutTime).getTime() : null;
    if (inMs < new Date(last.check_out_time).getTime()) return { error: 'OVERLAP', message: 'ورود نوبت جدید نمی‌تواند قبل از خروج نوبت قبلی باشد.' };
    if (outMs !== null && outMs < inMs) return { error: 'ORDER', message: 'ساعت خروج نمی‌تواند قبل از ورود باشد.' };
    const count = db.prepare('SELECT COUNT(*) AS n FROM attendance_segments WHERE attendance_record_id = ?').get(attendanceRecordId).n;
    if (!count) {
      db.prepare(`INSERT INTO attendance_segments (attendance_record_id, seq, check_in_time, check_in_ip, check_out_time, check_out_ip)
        VALUES (?, 1, ?, ?, ?, ?)`).run(attendanceRecordId, record.check_in_time, record.check_in_ip, record.check_out_time, record.check_out_ip);
    }
    const seq = segs.length + 1;
    const info = db.prepare('INSERT INTO attendance_segments (attendance_record_id, seq, check_in_time, check_out_time) VALUES (?, ?, ?, ?)')
      .run(attendanceRecordId, seq, checkInTime, checkOutTime || null);
    db.prepare(`UPDATE attendance_records SET check_out_time = ?, check_out_ip = NULL, check_out_device = NULL, check_out_ua = NULL, updated_at = datetime('now') WHERE id = ?`)
      .run(checkOutTime || null, attendanceRecordId);
    db.prepare('UPDATE attendance_records SET temp_exit = 0 WHERE id = ?').run(attendanceRecordId); // دخالت ادمین ⇒ دیگر «خروج موقتِ باز» نیست
    return { segment: db.prepare('SELECT * FROM attendance_segments WHERE id = ?').get(info.lastInsertRowid) };
  });
  return tx();
}

// اصلاح دستی ساعت‌های یک نوبت (seq=1 هم مجاز است). فیلد undefined ⇒ بدون تغییر؛ خروجِ null فقط برای آخرین نوبت (باز کردن مجدد).
// نوبت‌ها نباید با هم هم‌پوشانی داشته باشند. رکورد والد (check_in/check_out) با نوبت اول/آخر همگام می‌ماند.
function updateSegmentManual(attendanceRecordId, seq, { checkInTime, checkOutTime } = {}) {
  const db = getDb();
  const tx = db.transaction(() => {
    const record = findById(attendanceRecordId);
    if (!record || !record.check_in_time) return { error: 'NOT_FOUND', message: 'نوبت یافت نشد.' };
    let segs = listSegments(attendanceRecordId);
    const target = segs.find((s) => s.seq === seq);
    if (!target) return { error: 'NOT_FOUND', message: 'نوبت یافت نشد.' };
    const isLast = target.seq === segs[segs.length - 1].seq;
    const newIn = checkInTime !== undefined ? checkInTime : target.check_in_time;
    const newOut = checkOutTime !== undefined ? checkOutTime : target.check_out_time;
    if (!newIn) return { error: 'ORDER', message: 'ساعت ورود نوبت الزامی است.' };
    if (!newOut && !isLast) return { error: 'OPEN_SEGMENT', message: 'فقط آخرین نوبت می‌تواند بدون خروج (باز) باشد.' };
    const inMs = new Date(newIn).getTime();
    const outMs = newOut ? new Date(newOut).getTime() : null;
    if (outMs !== null && outMs < inMs) return { error: 'ORDER', message: 'ساعت خروج نمی‌تواند قبل از ورود باشد.' };
    const prev = segs.find((s) => s.seq === seq - 1);
    const next = segs.find((s) => s.seq === seq + 1);
    if (prev && prev.check_out_time && inMs < new Date(prev.check_out_time).getTime()) return { error: 'OVERLAP', message: 'ورود این نوبت با خروج نوبت قبلی هم‌پوشانی دارد.' };
    if (next && outMs !== null && outMs > new Date(next.check_in_time).getTime()) return { error: 'OVERLAP', message: 'خروج این نوبت با ورود نوبت بعدی هم‌پوشانی دارد.' };

    const count = db.prepare('SELECT COUNT(*) AS n FROM attendance_segments WHERE attendance_record_id = ?').get(attendanceRecordId).n;
    if (!count) {
      // مدل قدیمی (بدون ردیف نوبت): فقط خودِ رکورد
      db.prepare(`UPDATE attendance_records SET check_in_time = ?, check_out_time = ?, updated_at = datetime('now') WHERE id = ?`)
        .run(newIn, newOut || null, attendanceRecordId);
    } else {
      db.prepare('UPDATE attendance_segments SET check_in_time = ?, check_out_time = ? WHERE attendance_record_id = ? AND seq = ?')
        .run(newIn, newOut || null, attendanceRecordId, seq);
      segs = db.prepare('SELECT * FROM attendance_segments WHERE attendance_record_id = ? ORDER BY seq').all(attendanceRecordId);
      const first = segs[0]; const last = segs[segs.length - 1];
      db.prepare(`UPDATE attendance_records SET check_in_time = ?, check_out_time = ?, check_out_ip = ?, updated_at = datetime('now') WHERE id = ?`)
        .run(first.check_in_time, last.check_out_time || null, last.check_out_time ? last.check_out_ip : null, attendanceRecordId);
    }
    db.prepare('UPDATE attendance_records SET temp_exit = 0 WHERE id = ?').run(attendanceRecordId);
    return { segment: listSegments(attendanceRecordId).find((s) => s.seq === seq) };
  });
  return tx();
}

function updateStatus(attendanceRecordId, status) {
  const db = getDb();
  db.prepare(
    `UPDATE attendance_records SET status = ?, updated_at = datetime('now') WHERE id = ?`
  ).run(status, attendanceRecordId);
  return findById(attendanceRecordId);
}

// اصلاح دستی یک رکورد توسط ادمین (فاز ۳: دستور /fix_record ، فاز ۸: پنل وب).
// فقط لایه بالاتر (هندلر بات) مسئول محدود کردن این عملیات به نقش ادمین
// و ثبت اجباری «چه‌کسی/چه‌زمانی/چرا» در audit_log است؛ این تابع فقط خود آپدیت را انجام می‌دهد.
function manualUpdate(attendanceRecordId, fields) {
  const db = getDb();
  const allowed = ['check_in_time', 'check_out_time', 'status', 'idle_minutes', 'manual_effective_minutes'];
  const keys = Object.keys(fields).filter((k) => allowed.includes(k) && fields[k] !== undefined);
  if (keys.length === 0) return findById(attendanceRecordId);

  const setClause = keys.map((k) => `${k} = ?`).join(', ');
  const values = keys.map((k) => fields[k]);
  const tx = db.transaction(() => {
    db.prepare(
      `UPDATE attendance_records SET ${setClause}, updated_at = datetime('now') WHERE id = ?`
    ).run(...values, attendanceRecordId);
    const segmentCount = db.prepare('SELECT COUNT(*) AS count FROM attendance_segments WHERE attendance_record_id = ?').get(attendanceRecordId).count;
    if (segmentCount && fields.check_in_time !== undefined) {
      db.prepare('UPDATE attendance_segments SET check_in_time = ? WHERE attendance_record_id = ? AND seq = 1').run(fields.check_in_time, attendanceRecordId);
    }
    if (fields.check_out_time !== undefined) db.prepare('UPDATE attendance_records SET temp_exit = 0 WHERE id = ?').run(attendanceRecordId);
    if (segmentCount && fields.check_out_time !== undefined) {
      db.prepare(`UPDATE attendance_segments SET check_out_time = ?
        WHERE attendance_record_id = ? AND seq = (SELECT MAX(seq) FROM attendance_segments WHERE attendance_record_id = ?)`)
        .run(fields.check_out_time, attendanceRecordId, attendanceRecordId);
    }
  });
  tx();
  return findById(attendanceRecordId);
}

// برای روزهای غیرکاری (تعطیل رسمی/مرخصی تأییدشده): اگر کارمند هنوز هیچ رکوردی برای این تاریخ
// ندارد، یک رکورد placeholder با status مناسب می‌سازد (بدون check_in_time) تا در گزارش‌ها به‌جای
// «غایب» به‌درستی نمایش داده شود. اگر رکوردی از قبل هست (مثلاً با وجود تعطیلی/مرخصی سر کار آمده و
// ورود ثبت کرده)، به لطف UNIQUE(user_id, record_date) دست‌نخورده باقی می‌ماند.
function ensureNonWorkingDayRecord(userId, dateStr, status) {
  const db = getDb();
  const result = db
    .prepare(
      `INSERT OR IGNORE INTO attendance_records (user_id, record_date, status) VALUES (?, ?, ?)`
    )
    .run(userId, dateStr, status);
  return result.changes > 0;
}

// owner کارمند شرکت نیست: رکوردهای تستیِ ورود/خروج او در آمار، فهرست حضور و تشخیص موارد مشکوک نمی‌آید.
const NOT_OWNER_SQL = "user_id NOT IN (SELECT id FROM users WHERE role IN ('owner','demo'))";

// همه رکوردهای امروز (برای گزارش پایان روز و بررسی «ورود دیرهنگام»/«ناقص»)
function listAllToday() {
  const db = getDb();
  return db.prepare(`SELECT * FROM attendance_records WHERE record_date = ? AND ${NOT_OWNER_SQL}`).all(todayDateString());
}

// رکوردهای «ناقص» تاریخ مشخص که خروج ثبت نشده (برای Job بستن خودکار پایان روز)
function listOpenRecordsByDate(dateStr) {
  const db = getDb();
  return db
    .prepare(
      `SELECT * FROM attendance_records WHERE record_date = ? AND check_in_time IS NOT NULL AND (check_out_time IS NULL OR temp_exit = 1)`
    )
    .all(dateStr);
}

// ردیف‌های لازم برای قاعده‌های تشخیص مورد مشکوک (S2-4e): فقط ستون‌های زمان/IP/device، بازه‌ی بسته‌ی تاریخ.
// فقط خواندنی است؛ هیچ اثری روی ثبت تردد ندارد.
function listForFraud(fromDate, toDate) {
  return getDb()
    .prepare(
      `SELECT id, user_id, record_date,
              check_in_time, check_in_ip, check_in_device,
              check_out_time, check_out_ip, check_out_device
       FROM attendance_records
       WHERE record_date BETWEEN ? AND ? AND ${NOT_OWNER_SQL}
       ORDER BY record_date, id`
    )
    .all(fromDate, toDate);
}

// ساخت دستی رکورد توسط ادمین (پنل وب) - زمان‌ها از ادمین می‌آیند، نه ساعت سرور.
// لایه route مسئول الزام دلیل و ثبت در audit_log است.
function createManual({ userId, recordDate, checkInTime, checkOutTime, status, effectiveMinutes = null, idleMinutes = 0 }) {
  const db = getDb();
  const result = db
    .prepare(
      `INSERT INTO attendance_records (user_id, record_date, check_in_time, check_out_time, status, manual_effective_minutes, idle_minutes)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(userId, recordDate, checkInTime || null, checkOutTime || null, status || 'normal', effectiveMinutes, idleMinutes);
  return findById(result.lastInsertRowid);
}

// حذف کامل یک رکورد و استراحت‌های وابسته‌اش (فقط ادمین کل، با دلیل و audit)
function removeWithBreaks(id) {
  const db = getDb();
  const tx = db.transaction((recordId) => {
    db.prepare('DELETE FROM break_records WHERE attendance_record_id = ?').run(recordId);
    db.prepare('DELETE FROM record_disputes WHERE attendance_record_id = ?').run(recordId);
    db.prepare('DELETE FROM attendance_segments WHERE attendance_record_id = ?').run(recordId);
    db.prepare('DELETE FROM attendance_records WHERE id = ?').run(recordId);
  });
  tx(id);
}

// جستجوی رکوردها با فیلتر (پنل وب). userIds=null یعنی بدون محدودیت کاربر.
function search({ from, to, userIds = null, status = null, limit = 500 }) {
  const db = getDb();
  const where = ['r.record_date BETWEEN ? AND ?'];
  const params = [from, to];
  if (userIds === null) where.push("r.user_id NOT IN (SELECT id FROM users WHERE role IN ('owner','demo'))");
  if (userIds !== null) {
    if (!userIds.length) return [];
    where.push(`r.user_id IN (${userIds.map(() => '?').join(',')})`);
    params.push(...userIds);
  }
  if (status) {
    where.push('r.status = ?');
    params.push(status);
  }
  return db
    .prepare(
      `SELECT r.* FROM attendance_records r
       WHERE ${where.join(' AND ')}
       ORDER BY r.record_date DESC, r.id DESC LIMIT ?`
    )
    .all(...params, limit);
}

// S4-14a: رکوردهای چند کاربر در یک بازه (تقویم تیم) — یک کوئری با IN روی ایندکس idx_attendance_user_date، بدون N+1.
function listByUserIdsAndRange(userIds, fromDate, toDate) {
  if (!Array.isArray(userIds) || !userIds.length) return [];
  const db = getDb();
  const placeholders = userIds.map(() => '?').join(',');
  return db
    .prepare(
      `SELECT * FROM attendance_records
       WHERE user_id IN (${placeholders}) AND record_date BETWEEN ? AND ?
       ORDER BY user_id, record_date`
    )
    .all(...userIds, fromDate, toDate);
}

module.exports = {
  addIdleMinutes,
  currentRecordDate,
  listForFraud,
  createManual,
  removeWithBreaks,
  search,
  findTodayRecord,
  findById,
  listByUserAndRange,
  listByUserIdsAndRange,
  recordCheckIn,
  recordCheckOut,
  listSegments,
  listSegmentsByRecordIds,
  startReEntry,
  closeLastSegment,
  removeReEntrySegment,
  addManualSegment,
  updateSegmentManual,
  updateStatus,
  manualUpdate,
  listAllToday,
  listOpenRecordsByDate,
  ensureNonWorkingDayRecord,
};
