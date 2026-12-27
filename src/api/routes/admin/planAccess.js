// بستن/باز کردن دسترسی ثبت برنامه‌ی هفتگی. فقط ادمین و مالک (plans.access).
const express = require('express');
const router = express.Router();

const { requirePermission } = require('../../../middleware/permissions');
const usersRepository = require('../../../repositories/usersRepository');
const planAccess = require('../../../services/planAccessService');
const weeklyPlanService = require('../../../services/weeklyPlanService');
const { addDays, dayNumber } = require('../../../utils/shiftDay');
const { auditChange } = require('./common');

const MAX_OPEN_DAYS = 14;

function options() {
  const users = usersRepository.listUsers({ onlyActive: true });
  const managerIds = new Set(users.map((u) => u.manager_id).filter(Boolean));
  return {
    user: users.map((u) => ({ value: String(u.id), label: u.full_name })),
    department: [...new Set(users.map((u) => (u.department || '').trim()).filter(Boolean))].sort().map((d) => ({ value: d, label: d })),
    team: users.filter((u) => managerIds.has(u.id)).map((u) => ({ value: String(u.id), label: `تیم ${u.full_name}` })),
  };
}

router.get('/admin/plan-access', requirePermission('plans.access'), (req, res) => {
  const opts = options();
  const label = (r) => {
    if (r.scope === 'department') return `دپارتمان ${r.target}`;
    const u = usersRepository.findById(Number(r.target));
    const name = u ? u.full_name : `#${r.target}`;
    return r.scope === 'team' ? `تیم ${name}` : name;
  };
  res.json({
    today: planAccess.today(),
    options: opts,
    rules: planAccess.listActive().map((r) => ({ id: r.id, kind: r.kind, scope: r.scope, targetLabel: label(r), weekStart: r.week_start_date, untilDate: r.until_date, createdDate: r.created_date })),
  });
});

router.post('/admin/plan-access', requirePermission('plans.access'), (req, res) => {
  const b = req.body || {};
  const kind = String(b.kind || '');
  const scope = String(b.scope || '');
  const target = String(b.target || '').trim();
  if (!['closed', 'open'].includes(kind)) return res.status(400).json({ error: 'نوع نامعتبر است.' });
  const opts = options();
  if (!Object.prototype.hasOwnProperty.call(opts, scope) || !opts[scope].some((o) => o.value === target)) {
    return res.status(400).json({ error: 'شخص، دپارتمان یا تیم را انتخاب کنید.' });
  }
  let weekStart = null;
  let untilDate = null;
  if (kind === 'open') {
    const ctx = weeklyPlanService.context();
    if (!['current', 'next'].includes(b.week)) return res.status(400).json({ error: 'هفته نامعتبر است.' });
    weekStart = b.week === 'current' ? ctx.thisWeek : addDays(ctx.thisWeek, 7);
    untilDate = String(b.untilDate || ctx.today);
    if (dayNumber(untilDate) === null || untilDate < ctx.today || untilDate > addDays(ctx.today, MAX_OPEN_DAYS)) {
      return res.status(400).json({ error: `تاریخ پایان باید از امروز تا ${MAX_OPEN_DAYS} روز بعد باشد.` });
    }
  }
  const id = Number(planAccess.create({ kind, scope, target, weekStart, untilDate, createdBy: req.adminUser.id }));
  auditChange(req, { action: kind === 'closed' ? 'plan_access_closed' : 'plan_access_opened', entityType: 'plan_access', entityId: id, before: null, after: null, meta: { scope, target, weekStart, untilDate } });
  res.status(201).json({ id });
});

router.delete('/admin/plan-access/:id', requirePermission('plans.access'), (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || !planAccess.revoke(id)) return res.status(404).json({ error: 'مورد یافت نشد.' });
  auditChange(req, { action: 'plan_access_removed', entityType: 'plan_access', entityId: id, before: null, after: null, meta: {} });
  res.json({ ok: true });
});

module.exports = router;
