// رزومه‌ی کارمند + آزمون MBTI.
//   GET  /admin/users/:id/resume     رزومه‌ی خودِ کاربر یا کاربری در اسکوپِ پرسنده (users.read / me.read برای خود)
//   PUT  /admin/me/resume            ذخیره‌ی رزومه‌ی خود
//   PUT  /admin/users/:id/resume     ذخیره‌ی رزومه‌ی کارمندِ دیگر (users.write در اسکوپ)
//   GET  /admin/mbti/questions       پرسش‌های آزمون
//   POST /admin/me/mbti              { answers: ['a'|'b' × ۲۸] } ⇒ نتیجه ذخیره می‌شود (سرور امتیاز را حساب می‌کند)
const express = require('express');
const { requirePermission, hasPermission } = require('../../../middleware/permissions');
const { canAccessUser } = require('./common');
const { getDb } = require('../../../db/connection');
const auditRepository = require('../../../repositories/auditRepository');
const mbti = require('../../../content/mbtiQuestions');

const router = express.Router();

const str = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, max) : '');
const list = (v, max, fn) => (Array.isArray(v) ? v.slice(0, max).map(fn).filter(Boolean) : []);

// فقط فیلدهای شناخته‌شده و با سقف طول ذخیره می‌شوند.
function sanitize(b) {
  const x = b && typeof b === 'object' ? b : {};
  const c = x.contact && typeof x.contact === 'object' ? x.contact : {};
  const e = x.emergency && typeof x.emergency === 'object' ? x.emergency : {};
  return {
    about: str(x.about, 900),
    birth: str(x.birth, 20),
    contact: { phone: str(c.phone, 24), email: str(c.email, 80), city: str(c.city, 80), address: str(c.address, 200), link: str(c.link, 120) },
    emergency: { name: str(e.name, 60), relation: str(e.relation, 30), phone: str(e.phone, 24) },
    education: list(x.education, 6, (r) => {
      if (!r || typeof r !== 'object') return null;
      const o = { degree: str(r.degree, 60), school: str(r.school, 80), from: str(r.from, 10), to: str(r.to, 10) };
      return o.degree || o.school ? o : null;
    }),
    jobs: list(x.jobs, 8, (r) => {
      if (!r || typeof r !== 'object') return null;
      const o = { title: str(r.title, 60), org: str(r.org, 80), desc: str(r.desc, 240), from: str(r.from, 10), to: str(r.to, 10) };
      return o.title || o.org ? o : null;
    }),
    softSkills: list(x.softSkills, 10, (s) => str(s, 30) || null),
    languages: list(x.languages, 6, (r) => {
      if (!r || typeof r !== 'object') return null;
      const o = { name: str(r.name, 30), level: str(r.level, 30) };
      return o.name ? o : null;
    }),
    techSkills: list(x.techSkills, 10, (r) => {
      if (!r || typeof r !== 'object') return null;
      const lv = Math.min(5, Math.max(1, parseInt(r.level, 10) || 3));
      const o = { name: str(r.name, 40), level: lv };
      return o.name ? o : null;
    }),
  };
}

function view(userId) {
  const row = getDb().prepare('SELECT * FROM employee_resume WHERE user_id = ?').get(userId);
  let data = {};
  let scores = null;
  try { data = row ? JSON.parse(row.data) : {}; } catch (_) { data = {}; }
  try { scores = row && row.mbti_scores ? JSON.parse(row.mbti_scores) : null; } catch (_) { scores = null; }
  return {
    data: sanitize(data),
    mbti: row && row.mbti_type ? { type: row.mbti_type, title: mbti.TYPE_TITLES[row.mbti_type] || '', scores, at: row.mbti_at } : null,
    updatedAt: row ? row.updated_at : null,
  };
}

function save(req, res, targetId) {
  const clean = sanitize(req.body);
  const db = getDb();
  db.prepare(`INSERT INTO employee_resume (user_id, data, updated_at, updated_by) VALUES (?, ?, datetime('now'), ?)
    ON CONFLICT(user_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at, updated_by = excluded.updated_by`)
    .run(targetId, JSON.stringify(clean), req.adminUser.id);
  auditRepository.logEvent({ userId: req.adminUser.id, action: 'employee_resume_saved', ipAddress: req.ip, details: { targetUserId: targetId } });
  res.json(view(targetId));
}

router.get('/admin/mbti/questions', requirePermission('me.read'), (req, res) => {
  res.json({ questions: mbti.QUESTIONS.map((q) => ({ a: q.a.t, b: q.b.t })) });
});

router.get('/admin/users/:id/resume', (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'شناسه نامعتبر است.' });
  const self = id === req.adminUser.id;
  if (!self && !(hasPermission(req.adminUser.role, 'users.read') && canAccessUser(req.adminUser, id))) return res.status(403).json({ error: 'دسترسی ندارید.' });
  res.json({ ...view(id), editable: self || (hasPermission(req.adminUser.role, 'users.write') && canAccessUser(req.adminUser, id)) });
});

router.put('/admin/me/resume', requirePermission('me.read'), (req, res) => save(req, res, req.adminUser.id));

router.put('/admin/users/:id/resume', requirePermission('users.write'), (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!Number.isInteger(id) || !canAccessUser(req.adminUser, id)) return res.status(403).json({ error: 'دسترسی ندارید.' });
  save(req, res, id);
});

router.post('/admin/me/mbti', requirePermission('me.read'), (req, res) => {
  const r = mbti.score(req.body && req.body.answers);
  if (!r) return res.status(400).json({ error: 'همه‌ی پرسش‌ها باید پاسخ داده شوند.' });
  getDb().prepare(`INSERT INTO employee_resume (user_id, data, mbti_type, mbti_scores, mbti_at, updated_at, updated_by) VALUES (?, '{}', ?, ?, datetime('now'), datetime('now'), ?)
    ON CONFLICT(user_id) DO UPDATE SET mbti_type = excluded.mbti_type, mbti_scores = excluded.mbti_scores, mbti_at = excluded.mbti_at`)
    .run(req.adminUser.id, r.type, JSON.stringify(r.scores), req.adminUser.id);
  auditRepository.logEvent({ userId: req.adminUser.id, action: 'employee_mbti_submitted', ipAddress: req.ip, details: { type: r.type } });
  res.json(view(req.adminUser.id));
});

module.exports = router;
