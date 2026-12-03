// مسیرهای اپ آلارم اندروید (/api/app/*): احراز هویت Bearer (نه کوکی)؛ بنابراین مشمول CSRF پنل نیست.
const express = require('express');
const service = require('../../services/appAlarmService');
const config = require('../../config');
const tasks = require('../../services/appTasksService');
const { statusOfReportError } = require('../../utils/reportErrors');
const avatarService = require('../../services/avatarService');
const { failedLoginLimiter } = require('../../middleware/rateLimiter');

const router = express.Router();
router.use('/app', (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

router.post('/app/login', (req, res) => {
  const b = req.body && typeof req.body === 'object' ? req.body : {};
  const r = service.login(b.code, b.deviceName);
  if (!r) {
    if (failedLoginLimiter(req, res, b.code)) return;
    return res.status(401).json({ error: 'کد نامعتبر یا منقضی شده است. در بات «🖥 پنل» را بزنید و کد تازه بگیرید.', code: 'INVALID_CODE' });
  }
  return res.json(r);
});

// ورود بدون کد: شروع جفت‌سازی ⇒ لینک بات؛ سپس اپ وضعیت را poll می‌کند.
router.post('/app/pair/start', (req, res) => {
  const bot = String(config.telegramBotUsername || '').replace(/^@/, '');
  if (!bot) return res.status(503).json({ error: 'یوزرنیم بات روی سرور تنظیم نشده است؛ با کد ورود کنید.', code: 'NO_BOT' });
  const b = req.body && typeof req.body === 'object' ? req.body : {};
  const r = service.startPair(b.deviceName);
  if (!r) return res.status(429).json({ error: 'درخواست‌ها زیاد است؛ کمی بعد دوباره تلاش کنید.', code: 'BUSY' });
  return res.json({ ...r, link: `https://t.me/${bot}?start=app_${r.pairId}`, bot });
});

router.get('/app/pair/status', (req, res) => {
  const id = String(req.query.id || '');
  if (!/^[A-Za-z0-9_-]{10,64}$/.test(id)) return res.status(400).json({ status: 'expired' });
  return res.json(service.pairStatus(id));
});

function requireDevice(req, res, next) {
  const m = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization || '');
  const auth = m ? service.authenticate(m[1]) : null;
  if (!auth) return res.status(401).json({ error: 'نشست اپ معتبر نیست؛ دوباره وارد شوید.', code: 'UNAUTHORIZED' });
  req.appUser = auth.user; req.appDeviceId = auth.deviceId;
  return next();
}

router.get('/app/schedule', requireDevice, (req, res) => res.json({
  user: { name: req.appUser.full_name, canRing: service.canRing(req.appUser), hasAvatar: service.avatarOf(req.appUser), isOwner: req.appUser.role === 'owner' },
  ...service.schedule(req.appUser),
}));
router.get('/app/tasks', requireDevice, (req, res) => res.json(tasks.today(req.appUser)));
const taskReply = (res, r) => (r.ok ? res.json({ ok: true }) : res.status(statusOfReportError(r.code)).json({ error: r.error, code: r.code }));
router.post('/app/tasks/done', requireDevice, (req, res) => taskReply(res, tasks.answerDone(req.appUser, Number(req.body && req.body.taskId))));
router.post('/app/tasks/undo', requireDevice, (req, res) => taskReply(res, tasks.undo(req.appUser, Number(req.body && req.body.taskId))));
router.get('/app/avatar', requireDevice, (req, res) => avatarService.send(res, req.appUser.id));

// زنگ فوری (فقط مالک/ادمین) و دریافت آن (long-poll؛ حداکثر ۲۵ ثانیه نگه می‌دارد)
router.post('/app/ring', requireDevice, (req, res) => {
  const b = req.body && typeof req.body === 'object' ? req.body : {};
  const r = service.ring(req.appUser, { title: b.title, body: b.body }, { ip: req.ip });
  return r.ok ? res.json(r) : res.status(r.status).json({ error: r.error, code: r.code });
});
router.get('/app/rings', requireDevice, (req, res) => {
  const since = parseInt(req.query.since, 10);
  const wait = Math.min(Math.max(parseInt(req.query.wait, 10) || 0, 0), 25);
  const started = Date.now();
  let gone = false;
  res.on('close', () => { gone = true; });
  const tick = () => {
    if (gone) return;
    const r = service.pollRings(req.appUser, since);
    if (r.rings.length || Date.now() - started >= wait * 1000) return res.json(r);
    return setTimeout(tick, 1000);
  };
  tick();
});
router.get('/app/presence', requireDevice, (req, res) => res.json(service.presence(req.appUser)));
router.post('/app/logout', requireDevice, (req, res) => { service.logout(req.appDeviceId); res.json({ ok: true }); });

module.exports = router;
