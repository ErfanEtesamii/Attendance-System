// اپ آلارم اندروید: ورود با کد بات، برنامه‌ی آلارم‌های امروز و چند روز بعد، و بررسی «حاضر در شرکت» لحظه‌ی آلارم.
// داده‌ی هر کاربر فقط برای خودش است؛ هیچ دیتای دیگران یا مبلغی از این مسیرها برنمی‌گردد.
'use strict';
const crypto = require('crypto');
const { getDb } = require('../db/connection');
const settingsRepository = require('../repositories/settingsRepository');
const usersRepository = require('../repositories/usersRepository');
const attendanceRepository = require('../repositories/attendanceRepository');
const leaveRepository = require('../repositories/leaveRepository');
const calendarService = require('../engine/calendarService');
const { eventsFrom } = require('../bot/scheduler/scheduledBreakNotice');
const { consumeCode } = require('../utils/panelLoginCodes');
const { formatDate } = require('../utils/time');
const { addDays } = require('../utils/shiftDay');
const avatarService = require('./avatarService');
const { ROLES } = require('../middleware/permissions');

const sha = (v) => crypto.createHash('sha256').update(String(v)).digest('hex');
const hhmm = (m) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const usable = (u) => !!u && !!u.is_active && ROLES.includes(u.role);

const TEXT = {
  break_start: (e) => ({ title: 'وقت استراحت', body: `${e.minutes} دقیقه استراحت کنید؛ تا ${e.endHHMM}` }),
  break_end: () => ({ title: 'استراحت تمام شد', body: 'بریم سراغ ادامه‌ی کار' }),
  lunch_start: (e) => ({ title: 'وقت ناهار', body: `نوش جان! ${e.minutes} دقیقه وقت دارید؛ تا ${e.endHHMM}` }),
  lunch_end: () => ({ title: 'ناهار تمام شد', body: 'بریم سراغ ادامه‌ی کار' }),
  work_end: () => ({ title: 'پایان کار', body: 'خسته نباشید! یادتان نرود خروج را ثبت کنید' }),
};

function issueToken(user, deviceName) {
  const token = crypto.randomBytes(32).toString('base64url');
  getDb().prepare('INSERT INTO app_devices (user_id, token_hash, device_name, last_seen_at) VALUES (?, ?, ?, datetime(\'now\'))')
    .run(user.id, sha(token), String(deviceName || '').slice(0, 60) || null);
  return token;
}

/** ورود با کد ۸ رقمی بات ⇒ توکن دستگاه؛ نامعتبر ⇒ null. */
function login(code, deviceName) {
  const userId = consumeCode(code);
  const user = userId ? usersRepository.findById(userId) : null;
  if (!usable(user)) return null;
  return { token: issueToken(user, deviceName), user: { id: user.id, name: user.full_name } };
}

// ورود بدون کد: اپ یک «درخواست جفت‌سازی» می‌سازد، لینک ble.ir را باز می‌کند، بات با /start app_<id> تأیید می‌کند و اپ نتیجه را می‌گیرد.
// فقط در حافظه (۵ دقیقه)؛ با ری‌استارت سرور پاک می‌شود و کاربر دوباره تلاش می‌کند.
const PAIR_TTL_MS = 5 * 60 * 1000;
const PAIR_MAX = 500;
const pairs = new Map();
const prunePairs = (now) => { for (const [k, p] of pairs) if (now - p.at > PAIR_TTL_MS) pairs.delete(k); };

function startPair(deviceName, { now = Date.now() } = {}) {
  prunePairs(now);
  if (pairs.size >= PAIR_MAX) return null;
  const id = crypto.randomBytes(18).toString('base64url');
  pairs.set(id, { at: now, deviceName: String(deviceName || '').slice(0, 60) });
  return { pairId: id, expiresIn: PAIR_TTL_MS / 1000 };
}

/** تأیید از سمت بات؛ true وقتی درخواست معتبر بود. */
function approvePair(id, telegramUserId, { now = Date.now() } = {}) {
  prunePairs(now);
  const p = pairs.get(String(id));
  if (!p || p.token) return false;
  const user = usersRepository.findByTelegramId(String(telegramUserId));
  if (!usable(user)) return false;
  p.token = issueToken(user, p.deviceName);
  p.user = { id: user.id, name: user.full_name };
  return true;
}

/** وضعیت برای اپ: pending | approved (یک‌بار مصرف) | expired. */
function pairStatus(id, { now = Date.now() } = {}) {
  prunePairs(now);
  const p = pairs.get(String(id));
  if (!p) return { status: 'expired' };
  if (!p.token) return { status: 'pending' };
  pairs.delete(String(id));
  return { status: 'approved', token: p.token, user: p.user };
}

/** توکن Bearer ⇒ کاربر فعال یا null (last_seen به‌روز می‌شود). */
function authenticate(token) {
  if (!token || typeof token !== 'string' || token.length > 100) return null;
  const row = getDb().prepare('SELECT id, user_id FROM app_devices WHERE token_hash = ? AND revoked_at IS NULL').get(sha(token));
  if (!row) return null;
  const user = usersRepository.findById(row.user_id);
  if (!usable(user)) return null;
  getDb().prepare("UPDATE app_devices SET last_seen_at = datetime('now') WHERE id = ?").run(row.id);
  return { user, deviceId: row.id };
}

function logout(deviceId) {
  getDb().prepare("UPDATE app_devices SET revoked_at = datetime('now') WHERE id = ?").run(deviceId);
}

function eventsOfDay(user, date, settings) {
  const cal = calendarService.getCalendarDay(user, date);
  if (!cal || !cal.isWorkingDay) return [];
  const out = eventsFrom(settings).filter((e) => TEXT[e.kind]).map((e) => ({ kind: e.kind, time: hhmm(e.at), ...TEXT[e.kind](e) }));
  if (cal.expectedEnd && /^\d{2}:\d{2}$/.test(cal.expectedEnd)) out.push({ kind: 'work_end', time: cal.expectedEnd, ...TEXT.work_end() });
  return out.sort((a, b) => a.time.localeCompare(b.time));
}

// ---------- آلارم یک‌باره‌ی مدیر ----------
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const bad = (code, error) => ({ ok: false, status: 400, code, error });

function createBroadcast(actor, { title, body, date, time, dayOffset } = {}, { now = new Date(), ip = null } = {}) {
  const settings = settingsRepository.getAll();
  const today = formatDate(now, settings.timezone);
  const t = String(title || '').trim().replace(/\s+/g, ' ');
  if (!t || t.length > 60) return bad('INVALID_TITLE', 'عنوان آلارم الزامی است (حداکثر ۶۰ نویسه).');
  const b = String(body || '').trim().slice(0, 120);
  if (!HHMM.test(String(time || ''))) return bad('INVALID_TIME', 'ساعت را به شکل ۱۱:۳۰ وارد کنید.');
  const off = Number(dayOffset);
  const d = Number.isInteger(off) && off >= 0 && off <= 2 ? addDays(today, off) : (date ? String(date) : today);
  if (!DATE.test(d) || d < today || d > addDays(today, 2)) return bad('INVALID_DATE', 'تاریخ باید امروز یا دو روز آینده باشد.');
  const info = getDb().prepare('INSERT INTO app_broadcasts (title, body, fire_date, fire_time, created_by) VALUES (?, ?, ?, ?, ?)').run(t, b, d, time, actor.id);
  require('../repositories/auditRepository').logChange({ actor, action: 'app_broadcast_created', entityType: 'app_broadcast', entityId: info.lastInsertRowid, after: { title: t, date: d, time }, ip });
  return { ok: true, id: Number(info.lastInsertRowid), title: t, body: b, date: d, time };
}

function listBroadcasts({ now = new Date() } = {}) {
  const today = formatDate(now, settingsRepository.getAll().timezone);
  return getDb().prepare('SELECT id, title, body, fire_date AS date, fire_time AS time, created_at AS createdAt FROM app_broadcasts WHERE cancelled_at IS NULL AND fire_date >= ? ORDER BY fire_date, fire_time').all(today);
}

function cancelBroadcast(actor, id, { ip = null } = {}) {
  const row = getDb().prepare('SELECT id, title FROM app_broadcasts WHERE id = ? AND cancelled_at IS NULL').get(Number(id));
  if (!row) return { ok: false, status: 404, code: 'NOT_FOUND', error: 'آلارم پیدا نشد.' };
  getDb().prepare("UPDATE app_broadcasts SET cancelled_at = datetime('now') WHERE id = ?").run(row.id);
  require('../repositories/auditRepository').logChange({ actor, action: 'app_broadcast_cancelled', entityType: 'app_broadcast', entityId: row.id, before: { title: row.title }, ip });
  return { ok: true };
}

// ---------- مدیریت دستگاه‌ها ----------
function listDevices() {
  return getDb().prepare(`SELECT d.id, d.device_name AS deviceName, d.created_at AS createdAt, d.last_seen_at AS lastSeenAt, u.id AS userId, u.full_name AS userName
    FROM app_devices d JOIN users u ON u.id = d.user_id WHERE d.revoked_at IS NULL ORDER BY d.last_seen_at DESC, d.id DESC`).all();
}
function revokeDevice(actor, id, { ip = null } = {}) {
  const row = getDb().prepare('SELECT d.id, u.full_name AS userName FROM app_devices d JOIN users u ON u.id = d.user_id WHERE d.id = ? AND d.revoked_at IS NULL').get(Number(id));
  if (!row) return { ok: false, status: 404, code: 'NOT_FOUND', error: 'دستگاه پیدا نشد.' };
  logout(row.id);
  require('../repositories/auditRepository').logChange({ actor, action: 'app_device_revoked', entityType: 'app_device', entityId: row.id, before: { user: row.userName }, ip });
  return { ok: true };
}

/** { serverTime, timezone, days:[{date, events:[{kind,time,title,body,id?}]}] } برای امروز و ۲ روز بعد. */
function schedule(user, { now = new Date() } = {}) {
  const settings = settingsRepository.getAll();
  const today = formatDate(now, settings.timezone);
  const custom = getDb().prepare('SELECT id, title, body, fire_date, fire_time FROM app_broadcasts WHERE cancelled_at IS NULL AND fire_date >= ? AND fire_date <= ?').all(today, addDays(today, 2));
  const days = [0, 1, 2].map((i) => {
    const date = addDays(today, i);
    const extra = custom.filter((c) => c.fire_date === date).map((c) => ({ kind: 'custom', id: `b${c.id}`, time: c.fire_time, title: c.title, body: c.body }));
    return { date, events: [...eventsOfDay(user, date, settings), ...extra].sort((a, b) => a.time.localeCompare(b.time)) };
  });
  return { serverTime: now.toISOString(), timezone: settings.timezone, days };
}

/** آیا کاربر همین لحظه «در شرکت» است؟ (ورود امروز ثبت، خروج نزده، و در ماموریت تأییدشده نیست) */
function presence(user, { now = new Date() } = {}) {
  const settings = settingsRepository.getAll();
  const date = formatDate(now, settings.timezone);
  const rec = attendanceRepository.listByUserAndRange(user.id, date, date)[0];
  const present = !!rec && !!rec.check_in_time && !rec.check_out_time && !leaveRepository.hasApprovedMissionOnDate(user.id, date);
  return { present, checkInAt: rec && rec.check_in_time ? rec.check_in_time : null, serverTime: now.toISOString() };
}


// ---------- زنگ فوری ----------
const canRing = (user) => !!user && (user.role === 'owner' || user.role === 'admin');
const RING_TTL = "-3 minutes";

function presentRecipients(exceptUserId) {
  const ids = getDb().prepare('SELECT DISTINCT user_id FROM app_devices WHERE revoked_at IS NULL').all().map((r) => r.user_id);
  let n = 0;
  for (const id of ids) {
    if (id === exceptUserId) continue;
    const u = usersRepository.findById(id);
    if (usable(u) && presence(u).present) n += 1;
  }
  return n;
}

function ring(actor, { title, body } = {}, { ip = null } = {}) {
  if (!canRing(actor)) return { ok: false, status: 403, code: 'FORBIDDEN', error: 'فقط مالک و ادمین می‌توانند زنگ فوری بزنند.' };
  const t = String(title || '').trim().replace(/\s+/g, ' ') || 'زنگ فوری';
  if (t.length > 60) return bad('INVALID_TITLE', 'عنوان حداکثر ۶۰ نویسه باشد.');
  const b = String(body || '').trim().slice(0, 120);
  const last = getDb().prepare("SELECT created_at >= datetime('now','-10 seconds') AS recent FROM app_rings WHERE created_by = ? ORDER BY id DESC LIMIT 1").get(actor.id);
  if (last && last.recent) return { ok: false, status: 429, code: 'TOO_SOON', error: 'چند ثانیه صبر کنید و دوباره بزنید.' };
  const info = getDb().prepare('INSERT INTO app_rings (title, body, created_by) VALUES (?, ?, ?)').run(t, b, actor.id);
  require('../repositories/auditRepository').logChange({ actor, action: 'app_ring_sent', entityType: 'app_ring', entityId: info.lastInsertRowid, after: { title: t }, ip });
  return { ok: true, id: Number(info.lastInsertRowid), recipients: presentRecipients(actor.id) };
}

/** since نامعتبر ⇒ فقط آخرین شناسه (زنگ‌های قدیمی پخش نمی‌شوند). زنگ فقط برای «حاضر در شرکت» و حداکثر ۳ دقیقه‌ی اخیر. */
function pollRings(user, since) {
  const db = getDb();
  const last = db.prepare('SELECT COALESCE(MAX(id), 0) AS m FROM app_rings').get().m;
  if (!Number.isInteger(since) || since < 0) return { rings: [], last };
  if (last <= since) return { rings: [], last };
  const rows = db.prepare(`SELECT r.id, r.title, r.body, COALESCE(u.full_name, '') AS fromName FROM app_rings r LEFT JOIN users u ON u.id = r.created_by
    WHERE r.id > ? AND r.created_at >= datetime('now', ?) AND COALESCE(r.created_by, 0) != ? ORDER BY r.id`).all(since, RING_TTL, user.id);
  if (!rows.length || !presence(user).present) return { rings: [], last };
  return { rings: rows, last };
}

function avatarOf(user) { return !!avatarService.get(user.id); }

module.exports = { canRing, ring, pollRings, avatarOf, login, startPair, approvePair, pairStatus, authenticate, logout, schedule, presence, eventsOfDay, createBroadcast, listBroadcasts, cancelBroadcast, listDevices, revokeDevice };
