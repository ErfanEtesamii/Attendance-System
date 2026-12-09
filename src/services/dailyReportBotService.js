// بات جداگانه‌ی «گزارش روزانه»: با هر ورود یک پیام قالب‌بندی‌شده برای مالک و ادمین‌ها می‌فرستد و بعد از خروج
// همان پیام را ویرایش می‌کند (ساعت خروج + «مفید»). توکن جدا: REPORT_BOT_TOKEN (از BotFather). بدون توکن غیرفعال است.
// گیرنده: فقط مالک/ادمینِ فعالی که یک‌بار بات گزارش را /start کرده (تلگرام اجازه‌ی پیام‌دادن اول به کاربر را نمی‌دهد).
'use strict';
const config = require('../config');
// سقف انتظار هر درخواست تلگرام: روی شبکه‌ی «سیاه‌چاله» (قطعی DNS/فیلتر) درخواست تا timeout سیستم‌عامل معلق نمی‌ماند و job ها نمی‌ایستند.
const TELEGRAM_REQUEST_TIMEOUT_MS = 30000;
const { getDb } = require('../db/connection');
const usersRepository = require('../repositories/usersRepository');
const attendanceRepository = require('../repositories/attendanceRepository');
const settingsRepository = require('../repositories/settingsRepository');
const { isoDateToJalaliString } = require('../utils/jalali');
const timeUtil = require('../utils/time');

const WEEKDAYS = ['یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه', 'شنبه']; // ۰ = یکشنبه
const VIEWER_ROLES = ['owner', 'admin'];
const ACTIONS = new Set(['check_in', 're_check_in', 'temp_check_out', 'check_out']);

let bot = null;
const chains = new Map(); // record_id ⇒ آخرین کار (ارسال/ویرایش‌ها پشت‌سرهم اجرا شوند)

const enabled = () => !!config.reportBotToken;

/** 'HH:MM' ⇒ 'H:MM' (مثل نمونه: 8:30) */
const clock = (iso, tz) => { const t = timeUtil.formatTime(iso, tz); return `${Number(t.slice(0, 2))}${t.slice(2)}`; };
const minutesText = (m) => `${Math.floor(m / 60)}:${String(Math.round(m % 60)).padStart(2, '0')}`;
/** آخرین کلمه‌ی نام ⇒ هشتگ فامیلی (فاصله ⇒ _) */
const hashtag = (fullName) => { const w = String(fullName || '').trim().split(/\s+/).pop() || ''; return w ? `#${w.replace(/[^\p{L}\p{N}_]/gu, '')}` : ''; };

/** متن پیام (تابع خالص). segments: [{from:'8:30', to:'12:00'|''}] ؛ useful: '7:15'|''. */
function buildText({ header, city, recordDate, fullName, segments, useful }) {
  const wd = WEEKDAYS[new Date(`${recordDate}T00:00:00Z`).getUTCDay()];
  const pairs = [];
  const n = Math.max(2, segments.length);
  for (let i = 0; i < n; i += 1) {
    const s = segments[i] || { from: '', to: '' };
    pairs.push(`از ساعت:${s.from}\nتا ساعت:${s.to}`);
  }
  return [
    header, '#گزارش_روزانه',
    `تاریخ:${isoDateToJalaliString(recordDate)}`,
    `روز:${wd}`,
    `مکان: ${city}`,
    pairs.join('\n\n') + `\nمفید:${useful || ''}`,
    '',
    hashtag(fullName),
  ].join('\n');
}

function textFor(user, record) {
  const settings = settingsRepository.getAll();
  const tz = settings.timezone;
  const segs = attendanceRepository.listSegments(record.id);
  const segments = segs.map((s) => ({ from: clock(s.check_in_time, tz), to: s.check_out_time ? clock(s.check_out_time, tz) : '' }));
  // «مفید» فقط بعد از خروج اصلی (نه خروج موقت) نوشته می‌شود
  let useful = '';
  if (record.check_out_time && !record.temp_exit) {
    try { useful = minutesText(Math.max(0, require('../engine/dayService').summarizeRecord(record).effectiveMinutes || 0)); } catch (_) { useful = ''; }
  }
  return buildText({ header: config.reportBotHeader, city: config.reportBotCity, recordDate: record.record_date, fullName: user.full_name, segments, useful });
}

function recipients() {
  return getDb().prepare('SELECT telegram_id, user_id FROM report_bot_chats').all()
    .filter((c) => { const u = usersRepository.findByTelegramId(String(c.telegram_id)); return u && u.is_active && VIEWER_ROLES.includes(u.role); });
}

async function deliver(chatId, recordId, text) {
  const db = getDb();
  const row = db.prepare('SELECT message_id, last_text FROM report_bot_messages WHERE record_id = ? AND chat_id = ?').get(recordId, String(chatId));
  try {
    if (row) {
      if (row.last_text === text) return;
      try {
        await bot.editMessageText(text, { chat_id: chatId, message_id: row.message_id });
      } catch (err) {
        const m = String(err && (err.message || err.description) || '');
        if (/not modified/i.test(m)) { /* بدون تغییر */ } else if (/not found|can't be edited|MESSAGE_ID_INVALID/i.test(m)) { db.prepare('DELETE FROM report_bot_messages WHERE record_id = ? AND chat_id = ?').run(recordId, String(chatId)); return deliver(chatId, recordId, text); } else throw err;
      }
      db.prepare("UPDATE report_bot_messages SET last_text = ?, updated_at = datetime('now') WHERE record_id = ? AND chat_id = ?").run(text, recordId, String(chatId));
      return;
    }
    const sent = await bot.sendMessage(chatId, text);
    db.prepare('INSERT OR REPLACE INTO report_bot_messages (record_id, chat_id, message_id, last_text) VALUES (?, ?, ?, ?)').run(recordId, String(chatId), sent.message_id, text);
  } catch (err) {
    const m = String(err && (err.message || err.description) || '');
    if (/403|blocked|deactivated|chat not found/i.test(m)) db.prepare('DELETE FROM report_bot_chats WHERE telegram_id = ?').run(String(chatId)); // گیرنده بات را بسته
    else console.error('[reportBot] ارسال/ویرایش ناموفق:', m);
  }
}

/** پس از هر رویداد ورود/خروج کاربر: پیام را بساز یا ویرایش کن (برای همه‌ی گیرنده‌ها). */
function sync(userId) {
  if (!enabled() || !bot) return Promise.resolve();
  const user = usersRepository.findById(userId);
  const record = user ? attendanceRepository.findTodayRecord(userId) : null;
  if (!user || !record || !record.check_in_time) return Promise.resolve();
  const text = textFor(user, record);
  const prev = chains.get(record.id) || Promise.resolve();
  const next = prev.then(async () => { for (const c of recipients()) await deliver(c.telegram_id, record.id, text); }).catch(() => {});
  chains.set(record.id, next);
  next.then(() => { if (chains.get(record.id) === next) chains.delete(record.id); });
  return next;
}

/** هوک ثبت رویداد audit (ورود/ورود مجدد/خروج موقت/خروج). هرگز خطا نمی‌دهد و ثبت تردد را کند نمی‌کند. */
function onAudit(userId, action) {
  if (!enabled() || !userId || !ACTIONS.has(action)) return;
  setImmediate(() => { try { sync(userId); } catch (_) { /* اختیاری */ } });
}

const esc = (t) => String(t).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const KEYBOARD = { reply_markup: { keyboard: [[{ text: '📋 گزارش امروز' }]], resize_keyboard: true, is_persistent: true } };

async function viewer(msg) {
  const user = usersRepository.findByTelegramId(String(msg.from.id));
  if (!user || !user.is_active || !VIEWER_ROLES.includes(user.role)) {
    await bot.sendMessage(msg.chat.id, '🔒 این بات فقط برای مالک و ادمین‌های سیستم حضور و غیاب است.');
    return null;
  }
  return user;
}

async function handleStart(msg) {
  const user = await viewer(msg); if (!user) return null;
  getDb().prepare('INSERT OR REPLACE INTO report_bot_chats (telegram_id, user_id) VALUES (?, ?)').run(String(msg.from.id), user.id);
  try { await bot.sendPhoto(msg.chat.id, require('path').join(__dirname, '../assets/report-bot-logo.png')); } catch (_) { /* لوگو اختیاری */ }
  return bot.sendMessage(msg.chat.id,
    `🌿 <b>سلام ${esc(user.full_name)}، خوش آمدید</b>\n\n✅ از همین حالا گزارش روزانه‌ی همکاران اینجا می‌رسد:\n• 🟢 با هر ورود، یک گزارش تازه\n• ✏️ بعد از خروج، همان پیام با ساعت خروج و «مفید» کامل می‌شود\n\nبرای دیدن وضعیت امروز دکمه‌ی «📋 گزارش امروز» را بزنید.`,
    { parse_mode: 'HTML', ...KEYBOARD });
}

async function handleHelp(msg) {
  if (!(await viewer(msg))) return null;
  return bot.sendMessage(msg.chat.id, '<b>📖 راهنما</b>\n\n• 📋 گزارش امروز (/today) — وضعیت امروز همکاران\n• 🔔 فعال‌سازی گزارش‌ها (/start) — دریافت گزارش‌ها\n• ❓ راهنما (/help)\n\nپیام‌های گزارش خودکار ارسال و ویرایش می‌شوند؛ کاری لازم نیست.', { parse_mode: 'HTML', ...KEYBOARD });
}

async function handleToday(msg) {
  if (!(await viewer(msg))) return null;
  const tz = settingsRepository.getAll().timezone;
  const rows = attendanceRepository.listAllToday().filter((r) => r.check_in_time);
  if (!rows.length) return bot.sendMessage(msg.chat.id, '📭 امروز هنوز ورودی ثبت نشده است.', KEYBOARD);
  const lines = rows.map((r) => {
    const u = usersRepository.findById(r.user_id);
    const out = r.check_out_time ? (r.temp_exit ? '🟡 خروج موقت' : `🔴 خروج ${clock(r.check_out_time, tz)}`) : '🟢 حاضر';
    return `• ${esc(u ? u.full_name : '—')} — ورود ${clock(r.check_in_time, tz)} — ${out}`;
  });
  return bot.sendMessage(msg.chat.id, `<b>📋 وضعیت امروز</b> (${rows.length} نفر)\n\n${lines.join('\n')}`, { parse_mode: 'HTML', ...KEYBOARD });
}

async function decorate() {
  try {
    await bot.setMyCommands([{ command: 'start', description: 'فعال‌سازی گزارش‌ها' }, { command: 'today', description: 'وضعیت امروز همکاران' }, { command: 'help', description: 'راهنما' }]);
    await bot.setMyShortDescription({ short_description: 'گزارش روزانه‌ی ورود و خروج همکاران فرازهنر' });
    await bot.setMyDescription({ description: '📋 گزارش روزانه‌ی ورود و خروج همکاران\n\nبا هر ورود یک گزارش می‌رسد و بعد از خروج خودکار کامل می‌شود.\nویژه‌ی مالک و ادمین‌ها — برای شروع Start را بزنید.' });
  } catch (e) { console.error('[reportBot] تنظیم ظاهر بات:', e.message); }
}

function start() {
  if (!enabled()) return null;
  const TelegramBot = require('node-telegram-bot-api');
  bot = new TelegramBot(config.reportBotToken, { polling: true, request: { timeout: TELEGRAM_REQUEST_TIMEOUT_MS } });
  const safe = (fn) => (msg) => { fn(msg).catch((e) => console.error('[reportBot]', e.message)); };
  bot.onText(/^\/start/, safe(handleStart));
  bot.onText(/^(\/today|📋 گزارش امروز)/, safe(handleToday));
  bot.onText(/^\/help/, safe(handleHelp));
  decorate();
  bot.on('polling_error', (e) => console.error('[reportBot] polling_error:', e && e.message));
  console.log('[reportBot] بات گزارش روزانه راه‌اندازی شد.');
  return bot;
}

async function stop() { if (bot && typeof bot.stopPolling === 'function') await bot.stopPolling(); }

module.exports = { enabled, start, stop, sync, onAudit, buildText, textFor, handleStart, _setBot: (b) => { bot = b; } };
