const { resetDb, cleanup } = require('./helpers/testEnv');
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');

describe('ساعت مفید دستی', () => {
  let repo, dayService, db;
  before(() => {
    resetDb();
    db = require('../src/db/connection').getDb();
    repo = require('../src/repositories/attendanceRepository');
    dayService = require('../src/engine/dayService');
    db.prepare("INSERT INTO users (id, telegram_user_id, full_name, role) VALUES (50, '50', 'تست', 'employee')").run();
  });
  after(() => cleanup());

  test('مقدار دستی جای محاسبه را می‌گیرد و با تغییر ساعت‌ها پاک می‌شود', () => {
    const rec = repo.createManual({ userId: 50, recordDate: '2026-12-20', checkInTime: '2026-12-20T05:30:00.000Z', checkOutTime: '2026-12-20T13:30:00.000Z', status: 'normal', effectiveMinutes: 390 });
    assert.equal(dayService.summarizeRecord(rec).effectiveMinutes, 390);
    repo.manualUpdate(rec.id, { status: 'late' });
    assert.equal(repo.findById(rec.id).manual_effective_minutes, 390);
    db.prepare('UPDATE attendance_records SET check_out_time = ? WHERE id = ?').run('2026-12-20T14:00:00.000Z', rec.id);
    assert.equal(repo.findById(rec.id).manual_effective_minutes, null);
  });
});
