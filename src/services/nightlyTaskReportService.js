// گزارش شبانه‌ی تسک‌ها برای سرپرست (D11) — ساخت متن پیام‌ها (خالص از بات؛ ارسال در nightlyReview.js).
// گیرنده‌ها (H2): سرپرست ⇒ فقط اعضای مستقیم خودش؛ ادمین ⇒ همه‌ی کاربران فعالِ غیرادمین، گروه‌بندی‌شده به تفکیک «تیم <سرپرست>» / «بدون سرپرست»
// قالب فشرده‌ی مدیریتی (HTML): پیشرفت کل، شمارش وضعیت‌ها، پیگیری فوری و فهرست کوتاه افراد؛ عنوان تسک‌ها فقط برای معطل‌مانده‌ها. جزئیات در پنل.
// شمارش (H1): taskDayTally — تسک‌های پاسخ‌نداده هم در total می‌آیند.
// سقف تلگرام ۴۰۹۶ نویسه: تقسیم خط‌به‌خط (حداکثر MAX_PARTS پیام).
const usersRepository = require('../repositories/usersRepository');
const settingsRepository = require('../repositories/settingsRepository');
const plansRepo = require('../repositories/weeklyPlanRepository');
const logsRepo = require('../repositories/taskLogRepository');
const reviewsRepo = require('../repositories/reportReviewRepository');
const calendarService = require('../engine/calendarService');
const teamReports = require('./teamReportsService');
const teamReview = require('./teamReviewService');
const taskReportService = require('./taskReportService');
const { taskDayTally } = require('./taskDayTally');
const attendanceRepository = require('../repositories/attendanceRepository');
const { planSatisfied } = require('./planGateService');
const { isoDateToJalaliString } = require('../utils/jalali');
const { addDays } = require('../utils/shiftDay');

const { isAdmin } = require('../utils/roles');
const TG_LIMIT = 4096;
const SAFE_LIMIT = 3900; // حاشیه برای عنوان/پانویس
const MAX_PARTS = 3; // پیش‌فرض سرپرست (تنظیم nightlyReviewMaxParts)؛ ادمین ⇒ تنظیم taskReportAdminMaxParts
const MAX_ITEMS_PER_MEMBER = 5; // پیش‌فرض (تنظیم nightlyReviewMaxItemsPerMember)
const MAX_COMMENT_BUTTONS = 8;
const MAX_FOOTER = 1800; // سقف پانویس (خلاصه‌ی تیم/شرکت) در آخرین پیام
const OMIT_RESERVE = 160; // جا برای «… و N نفر دیگر — جزئیات در پنل»

const jd = (iso) => { try { return isoDateToJalaliString(iso) || iso; } catch (_) { return iso; } };
const pct = (done, total) => (total ? Math.round((done / total) * 100) : null);

/** عضو در این روز رکورد حضورِ بازِ (ورود بدون خروج) دارد؟ (ضدخطا) */
function hasOpenRecord(member, date) {
  try {
    const rec = attendanceRepository.listByUserAndRange(member.id, date, date)[0];
    return !!(rec && rec.check_in_time && !rec.check_out_time);
  } catch (_) { return false; }
}

/**
 * گزارش یک عضو برای روز date؛ null اگر آن روز غیرکاری/مرخصیِ تمام‌روز بوده یا هیچ تسک/گزارشِ مرتبطی نداشته (و برنامه‌ی هفته‌ی بعدش هم مشکلی ندارد).
 * شمارش از taskDayTally (H1): total شامل پاسخ‌نداده‌های الزامی هم هست.
 */
function memberReport(member, date, settings) {
  const tally = taskDayTally(member, date, settings);
  if (!tally) return null;
  const weekStart = calendarService.weekStartOf(date, settings.weekStartDay);
  const planDay = calendarService.getPlanDay(member, weekStart, { settings });
  const nextWeek = addDays(weekStart, 7);
  const planMissing = settings.planGateMode !== 'off' && planDay === date
    && !require('./planAccessService').isClosed(member, date)
    && !planSatisfied(member.id, nextWeek, settings.planMinTasks);
  if (!tally.relevant && !planMissing) return null;
  return {
    member, tally, hasReport: tally.hasReport, total: tally.total, done: tally.done, percent: tally.percent,
    notDone: tally.notDone, dropped: tally.dropped, pending: tally.pending, pendingCount: tally.pendingCount,
    extra: tally.extra, noteCount: tally.noteCount, planMissing,
    stillOpen: hasOpenRecord(member, date),
    noStatus: tally.total > 0 && tally.pendingCount === tally.total, // هیچ‌کدام از تسک‌ها وضعیت نگرفته‌اند
  };
}

const fa = (n) => String(n).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[d]);
const esc = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const clip = (v, n = 60) => { const t = String(v).trim(); return esc(t.length > n ? `${t.slice(0, n - 1)}…` : t); };
const bar = (percent) => { const n = Math.round(percent / 10); return '🟩'.repeat(n) + '⬜️'.repeat(10 - n); };
const nameOf = (r) => clip(r.member.full_name);
const openMark = (r) => (r.stillOpen ? ' 🕓' : '');

/** دسته‌ی هر عضو: full | partial | zero (پاسخ داده ولی هیچ‌کدام done نشده) | none (بدون ثبت) | extra (فقط خارج از برنامه) */
function statusOf(r) {
  if (!r.total) return r.extra > 0 ? 'extra' : null;
  if (r.noStatus) return 'none';
  if (r.done === r.total) return 'full';
  return r.done ? 'partial' : 'zero';
}

/** خط‌های گزارش (HTML تلگرام)؛ هر تگ داخل همان خط بسته می‌شود تا تقسیم پیام خطی امن باشد. */
function reportLines(reports, stuck, { maxItems = MAX_ITEMS_PER_MEMBER } = {}) {
  const groups = { full: [], partial: [], zero: [], none: [], extra: [] };
  reports.forEach((r) => { const k = statusOf(r); if (k) groups[k].push(r); });
  const total = reports.reduce((a, r) => a + r.total, 0);
  const done = reports.reduce((a, r) => a + r.done, 0);
  const lines = [];

  if (total) lines.push(`<b>پیشرفت کل: ${fa(pct(done, total))}٪</b>`, bar(pct(done, total)), `${fa(done)} از ${fa(total)} کار`, '');
  [['full', '🟢 کامل'], ['partial', '🟡 ناقص'], ['zero', '🔴 انجام‌نشده'], ['none', '⚪️ بدون ثبت']]
    .forEach(([k, label]) => { if (groups[k].length) lines.push(`${label}: <b>${fa(groups[k].length)} نفر</b>`); });

  const section = (title, rows) => { if (rows.length) lines.push('', title, ...rows); };
  const follow = [];
  reports.forEach((r) => {
    const tasks = stuck.get(r.member.id) || [];
    if (!tasks.length) return;
    const shown = tasks.slice(0, Math.min(3, maxItems));
    const more = tasks.length > shown.length ? ` و ${fa(tasks.length - shown.length)} کار دیگر` : '';
    const times = Math.max(...tasks.map((t) => t.carriedCount));
    follow.push(`▫️ <b>${nameOf(r)}</b>: ${shown.map((t) => clip(t.title, 40)).join('، ')}${more} (${fa(times)} بار عقب افتاده)`);
  });
  section('<b>🚨 پیگیری فوری</b>', follow);

  const byTotal = (x, y) => y.total - x.total;
  const ratio = (r) => `▫️ ${nameOf(r)}: ${fa(r.done)} از ${fa(r.total)}${openMark(r)}`;
  section('<b>⚪️ بدون ثبت</b> (تعداد کار)', groups.none.sort(byTotal).map((r) => `▫️ ${nameOf(r)}: ${fa(r.total)}${openMark(r)}`));
  section('<b>🔴 انجام‌نشده</b>', groups.zero.sort(byTotal).map(ratio));
  section('<b>🟡 ناقص</b>', groups.partial.sort(byTotal).map(ratio));
  section('<b>🟢 کامل</b>', groups.full.sort(byTotal).map(ratio));
  section('<b>➕ فقط کار خارج از برنامه</b>', groups.extra.map((r) => `▫️ ${nameOf(r)}: ${fa(r.extra)}${openMark(r)}`));
  return lines;
}

/** سرپرست‌هایی که گزارش ثبت‌شده‌ی تیمشان را هنوز ندیده‌اند. */
function unreviewedSupervisors(date, allReports) {
  return usersRepository.listUsers({ onlyActive: true })
    .filter((u) => u.role === 'manager' && teamReview.isReviewer(u)) // فاز B: سرپرستِ بدون reviews.write بررسی‌ای ندارد
    .filter((u) => {
      const members = allReports.filter((r) => r.member.manager_id === u.id && r.hasReport);
      return members.length && members.every((r) => !reviewsRepo.find(u.id, r.member.id, date));
    })
    .map((u) => clip(u.full_name));
}

/**
 * تقسیم خط‌ها به پیام‌های ≤ SAFE_LIMIT؛ بیش از maxParts ⇒ بقیه حذف و به پنل ارجاع می‌شود. ⇒ { parts, omitted }
 * footer همیشه در «آخرین پیام» می‌آید.
 */
function pack(header, lines, footer = [], { maxParts = MAX_PARTS } = {}) {
  const cap = Math.max(1, Math.floor(maxParts) || MAX_PARTS);
  const tail = footer.length ? `\n\n${footer.join('\n').slice(0, MAX_FOOTER)}` : '';
  const parts = [];
  let cur = `${header}\n`;
  let used = 0;
  for (const line of lines) {
    const last = parts.length === cap - 1;
    const budget = SAFE_LIMIT - (last ? tail.length + OMIT_RESERVE : 0);
    if (cur.length + line.length + 1 > budget) {
      if (last) break;
      parts.push(cur);
      cur = `${header} (ادامه)\n`;
    }
    cur += `\n${line}`;
    used += 1;
  }
  const omitted = lines.slice(used).filter((l) => l.startsWith('▫️')).length;
  if (used < lines.length) cur += '\n\n… ادامه در «📋 نمایش جزئیات»';
  if (cur.length + tail.length > SAFE_LIMIT && parts.length < cap - 1) { parts.push(cur); cur = header; }
  parts.push(cur + tail);
  return { parts, omitted };
}

/** گیرنده → اعضایی که باید گزارششان را ببیند (فقط سرپرست/ادمین مستقیم؛ H2 در recipientsMap بازتعریف می‌شود). */
function assignments() {
  const all = usersRepository.listUsers({ onlyActive: true, includeOwner: true });
  const byId = new Map(all.map((u) => [u.id, u]));
  const admins = all.filter((u) => isAdmin(u));
  const map = new Map();
  const add = (reviewer, member) => { if (!map.has(reviewer.id)) map.set(reviewer.id, { reviewer, members: [] }); map.get(reviewer.id).members.push(member); };
  for (const u of all) {
    if (isAdmin(u)) continue;
    const boss = u.manager_id ? byId.get(u.manager_id) : null;
    if (boss && (boss.role === 'manager' || isAdmin(boss)) && boss.id !== u.id) add(boss, u);
    else admins.forEach((a) => add(a, u));
  }
  return map;
}

/**
 * H2: گیرنده‌ها و دامنه‌ی هرکدام ⇒ Map(reviewerId → { reviewer, members, scope:'team'|'all' }).
 * سرپرست (manager) = همان assignments() (فقط اعضای مستقیم، بدون عضو ⇒ نیست)؛ ادمین = همه‌ی کاربران فعالِ غیرادمین (حتی اگر عضو مستقیمش نباشند).
 */
function recipientsMap() {
  const all = usersRepository.listUsers({ onlyActive: true, includeOwner: true });
  const everyone = all.filter((u) => !isAdmin(u));
  const map = new Map();
  for (const [rid, v] of assignments()) {
    if (v.reviewer.role === 'manager' && v.members.length) map.set(rid, { reviewer: v.reviewer, members: v.members, scope: 'team' });
  }
  for (const a of all.filter((u) => isAdmin(u))) map.set(a.id, { reviewer: a, members: everyone, scope: 'all' });
  return map;
}

/**
 * @returns {Array<{ reviewer, messages: string[], omitted: number, commentTargets: Array<{userId, name}>, date, scope, memberIds: number[], everyReport?: object[] }>}
 * گزارش هر عضو فقط یک‌بار ساخته می‌شود (یکتا بر اساس member.id)؛ خلاصه‌ی شرکت/معطل‌مانده‌ها از همین فهرست یکتا.
 */
function buildNightlyTaskReports(date, { settings = settingsRepository.getAll() } = {}) {
  const out = [];
  const recipients = recipientsMap();
  const byMember = new Map(); // member.id → گزارش (یا null)
  const reportOf = (m) => { if (!byMember.has(m.id)) byMember.set(m.id, memberReport(m, date, settings)); return byMember.get(m.id); };
  for (const { members } of recipients.values()) members.forEach(reportOf);
  const everyReport = [...byMember.values()].filter(Boolean);
  const stuckAll = new Map();
  teamReports.stuckRows(everyReport.map((r) => r.member), date).forEach((s) => stuckAll.set(s.userId, s.tasks));
  const itemOpts = { maxItems: Number.isInteger(settings.nightlyReviewMaxItemsPerMember) ? settings.nightlyReviewMaxItemsPerMember : MAX_ITEMS_PER_MEMBER };
  const supervisorMax = Number.isInteger(settings.nightlyReviewMaxParts) ? settings.nightlyReviewMaxParts : MAX_PARTS;
  const adminMax = Math.min(10, Math.max(1, Math.floor(Number(settings.taskReportAdminMaxParts)) || 6));

  for (const { reviewer, members, scope } of recipients.values()) {
    const reports = members.map(reportOf).filter(Boolean);
    const isAdmin = scope === 'all';
    if (!reports.length && !isAdmin) continue;
    const header = `📊 <b>گزارش روزانه | ${fa(jd(date))}</b>`;
    const lines = reportLines(reports, stuckAll, itemOpts);
    const footer = [];
    const source = isAdmin ? everyReport : reports;
    const noPlan = source.filter((r) => r.planMissing).map(nameOf);
    if (noPlan.length) footer.push(`⚠️ <b>بدون برنامه‌ی هفته‌ی بعد:</b> ${noPlan.join('، ')}`);
    const noReview = isAdmin ? unreviewedSupervisors(date, everyReport) : [];
    if (noReview.length) footer.push(`👁 <b>سرپرست‌های بدون بررسی:</b> ${noReview.join('، ')}`);
    if (source.some((r) => r.stillOpen)) footer.push('🕓 = هنوز خروج نزده');
    if (!lines.length && !footer.length) continue;
    const { parts, omitted } = pack(header, lines, footer, { maxParts: isAdmin ? adminMax : supervisorMax });
    // دکمه‌ی «مشاهده شد/کامنت» فقط برای زیردست‌های «مستقیمِ» گیرنده (markReviewed همین اسکوپ را اعمال می‌کند)؛ بقیه فقط‌خواندنی
    const canReview = teamReview.isReviewer(reviewer);
    out.push({
      reviewer, messages: parts, omitted, date, scope, memberIds: reports.map((r) => r.member.id),
      commentTargets: reports.filter((r) => canReview && r.hasReport && r.member.manager_id === reviewer.id).slice(0, MAX_COMMENT_BUTTONS).map((r) => ({ userId: r.member.id, name: r.member.full_name })),
    });
  }
  out.everyReport = everyReport;
  return out;
}

module.exports = { buildNightlyTaskReports, memberReport, reportLines, pack, assignments, recipientsMap, TG_LIMIT, SAFE_LIMIT, MAX_PARTS };
