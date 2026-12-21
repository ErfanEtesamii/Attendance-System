// یادداشت ورود، درخواست اصلاح ساعت خروج و اعلان شروع دورکاری (migration ۰۷۶).
const { resetDb, cleanup } = require('./helpers/testEnv');
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const F = require('./helpers/factories');
const svc = require('../src/services/remoteWorkService');
const repo = require('../src/repositories/remoteWorkRepository');

describe('دورکاری — یادداشت ورود و درخواست اصلاح خروج', () => {
  let db; let boss; let emp; let other;
  before(() => {
    db = resetDb();
    boss = F.makeUser({ role: 'manager' });
    emp = F.makeUser({ managerId: boss.id });
    other = F.makeUser({ managerId: boss.id });
  });
  after(cleanup);

  test('migration: چهار ستون تازه وجود دارند', () => {
    const cols = db.prepare("PRAGMA table_info('remote_work_sessions')").all().map((c) => c.name);
    for (const c of ['start_note', 'req_end_at', 'req_note', 'req_at']) assert.ok(cols.includes(c), c);
    assert.ok(db.prepare("SELECT 1 FROM schema_migrations WHERE name = '076_remote_notes'").get());
  });

  test('یادداشت ورود: تمیز و حداکثر ۲۰۰ نویسه؛ بدون یادداشت ⇒ null', () => {
    const now = new Date('2026-10-17T05:00:00.000Z');
    const a = svc.start(emp, { now, note: `  کار   از\nخانه ${'x'.repeat(300)} ` });
    assert.equal(a.ok, true);
    assert.ok(a.session.start_note.startsWith('کار از خانه'));
    assert.ok(a.session.start_note.length <= 200);
    db.prepare("UPDATE remote_work_sessions SET work_date = '2026-10-17', end_at = '2026-10-17T09:00:00.000Z' WHERE id = ?").run(a.session.id);
    const b = svc.start(other, { now });
    assert.equal(b.session.start_note, null);
    db.prepare("UPDATE remote_work_sessions SET work_date = '2026-10-19', start_at = '2026-10-19T05:00:00.000Z' WHERE id = ?").run(b.session.id);
  });

  test('درخواست اصلاح: ساعت خروج ذخیره می‌شود، ساعت‌های ثبت‌شده تغییر نمی‌کنند', () => {
    const s = db.prepare('SELECT * FROM remote_work_sessions WHERE user_id = ?').get(emp.id);
    const now = new Date('2026-10-18T05:00:00.000Z');
    const r = svc.requestCorrection(emp, s.id, { time: '17:30', note: 'یادم رفت خروج بزنم', now });
    assert.equal(r.ok, true);
    const after = db.prepare('SELECT * FROM remote_work_sessions WHERE id = ?').get(s.id);
    assert.equal(after.end_at, s.end_at);
    assert.equal(after.status, 'pending');
    assert.ok(after.req_end_at && after.req_note === 'یادم رفت خروج بزنم' && after.req_at);
    assert.ok(Date.parse(after.req_end_at) > Date.parse(after.start_at));
  });

  test('اعتبارسنجی: دلیل، ساعت نامعتبر، آینده، نشست دیگران، نشست باز، قدیمی', () => {
    const s = db.prepare('SELECT * FROM remote_work_sessions WHERE user_id = ?').get(emp.id);
    const now = new Date('2026-10-18T05:00:00.000Z');
    assert.equal(svc.requestCorrection(emp, s.id, { time: '17:30', note: '', now }).code, 'REMOTE_CORRECTION_NOTE');
    assert.equal(svc.requestCorrection(emp, s.id, { time: 'abc', note: 'دلیل', now }).code, 'REMOTE_CORRECTION_TIME');
    assert.equal(svc.requestCorrection(emp, s.id, { time: '23:59', note: 'دلیل', now: new Date('2026-10-17T10:00:00.000Z') }).code, 'REMOTE_CORRECTION_TIME');
    assert.equal(svc.requestCorrection(other, s.id, { time: '17:30', note: 'دلیل', now }).code, 'REMOTE_SESSION_NOT_FOUND');
    assert.equal(svc.requestCorrection(emp, s.id, { time: '17:30', note: 'دلیل', now: new Date('2026-11-30T05:00:00.000Z') }).code, 'REMOTE_CORRECTION_TOO_OLD');
    const o = repo.findOpenSession(other.id);
    assert.equal(svc.requestCorrection(other, o.id, { time: '17:30', note: 'دلیل', now }).code, 'REMOTE_SESSION_OPEN');
  });

  test('نشست تأییدشده/ردشده درخواست اصلاح نمی‌پذیرد', () => {
    const s = db.prepare('SELECT * FROM remote_work_sessions WHERE user_id = ?').get(emp.id);
    db.prepare("UPDATE remote_work_sessions SET status = 'approved' WHERE id = ?").run(s.id);
    assert.equal(svc.requestCorrection(emp, s.id, { time: '17:30', note: 'دلیل', now: new Date('2026-10-18T05:00:00.000Z') }).code, 'REMOTE_SESSION_REVIEWED');
  });
});
