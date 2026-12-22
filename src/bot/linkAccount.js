// اتصال حساب بله به کاربر موجود در دیتابیسِ مشترک با تلگرام (SHARE_DB_WITH_TELEGRAM=true).
// کارمند ناشناس در چت خصوصی کد پرسنلی خود را می‌فرستد؛ اگر کاربر فعال با همان کد پیدا شود و هنوز آیدی بله نداشته باشد،
// آیدی بله‌اش در ستون bale_user_id همان ردیف ثبت می‌شود (دیتای حضور و غیاب همان می‌ماند و فقط یک کاربر داریم).
const config = require('../config');
const usersRepository = require('../repositories/usersRepository');
const logger = require('../utils/logger');

const MAX_FAILS = 5;
const WINDOW_MS = 60 * 60 * 1000;
const fails = new Map(); // chatId -> { count, since }

const normalizeDigits = (s) => String(s)
  .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
  .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));

function blocked(chatId, now) {
  const f = fails.get(chatId);
  if (!f) return false;
  if (now - f.since > WINDOW_MS) { fails.delete(chatId); return false; }
  return f.count >= MAX_FAILS;
}
function addFail(chatId, now) {
  const f = fails.get(chatId);
  if (!f || now - f.since > WINDOW_MS) fails.set(chatId, { count: 1, since: now });
  else f.count += 1;
  if (fails.size > 500) fails.clear();
}

// true = پیام مصرف شد (پاسخ داده شده)؛ false = ربطی به اتصال حساب ندارد
async function handleLinkAttempt(bot, msg, { now = Date.now() } = {}) {
  if (!config.shareDbWithTelegram) return false;
  if (!msg || !msg.text || !msg.from || !msg.chat || msg.chat.type !== 'private') return false;
  const baleId = String(msg.from.id);
  if (usersRepository.findByTelegramId(baleId)) return false; // قبلاً وصل شده
  const code = normalizeDigits(msg.text).trim();
  if (!/^[A-Za-z0-9_-]{1,30}$/.test(code)) return false;

  const chatId = msg.chat.id;
  if (blocked(chatId, now)) {
    await bot.sendMessage(chatId, '⛔️ تعداد تلاش‌های ناموفق زیاد بوده است. یک ساعت بعد دوباره امتحان کنید یا به مدیر اطلاع دهید.');
    return true;
  }
  const user = usersRepository.findByPersonnelCode(code);
  if (!user || !user.is_active) {
    addFail(chatId, now);
    await bot.sendMessage(chatId, '❌ کد پرسنلی پیدا نشد. کد را دقیق و بدون فاصله بفرستید، یا از مدیر بپرسید.');
    return true;
  }
  if (user.telegram_user_id) { // در این حالت telegram_user_id یعنی آیدی بله
    addFail(chatId, now);
    await bot.sendMessage(chatId, '⚠️ این کد پرسنلی قبلاً به یک حساب بله وصل شده است. اگر حساب شما نیست، به مدیر اطلاع دهید.');
    return true;
  }
  usersRepository.updateUser(user.id, { telegram_user_id: baleId });
  fails.delete(chatId);
  logger.info('bale_account_linked', { userId: user.id, baleId });
  await bot.sendMessage(chatId, `✅ حساب بله شما به سیستم وصل شد، ${user.full_name}.\nبرای شروع، دکمه‌ی «شروع» (Start) را بزنید.`);
  try {
    const admins = usersRepository.listUsers({ onlyActive: true, includeOwner: true }).filter((u) => (u.role === 'admin' || u.role === 'owner') && u.telegram_user_id);
    for (const a of admins) await bot.sendMessage(a.telegram_user_id, `🔗 ${user.full_name} حساب بله خود را با کد پرسنلی به سیستم وصل کرد.`);
  } catch (_) { /* اطلاع به مدیر اختیاری است */ }
  return true;
}

module.exports = { handleLinkAttempt };
