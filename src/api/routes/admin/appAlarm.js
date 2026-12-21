// مدیریت اپ آلارم اندروید از پنل (فقط ادمین/مالک): دستگاه‌های وصل‌شده + آلارم یک‌باره برای حاضرها.
const express = require('express');
const router = express.Router();
const { requirePermission } = require('../../../middleware/permissions');
const service = require('../../../services/appAlarmService');

const send = (res, r, okStatus = 200) => (r.ok ? res.status(okStatus).json(r) : res.status(r.status || 400).json({ error: r.error, code: r.code }));

router.get('/admin/app-alarm', requirePermission('system.manage'), (req, res) => {
  const devices = service.listDevices();
  res.json({ devices, broadcasts: service.listBroadcasts() });
});
router.post('/admin/app-alarm/broadcasts', requirePermission('system.manage'), (req, res) =>
  send(res, service.createBroadcast(req.adminUser, req.body || {}, { ip: req.ip }), 201));
router.delete('/admin/app-alarm/broadcasts/:id', requirePermission('system.manage'), (req, res) =>
  send(res, service.cancelBroadcast(req.adminUser, req.params.id, { ip: req.ip })));
router.delete('/admin/app-alarm/devices/:id', requirePermission('system.manage'), (req, res) =>
  send(res, service.revokeDevice(req.adminUser, req.params.id, { ip: req.ip })));

module.exports = router;
