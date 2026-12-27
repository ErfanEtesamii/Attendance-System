// دسترسی ثبت برنامه‌ی هفتگی (فقط ادمین/مالک):
//   closed — برنامه از این افراد خواسته نمی‌شود (نه ثبت، نه قفل خروج) تا وقتی قانون برداشته شود.
//   open   — برنامه‌ی یک هفته‌ی مشخص (حتی شروع‌شده) تا پایان until_date قابل ثبت است؛ بر closed مقدم است.
// scope: user (شناسه) | department (نام دپارتمان) | team (شناسه‌ی سرپرست؛ خودِ سرپرست هم جزو تیم است).
const { getDb } = require('../db/connection');
const settingsRepository = require('../repositories/settingsRepository');
const { todayInZone } = require('../utils/time');

const today = () => todayInZone(settingsRepository.getAll().timezone);

function matches(rule, user) {
  if (rule.scope === 'user') return rule.target === String(user.id);
  if (rule.scope === 'department') return !!user.department && rule.target === user.department.trim();
  return rule.target === String(user.manager_id) || rule.target === String(user.id);
}

// آیا برنامه برای کاربر در تاریخ داده‌شده (پیش‌فرض امروز) بسته است؟
function isClosed(user, date) {
  const d = date || today();
  return getDb().prepare("SELECT * FROM plan_access_rules WHERE kind = 'closed' AND created_date <= ? AND (revoked_date IS NULL OR revoked_date > ?)")
    .all(d, d).some((r) => matches(r, user));
}

function isOpened(user, weekStart, date) {
  const d = date || today();
  return getDb().prepare("SELECT * FROM plan_access_rules WHERE kind = 'open' AND week_start_date = ? AND until_date >= ? AND revoked_date IS NULL")
    .all(weekStart, d).some((r) => matches(r, user));
}

// قانون‌هایی که همین الان اثر دارند
function listActive() {
  return getDb().prepare("SELECT * FROM plan_access_rules WHERE revoked_date IS NULL AND (kind = 'closed' OR until_date >= ?) ORDER BY id DESC").all(today());
}

function create({ kind, scope, target, weekStart = null, untilDate = null, createdBy }) {
  const db = getDb();
  return db.transaction(() => {
    // قانون هم‌نوعِ قبلی برای همان هدف جایگزین می‌شود
    db.prepare('UPDATE plan_access_rules SET revoked_date = ? WHERE revoked_date IS NULL AND kind = ? AND scope = ? AND target = ? AND week_start_date IS ?')
      .run(today(), kind, scope, target, weekStart);
    return db.prepare('INSERT INTO plan_access_rules (kind, scope, target, week_start_date, until_date, created_by, created_date) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(kind, scope, target, weekStart, untilDate, createdBy, today()).lastInsertRowid;
  })();
}

function revoke(id) {
  return getDb().prepare('UPDATE plan_access_rules SET revoked_date = ? WHERE id = ? AND revoked_date IS NULL').run(today(), id).changes === 1;
}

module.exports = { isClosed, isOpened, listActive, create, revoke, today };
