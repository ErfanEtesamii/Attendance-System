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

// تغییر/ثبت «وضعیت» تسکِ یک روز (مثلاً روزِ گذشته‌ای که مهلت پاسخ دیرهنگامش تمام شده) — فقط admin/owner (tasks.edit_report)
//   PUT /admin/users/:id/tasks/:taskId/status  { date, status: done|partial|not_done, reasonCode?, reasonText?, reason? } ⇒ { ok, changed, taskId, date, status, statusLabel, reasonCode, reasonText }
//   partial/not_done علت لازم دارند؛ ماهِ بسته/روز آینده/تسک سیستمی رد می‌شود؛ پاسخ answered_late=1 و در audit (task_status_set_by_admin) ثبت می‌شود.
router.put('/admin/users/:id/tasks/:taskId/status', requirePermission('tasks.edit_report'), (req, res) => {
  const b = req.body && typeof req.body === 'object' ? req.body : {};
  const r = service.setTaskStatus(req.adminUser, req.params.id, req.params.taskId, { date: b.date, status: b.status, reasonCode: b.reasonCode, reasonText: b.reasonText, reason: b.reason, ip: req.ip });
  if (!r.ok) return res.status(r.status || 400).json({ error: r.error, code: r.code });
  return res.json(r);
});

module.exports = router;
