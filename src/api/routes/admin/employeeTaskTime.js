// ویرایش ساعت/توضیحِ انجامِ تسکِ انجام‌شده‌ی یک کارمند — فقط admin/owner (tasks.edit_report)
//   PATCH /admin/users/:id/tasks/:taskId/report  { date, startTime?, endTime?, note?, reason? } ⇒ { ok, changed, taskId, date, startTime, endTime, note }
//   startTime/endTime هر دو خالی ⇒ ساعت پاک می‌شود؛ هر دو باید HH:MM باشند و پایان بعد از شروع. همه‌ی تغییرها در audit (before/after) ثبت می‌شوند.
const express = require('express');
const { requirePermission } = require('../../../middleware/permissions');
const service = require('../../../services/adminTaskReportService');

const router = express.Router();

router.patch('/admin/users/:id/tasks/:taskId/report', requirePermission('tasks.edit_report'), (req, res) => {
  const b = req.body && typeof req.body === 'object' ? req.body : {};
  const r = service.editDoneReport(req.adminUser, req.params.id, req.params.taskId, { date: b.date, startTime: b.startTime, endTime: b.endTime, note: b.note, reason: b.reason, ip: req.ip });
  if (!r.ok) return res.status(r.status || 400).json({ error: r.error, code: r.code });
  return res.json(r);
});

module.exports = router;
