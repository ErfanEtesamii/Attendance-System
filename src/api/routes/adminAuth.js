// مسیرهای ورود/خروج پنل وب. چهار راه ورود، همه برای هر سه نقش (ادمین/سرپرست/کارمند):
//   1) webapp  — دکمه‌ی «پنل» داخل بات (Telegram Web App؛ امضای initData تأیید می‌شود)
//   2) token   — لینک یک‌بارمصرف «باز کردن در مرورگر» از بات
//   3) code    — کد ۸ رقمی یک‌بارمصرف از بات (منو ← «🖥 پنل»؛ دستور /panel هنوز کار می‌کند)
//   4) telegram — Telegram Login Widget (روی شبکه‌های فیلتر ممکن است لود نشود)
// در نسخه‌ی بله (BALE_BOT_TOKEN ست و TELEGRAM_BOT_TOKEN خالی) راه‌های ۱ و ۴ غیرفعال‌اند (۴۰۴)؛ ورود با token/code انجام می‌شود.

const express = require('express');
const router = express.Router();

const config = require('../../config');
const usersRepository = require('../../repositories/usersRepository');
const auditRepository = require('../../repositories/auditRepository');
const { verifyLoginWidgetData } = require('../../utils/telegramLoginAuth');
const { verifyInitData } = require('../../utils/telegramInitData');
const { createSessionToken } = require('../../utils/session');
const { consumeCode, consumeLinkToken } = require('../../utils/panelLoginCodes');
const { requireAdminAuth } = require('../../middleware/adminAuth');
const { ROLES } = require('../../middleware/permissions');
const settingsRepository = require('../../repositories/settingsRepository');
const { DEMO_ROLE, hashCode, looksLikeDemoCode } = require('../../utils/demoAccess');
const { buildSessionCookie, buildClearCookie } = require('../../utils/sessionCookie');
const { panelAutoLoginLimiter, failedLoginLimiter } = require('../../middleware/rateLimiter');

// sv = نسخه‌ی نشست کاربر، ge = epoch سراسری (بخش ۲-الف: امکان باطل‌کردن نشست‌ها)
function startSession(req, res, user) {
  const maxAgeSeconds = config.adminSessionMaxAgeDays * 24 * 60 * 60;
  const token = createSessionToken(
    { userId: user.id, sv: user.session_version || 0, ge: settingsRepository.getGlobalSessionEpoch() },
    config.adminSessionSecret,
    maxAgeSeconds
  );
  res.setHeader('Set-Cookie', buildSessionCookie(token, maxAgeSeconds, req));
}

function finishLogin(req, res, user, source) {
  startSession(req, res, user);
  auditRepository.logEvent({
    userId: user.id,
    action: 'admin_panel_login',
    ipAddress: req.ip,
    details: { source, role: user.role },
  });
  res.json({
    ok: true,
    user: {
      id: user.id,
      fullName: user.full_name,
      role: user.role === DEMO_ROLE ? 'owner' : user.role,
      department: user.department,
      isDemo: user.role === DEMO_ROLE,
    },
  });
}

function usableUser(user) {
  return !!user && !!user.is_active && ROLES.includes(user.role);
}

// نسخه‌ی بله: بدون توکن تلگرام، ورودهای مخصوص تلگرام (Web App / Login Widget) در دسترس نیستند.
function isBalePlatform() {
  return !!config.baleBotToken;
}
function telegramLoginUnavailable(res) {
  return res.status(404).json({ error: 'این روش ورود در بله فعال نیست. از «لینک مرورگر» یا کد ورود بات استفاده کنید.' });
}

// ورود با دکمه‌ی «پنل» داخل بات (Web App)
router.post('/admin/auth/webapp', panelAutoLoginLimiter, (req, res) => {
  if (isBalePlatform() && !config.telegramBotToken) return telegramLoginUnavailable(res);
  if (!config.telegramBotToken) {
    return res.status(500).json({ error: 'TELEGRAM_BOT_TOKEN روی سرور تنظیم نشده است.' });
  }
  const verified = verifyInitData(req.get('X-Telegram-Init-Data'), config.telegramBotToken, config.initDataMaxAgeSeconds);
  if (!verified) {
    return res.status(401).json({ error: 'اطلاعات ورود تلگرام نامعتبر یا منقضی‌شده است. دکمه‌ی «پنل» را دوباره بزنید.' });
  }
  const telegramUserId = String(verified.telegramUser.id);
  const user = usersRepository.findByTelegramId(telegramUserId);
  if (!usableUser(user)) {
    return res.status(403).json({ error: 'این حساب تلگرام در سیستم ثبت نیست.', telegramUserId });
  }
  finishLogin(req, res, user, 'telegram_web_app');
});

// ورود با لینک یک‌بارمصرف بات (باز کردن در مرورگر)
router.post('/admin/auth/token', panelAutoLoginLimiter, (req, res) => {
  const userId = consumeLinkToken(req.body && req.body.token);
  const user = userId ? usersRepository.findById(userId) : null;
  if (!usableUser(user)) {
    return res.status(401).json({ error: 'لینک نامعتبر یا منقضی شده است. در بات از «📂 منو» پنل را دوباره باز کنید.' });
  }
  finishLogin(req, res, user, 'bot_one_time_link');
});

// ورود با کد ۸ رقمی (منوی بات ← «🖥 پنل»)
// کد ۱۶ نویسه‌ای «ادمین دمو» هم از همین مسیر می‌آید (چندبارمصرف تا وقتی حساب فعال است و کد تازه ساخته نشده).
router.post('/admin/auth/code', (req, res) => {
  const code = req.body && req.body.code;
  const userId = looksLikeDemoCode(code) ? usersRepository.findDemoIdByHash(hashCode(code)) : consumeCode(code);
  const user = userId ? usersRepository.findById(userId) : null;
  if (!usableUser(user)) {
    if (failedLoginLimiter(req, res, req.body && req.body.code)) return;
    return res.status(401).json({ error: 'کد نامعتبر یا منقضی شده است. در بات از «📂 منو» گزینه‌ی «🖥 پنل» را بزنید و کد تازه بگیرید.' });
  }
  finishLogin(req, res, user, user.role === DEMO_ROLE ? 'demo_code' : 'bot_one_time_code');
});

router.get('/admin/public-config', (req, res) => {
  const bale = isBalePlatform();
  res.json({ platform: bale ? 'bale' : 'telegram', botUsername: bale ? config.baleBotUsername : config.telegramBotUsername });
});

// فاز ۹: rate limiting روی لاگین (ضد brute-force)
router.post('/admin/auth/telegram', (req, res) => {
  if (isBalePlatform() && !config.telegramBotToken) return telegramLoginUnavailable(res);
  if (!config.telegramBotToken) {
    return res.status(500).json({ error: 'TELEGRAM_BOT_TOKEN روی سرور تنظیم نشده است.' });
  }
  const verified = verifyLoginWidgetData(req.body, config.telegramBotToken);
  if (!verified) {
    if (failedLoginLimiter(req, res, req.body && req.body.id)) return;
    return res.status(401).json({ error: 'اطلاعات ورود تلگرام نامعتبر یا منقضی‌شده است.' });
  }
  const telegramUserId = String(verified.id);
  const user = usersRepository.findByTelegramId(telegramUserId);
  if (!usableUser(user)) {
    if (failedLoginLimiter(req, res, verified.id)) return;
    return res.status(403).json({ error: 'این حساب تلگرام در سیستم ثبت نیست.', telegramUserId });
  }
  finishLogin(req, res, user, 'telegram_login_widget');
});

router.post('/admin/auth/logout', requireAdminAuth, (req, res) => {
  auditRepository.logEvent({ userId: req.adminUser.id, action: 'admin_panel_logout' });
  res.setHeader('Set-Cookie', buildClearCookie(req));
  res.json({ ok: true });
});

// استفاده‌ی مجدد در routeهای ابطال نشست (صدور کوکی تازه برای ادمینی که خودش نشست‌ها را باطل می‌کند)
router.startSession = startSession;

module.exports = router;
