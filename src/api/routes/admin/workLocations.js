// محدوده‌های مجاز لوکیشن (صفحه‌ی تنظیمات، بخش «ثبت تردد با لوکیشن»). فقط admin/owner (settings.edit).
const express = require('express');
const router = express.Router();

const { requirePermission } = require('../../../middleware/permissions');
const workLocationsRepository = require('../../../repositories/workLocationsRepository');
const { auditChange } = require('./common');

const MAX_LOCATIONS = 50;
const view = (l) => ({ id: l.id, name: l.name, latitude: l.latitude, longitude: l.longitude, radiusM: l.radius_m, isActive: l.is_active === 1 });

function parseBody(body) {
  const b = body || {};
  const name = String(b.name || '').trim();
  if (!name || name.length > 80) return { error: 'نام محل لازم است (حداکثر ۸۰ نویسه).' };
  const latitude = Number(b.latitude);
  const longitude = Number(b.longitude);
  if (b.latitude === '' || b.latitude == null || !Number.isFinite(latitude) || Math.abs(latitude) > 90) return { error: 'عرض جغرافیایی باید عددی بین ‎-90 و 90 باشد.' };
  if (b.longitude === '' || b.longitude == null || !Number.isFinite(longitude) || Math.abs(longitude) > 180) return { error: 'طول جغرافیایی باید عددی بین ‎-180 و 180 باشد.' };
  const radiusM = Number(b.radiusM);
  if (!Number.isInteger(radiusM) || radiusM < 20 || radiusM > 50000) return { error: 'شعاع باید عدد صحیح بین ۲۰ تا ۵۰۰۰۰ متر باشد.' };
  return { value: { name, latitude, longitude, radiusM, isActive: b.isActive !== false } };
}

function findOr404(req, res) {
  const id = Number(req.params.id);
  const found = Number.isInteger(id) ? workLocationsRepository.findById(id) : null;
  if (!found) res.status(404).json({ error: 'محدوده‌ی موردنظر پیدا نشد.' });
  return found;
}

router.get('/admin/work-locations', requirePermission('settings.read'), (req, res) => {
  res.json(workLocationsRepository.list().map(view));
});

router.post('/admin/work-locations', requirePermission('settings.edit'), (req, res) => {
  const parsed = parseBody(req.body);
  if (parsed.error) return res.status(400).json({ error: parsed.error });
  if (workLocationsRepository.list().length >= MAX_LOCATIONS) return res.status(409).json({ error: `حداکثر ${MAX_LOCATIONS} محدوده قابل ثبت است.` });
  const created = view(workLocationsRepository.create(parsed.value));
  auditChange(req, { action: 'work_location_added', entityType: 'settings', entityId: created.id, before: null, after: created });
  return res.status(201).json(created);
});

router.put('/admin/work-locations/:id', requirePermission('settings.edit'), (req, res) => {
  const found = findOr404(req, res);
  if (!found) return undefined;
  const parsed = parseBody(req.body);
  if (parsed.error) return res.status(400).json({ error: parsed.error });
  const after = view(workLocationsRepository.update(found.id, parsed.value));
  auditChange(req, { action: 'work_location_updated', entityType: 'settings', entityId: found.id, before: view(found), after });
  return res.json(after);
});

router.delete('/admin/work-locations/:id', requirePermission('settings.edit'), (req, res) => {
  const found = findOr404(req, res);
  if (!found) return undefined;
  workLocationsRepository.remove(found.id);
  auditChange(req, { action: 'work_location_removed', entityType: 'settings', entityId: found.id, before: view(found), after: null });
  return res.json({ ok: true });
});

module.exports = router;
