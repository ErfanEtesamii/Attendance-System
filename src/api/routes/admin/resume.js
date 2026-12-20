// رزومه‌ی کارمند + آزمون MBTI.
//   GET  /admin/users/:id/resume     رزومه‌ی خودِ کاربر یا کاربری در اسکوپِ پرسنده (users.read / me.read برای خود)
//   PUT  /admin/me/resume            ذخیره‌ی رزومه‌ی خود
//   PUT  /admin/users/:id/resume     ذخیره‌ی رزومه‌ی کارمندِ دیگر (users.write در اسکوپ)
//   GET  /admin/mbti/questions       پرسش‌های آزمون (۳۲ جفت‌توصیف، مقیاس ۱ تا ۵)
//   POST /admin/me/mbti              { answers: [۱..۵ × ۳۲] } ⇒ درصد هر چهار بُعد حساب و ذخیره می‌شود
//                                    یا ثبت دستی: { axes: [{ letter, pct } × ۴] } (درصدِ حرفِ غالبِ E/I, S/N, T/F, J/P؛ ۵۰ تا ۱۰۰)
//                                    یا فقط { type: 'INTJ' } (بدون درصد)
const express = require('express');
const { requirePermission, hasPermission } = require('../../../middleware/permissions');
const { canAccessUser } = require('./common');
const { getDb } = require('../../../db/connection');
const auditRepository = require('../../../repositories/auditRepository');
const mbti = require('../../../content/mbtiQuestions');

const router = express.Router();

const str = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, max) : '');
const list = (v, max, fn) => (Array.isArray(v) ? v.slice(0, max).map(fn).filter(Boolean) : []);

const LAT = (v) => String(v == null ? '' : v).replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
const normPhone = (v) => { let p = LAT(v).replace(/[\s\-()]/g, '').replace(/^\+98/, '0').replace(/^0098/, '0'); if (/^9\d{9}$/.test(p)) p = `0${p}`; return p; };
const NAMEISH = /^[\u0600-\u06FF\u200Ca-zA-Z][\u0600-\u06FF\u200Ca-zA-Z\s.\-']*$/;
const HASLETTER = /[\u0600-\u06FFa-zA-Z]/;
const spammy = (t) => /(.)\1{5,}/.test(t) || /[<>]/.test(t);
const MAIL = /^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/;
const HOST = /^[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/i;
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const NOW_WORDS = ['اکنون', 'در حال تحصیل'];
const yv = (v) => { const n = Number(LAT(v)); return Number.isInteger(n) && n >= 1300 && n <= 1500 ? n : null; };

// قواعدِ معتبربودن (همان قواعد فرم)؛ پیام فارسیِ اولین خطا یا null
function validate(d) {
  if (d.about && (d.about.length < 10 || !HASLETTER.test(d.about) || spammy(d.about))) return 'درباره‌ی من باید حداقل ۱۰ حرف و متنِ معنادار باشد.';
  if (d.birth) {
    const y = Number(d.birth.slice(0, 4));
    if (!ISO.test(d.birth) || Number.isNaN(Date.parse(d.birth)) || y < 1930 || y > new Date().getFullYear() - 15) return 'تاریخ تولد معتبر نیست.';
  }
  const c = d.contact;
  if (c.phone && !/^0\d{10}$/.test(c.phone)) return 'تلفن معتبر نیست.';
  if (c.email && !MAIL.test(c.email)) return 'ایمیل معتبر نیست.';
  if (c.city && (!NAMEISH.test(c.city) || c.city.length < 2)) return 'نام شهر معتبر نیست.';
  if (c.address && (c.address.length < 8 || !HASLETTER.test(c.address) || spammy(c.address))) return 'آدرس نامعتبر است.';
  if (c.link) {
    if (!HOST.test(c.link)) return 'لینک معتبر نیست.';
    if (/^linkedin\.com/i.test(c.link) && !/^linkedin\.com\/(in|company)\/[A-Za-z0-9_%-]{3,100}$/i.test(c.link)) return 'آیدی لینکدین معتبر نیست.';
  }
  const e = d.emergency;
  if (e.name || e.phone || e.relation) {
    if (!NAMEISH.test(e.name || '') || e.name.length < 2) return 'نام تماس اضطراری معتبر نیست.';
    if (e.relation && !NAMEISH.test(e.relation)) return 'نسبت تماس اضطراری معتبر نیست.';
    if (!/^0\d{10}$/.test(e.phone || '')) return 'تلفن تماس اضطراری معتبر نیست.';
  }
  const yr = Number(new Date().toLocaleDateString('en-u-ca-persian', { year: 'numeric' }).replace(/\D/g, '').slice(0, 4)) || 1500;
  for (const r of d.education) {
    if (!HASLETTER.test(r.degree) || spammy(r.degree) || !NAMEISH.test(r.school) || spammy(r.school)) return 'سوابق تحصیلی ناقص یا نامعتبر است.';
    if (!yv(r.from) || yv(r.from) > yr) return 'سال شروع تحصیل معتبر نیست.';
    if (!NOW_WORDS.includes(r.to) && (!yv(r.to) || yv(r.to) < yv(r.from))) return 'سال پایان تحصیل معتبر نیست.';
  }
  for (const r of d.jobs) {
    if (!HASLETTER.test(r.title) || spammy(r.title) || !HASLETTER.test(r.org) || spammy(r.org)) return 'سوابق شغلی ناقص یا نامعتبر است.';
    if (!yv(r.from) || yv(r.from) > yr) return 'سال شروع کار معتبر نیست.';
    if (!NOW_WORDS.includes(r.to) && (!yv(r.to) || yv(r.to) < yv(r.from))) return 'سال پایان کار معتبر نیست.';
    if (r.desc && (r.desc.length < 5 || spammy(r.desc))) return 'توضیح شغل نامعتبر است.';
  }
  for (const l of d.languages) if (!NAMEISH.test(l.name) || l.name.length < 2 || !l.level) return 'اطلاعات زبان‌ها ناقص یا نامعتبر است.';
  for (const t of d.techSkills) if (!HASLETTER.test(t.name) || spammy(t.name)) return 'نام مهارت فنی نامعتبر است.';
  for (const sk of d.softSkills) if (sk.length < 2 || !HASLETTER.test(sk) || spammy(sk)) return 'مهارت نرم نامعتبر است.';
  return null;
}

// فقط فیلدهای شناخته‌شده و با سقف طول ذخیره می‌شوند.
function sanitize(b) {
  const x = b && typeof b === 'object' ? b : {};
  const c = x.contact && typeof x.contact === 'object' ? x.contact : {};
  const e = x.emergency && typeof x.emergency === 'object' ? x.emergency : {};
  return {
    about: str(x.about, 900),
    birth: str(x.birth, 20),
    contact: { phone: normPhone(str(c.phone, 24)), email: str(c.email, 80), city: str(c.city, 80), address: str(c.address, 200), link: str(c.link, 120) },
    emergency: { name: str(e.name, 60), relation: str(e.relation, 30), phone: normPhone(str(e.phone, 24)) },
    education: list(x.education, 6, (r) => {
      if (!r || typeof r !== 'object') return null;
      const o = { degree: str(r.degree, 60), school: str(r.school, 80), from: LAT(str(r.from, 10)), to: LAT(str(r.to, 20)) };
      return o.degree || o.school ? o : null;
    }),
    jobs: list(x.jobs, 8, (r) => {
      if (!r || typeof r !== 'object') return null;
      const o = { title: str(r.title, 60), org: str(r.org, 80), desc: str(r.desc, 240), from: LAT(str(r.from, 10)), to: LAT(str(r.to, 20)) };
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
  const problem = validate(clean);
  if (problem) return res.status(400).json({ error: problem });
  const db = getDb();
  db.prepare(`INSERT INTO employee_resume (user_id, data, updated_at, updated_by) VALUES (?, ?, datetime('now'), ?)
    ON CONFLICT(user_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at, updated_by = excluded.updated_by`)
    .run(targetId, JSON.stringify(clean), req.adminUser.id);
  auditRepository.logEvent({ userId: req.adminUser.id, action: 'employee_resume_saved', ipAddress: req.ip, details: { targetUserId: targetId } });
  res.json(view(targetId));
}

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

function saveMbti(req, res, targetId) {
  const body = req.body || {};
  let r;
  if (Array.isArray(body.axes)) {
    r = mbti.fromAxes(body.axes);
    if (!r) return res.status(400).json({ error: 'برای هر چهار عامل، حرف غالب و درصدی بین ۵۰ تا ۱۰۰ وارد کنید.' });
  } else if (typeof body.type === 'string') {
    const manual = body.type.trim().toUpperCase();
    if (!mbti.TYPE_TITLES[manual]) return res.status(400).json({ error: 'تیپ MBTI نامعتبر است.' });
    r = { type: manual, scores: null };
  } else {
    return res.status(400).json({ error: 'درصد هر چهار عامل را وارد کنید.' });
  }
  getDb().prepare(`INSERT INTO employee_resume (user_id, data, mbti_type, mbti_scores, mbti_at, updated_at, updated_by) VALUES (?, '{}', ?, ?, datetime('now'), datetime('now'), ?)
    ON CONFLICT(user_id) DO UPDATE SET mbti_type = excluded.mbti_type, mbti_scores = excluded.mbti_scores, mbti_at = excluded.mbti_at`)
    .run(targetId, r.type, r.scores ? JSON.stringify(r.scores) : null, req.adminUser.id);
  auditRepository.logEvent({ userId: req.adminUser.id, action: 'employee_mbti_submitted', ipAddress: req.ip, details: { type: r.type, targetUserId: targetId } });
  res.json(view(targetId));
}

router.post('/admin/me/mbti', requirePermission('me.read'), (req, res) => saveMbti(req, res, req.adminUser.id));

// ثبت/تغییر MBTI برای کارمندی که مدیر به او دسترسی دارد (مثلاً وقتی حساب مدیر و رکورد کارمند جدا هستند)
router.post('/admin/users/:id/mbti', requirePermission('users.write'), (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!Number.isInteger(id) || !canAccessUser(req.adminUser, id)) return res.status(403).json({ error: 'دسترسی ندارید.' });
  saveMbti(req, res, id);
});

module.exports = router;
