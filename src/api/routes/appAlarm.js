// مسیرهای اپ آلارم اندروید (/api/app/*): احراز هویت Bearer (نه کوکی)؛ بنابراین مشمول CSRF پنل نیست.
const express = require('express');
const service = require('../../services/appAlarmService');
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

function requireDevice(req, res, next) {
  const m = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization || '');
  const auth = m ? service.authenticate(m[1]) : null;
  if (!auth) return res.status(401).json({ error: 'نشست اپ معتبر نیست؛ دوباره وارد شوید.', code: 'UNAUTHORIZED' });
  req.appUser = auth.user; req.appDeviceId = auth.deviceId;
  return next();
}

router.get('/app/schedule', requireDevice, (req, res) => res.json({ user: { name: req.appUser.full_name }, ...service.schedule(req.appUser) }));
router.get('/app/presence', requireDevice, (req, res) => res.json(service.presence(req.appUser)));
router.post('/app/logout', requireDevice, (req, res) => { service.logout(req.appDeviceId); res.json({ ok: true }); });

module.exports = router;
