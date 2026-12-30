const { resetDb, cleanup } = require('./helpers/testEnv');
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');

let hasDeps = true;
try { require.resolve('express'); } catch (_) { hasDeps = false; }

describe('تایم پرت دستی در ثبت و اصلاح رکورد', { skip: hasDeps ? false : 'express نصب نیست (npm install)' }, () => {
  let server, base, db, admin, emp, cookie, F;

  before(async () => {
    db = resetDb();
    F = require('./helpers/factories');
    const { createApp } = require('../src/server');
    admin = F.makeUser({ role: 'admin' });
    emp = F.makeUser({ role: 'employee' });
    cookie = F.sessionCookie(admin.id);
    server = createApp().listen(0);
    await new Promise((r) => server.once('listening', r));
    base = `http://127.0.0.1:${server.address().port}`;
  });
  after(() => { if (server) server.close(); cleanup(); });

  async function hit(method, url, body) {
    const res = await fetch(base + url, {
      method,
      headers: { 'content-type': 'application/json', 'x-requested-with': 'AttendancePanel', cookie },
      body: body && method !== 'GET' ? JSON.stringify(body) : undefined,
    });
    let json = null;
    try { json = await res.json(); } catch (_) { /* بدنه خالی */ }
    return { status: res.status, json };
  }
  const last = (action) => db.prepare('SELECT * FROM audit_log WHERE action = ? ORDER BY id DESC LIMIT 1').get(action);
  const d = (row) => JSON.parse(row.details);

  const iso = (date, h) => `${date}T${h}:00.000Z`;
  const make = (date, extra) => hit('POST', '/api/admin/attendance-records', {
    userId: emp.id, date, checkInTime: iso(date, '04:30'), checkOutTime: iso(date, '13:00'), reason: 'تست', ...extra,
  });
  const patch = (id, idleMinutes) => hit('PATCH', `/api/admin/attendance-records/${id}`, { idleMinutes, reason: 'تست' });
  const get = async (id) => (await hit('GET', `/api/admin/attendance-records/${id}`)).json;

  test('ثبت با تایم پرت، سپس کم و زیاد کردن آن', async () => {
    const c = await make(F.workdayDate(2), { idleMinutes: 30 });
    assert.equal(c.status, 201);
    assert.equal(c.json.idleMinutes, 30);
    const before30 = (await get(c.json.id)).summary.effectiveMinutes;
    assert.equal((await patch(c.json.id, 10)).status, 200);
    assert.equal((await get(c.json.id)).summary.effectiveMinutes, before30 + 20);
    assert.equal((await patch(c.json.id, 60)).status, 200);
    assert.equal((await get(c.json.id)).summary.effectiveMinutes, before30 - 30);
    assert.equal((await patch(c.json.id, -5)).status, 400);
    assert.equal((await patch(c.json.id, 1.5)).status, 400);
  });

  test('با ساعت مفید دستی: تایم پرت هم‌زمان رد می‌شود و ویرایش بعدی عدد دستی را جابه‌جا می‌کند', async () => {
    const date = F.workdayDate(3);
    assert.equal((await make(date, { effectiveMinutes: 400, idleMinutes: 10 })).status, 400);
    const c = await make(date, { effectiveMinutes: 400 });
    assert.equal(c.status, 201);
    await patch(c.json.id, 30);
    assert.equal((await get(c.json.id)).summary.effectiveMinutes, 370);
    await patch(c.json.id, 0);
    assert.equal((await get(c.json.id)).summary.effectiveMinutes, 400);
    assert.equal((await patch(c.json.id, 500)).status, 400);
  });
});
