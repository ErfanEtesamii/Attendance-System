const test = require('node:test');
const assert = require('node:assert');
const os = require('os');
const path = require('path');
const fs = require('fs');

test('دسترسی برنامه: بستن تیم/دپارتمان، باز کردن هفته‌ی شروع‌شده، برگشت به عادی', (t) => {
  try { require('better-sqlite3'); } catch (_) { return t.skip('وابستگی نصب نیست'); }
  process.env.DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pa-')), 'a.db');
  const users = require('../src/repositories/usersRepository');
  const access = require('../src/services/planAccessService');
  const plans = require('../src/services/weeklyPlanService');
  const gate = require('../src/services/planGateService');
  require('../src/repositories/settingsRepository');
  require('../src/db/connection').getDb().prepare("INSERT INTO settings (key, value) VALUES ('plan_gate_mode', 'enforce') ON CONFLICT(key) DO UPDATE SET value = 'enforce'").run();

  const boss = users.createUser({ fullName: 'سرپرست', role: 'manager', department: 'روابط عمومی' });
  const emp = users.createUser({ fullName: 'کارمند', role: 'employee', department: 'روابط عمومی', managerId: boss.id });
  const other = users.createUser({ fullName: 'دیگری', role: 'employee', department: 'فنی' });
  const ctx = plans.context();
  const tasks = [{ title: 'کار', plannedDate: null }];

  // باز کردن هفته‌ی شروع‌شده
  assert.strictEqual(plans.saveDraft(emp, 'current', tasks).code, 'PLAN_LOCKED');
  const openId = access.create({ kind: 'open', scope: 'user', target: String(emp.id), weekStart: ctx.thisWeek, untilDate: ctx.today, createdBy: boss.id });
  assert.strictEqual(plans.getPlan(emp, 'current').editMode, 'free');
  assert.strictEqual(plans.saveDraft(emp, 'current', tasks).ok, true);
  assert.strictEqual(plans.saveDraft(other, 'current', tasks).code, 'PLAN_LOCKED');
  assert.ok(access.revoke(openId));
  assert.strictEqual(plans.saveDraft(emp, 'current', tasks).code, 'PLAN_LOCKED');

  // سرپرست بدون هیچ تنظیمی هفته‌ی شروع‌شده را می‌نویسد
  assert.strictEqual(plans.getPlan(boss, 'current').editMode, 'free');
  assert.strictEqual(plans.saveDraft(boss, 'current', tasks).ok, true);

  // بستن برای تیم (سرپرست هم) و دپارتمان
  for (const [scope, target] of [['team', String(boss.id)], ['department', 'روابط عمومی']]) {
    const id = access.create({ kind: 'closed', scope, target, createdBy: boss.id });
    for (const u of [boss, emp]) {
      assert.strictEqual(plans.getPlan(u, 'next').lockReason, 'access_closed', scope);
      assert.strictEqual(plans.submit(u, 'next').code, 'PLAN_LOCKED');
      for (let i = 0; i < 7; i += 1) {
        const d = new Date(Date.parse(`${ctx.thisWeek}T00:00:00Z`) + i * 86400000).toISOString().slice(0, 10);
        if (d >= ctx.today) assert.ok(['allow'].includes(gate.check(u, d).action), `${scope} ${d}`);
      }
    }
    assert.strictEqual(plans.getPlan(other, 'next').editMode, 'free');
    access.revoke(id);
    assert.strictEqual(plans.getPlan(emp, 'next').editMode, 'free');
  }
});
