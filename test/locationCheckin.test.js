// ثبت تردد با لوکیشن: وقتی IP در شبکه‌ی شرکت نیست، مختصات داخل محدوده‌های تعریف‌شده اجازه‌ی ثبت می‌دهد.
const { resetDb, cleanup } = require('./helpers/testEnv');
const { test, describe, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const locationService = require('../src/services/locationService');
const repo = require('../src/repositories/workLocationsRepository');
const { networkRestriction, getRemoteAccess } = require('../src/middleware/networkRestriction');
const auditRepository = require('../src/repositories/auditRepository');
const { makeUser, fakeReq, runMiddleware, sessionCookie } = require('./helpers/factories');

let hasDeps = true;
try { require.resolve('express'); } catch (_) { hasDeps = false; }

const OUT = '5.6.7.8';
const OFFICE = { name: 'دفتر', latitude: 35.6997, longitude: 51.338, radiusM: 100, isActive: true };
const BRANCH = { name: 'شعبه', latitude: 32.6546, longitude: 51.668, radiusM: 200, isActive: true };
const AT_OFFICE = { latitude: 35.6999, longitude: 51.3381, accuracy: 30 };
const FAR = { latitude: 35.75, longitude: 51.4, accuracy: 30 };

const setSetting = (key, value) => require('../src/db/connection').getDb().prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run(key, value);
const enable = () => { setSetting('location_check_enabled', 'true'); return repo.create(OFFICE); };
const reqFor = (user) => { const r = fakeReq({ ip: OUT, method: 'POST', url: '/api/miniapp/check-in' }); r.miniAppUser = user; return r; };

after(cleanup);
beforeEach(() => resetDb());

describe('locationService', () => {
  test('خاموش (پیش‌فرض) یا بدون محدوده: هیچ اثری ندارد', () => {
    const u = makeUser();
    repo.create(OFFICE);
    assert.equal(locationService.verify(u, AT_OFFICE).code, 'LOCATION_DISABLED');
    assert.deepEqual(getRemoteAccess(reqFor(u)), { inNetwork: false, viaMission: false, remoteAllowed: true });
    resetDb();
    setSetting('location_check_enabled', 'true');
    assert.equal(locationService.isEnabled(), false);
  });

  test('داخل محدوده: مجوز، عبور از networkRestriction و بسته‌شدن دورکاری', () => {
    enable();
    const u = makeUser();
    assert.equal(runMiddleware(networkRestriction, reqFor(u)).status, 403);
    assert.equal(locationService.verify(u, AT_OFFICE).ok, true);
    assert.deepEqual(getRemoteAccess(reqFor(u)), { inNetwork: false, viaMission: false, viaLocation: true, locationAvailable: true, remoteAllowed: false });
    assert.equal(runMiddleware(networkRestriction, reqFor(u)).nextCalled, true);
    assert.equal(auditRepository.listRecent()[0].action, 'attendance_allowed_via_location');
    assert.equal(runMiddleware(networkRestriction, reqFor(makeUser())).status, 403, 'مجوز فقط برای همان کاربر است');
  });

  test('چند محدوده: هر کدام پذیرفته می‌شود؛ محدوده‌ی غیرفعال نه', () => {
    enable();
    const branch = repo.create(BRANCH);
    const u = makeUser();
    const here = { latitude: BRANCH.latitude, longitude: BRANCH.longitude, accuracy: 10 };
    assert.equal(locationService.verify(u, here).location.name, 'شعبه');
    repo.update(branch.id, { ...BRANCH, isActive: false });
    assert.equal(locationService.activeGrant(u), null, 'تغییر محدوده مجوز را باطل می‌کند');
    assert.equal(locationService.verify(u, here).code, 'LOCATION_OUTSIDE');
  });

  test('خارج از محدوده، دقت کم، دقت نامشخص و ورودی خراب رد می‌شوند', () => {
    enable();
    const u = makeUser();
    assert.equal(locationService.verify(u, FAR).code, 'LOCATION_OUTSIDE');
    assert.equal(locationService.verify(u, { ...AT_OFFICE, accuracy: 900 }).code, 'LOCATION_INACCURATE');
    assert.equal(locationService.verify(u, { latitude: AT_OFFICE.latitude, longitude: AT_OFFICE.longitude }).code, 'LOCATION_INACCURATE');
    for (const bad of [{}, { latitude: '35.7', longitude: '51.3' }, { latitude: 200, longitude: 0 }, null]) {
      assert.equal(locationService.verify(u, bad).code, 'LOCATION_INVALID');
    }
    setSetting('location_max_accuracy_meters', '0');
    assert.equal(locationService.verify(u, { ...AT_OFFICE, accuracy: null }).ok, true);
  });

  test('مجوز منقضی می‌شود و تلاش ناموفقِ تازه مجوز قبلی را باطل می‌کند', () => {
    enable();
    const u = makeUser();
    const now = new Date();
    locationService.verify(u, AT_OFFICE, { now });
    assert.ok(locationService.activeGrant(u, new Date(now.getTime() + 14 * 60000)));
    assert.equal(locationService.activeGrant(u, new Date(now.getTime() + 16 * 60000)), null);
    locationService.verify(u, AT_OFFICE);
    locationService.verify(u, FAR);
    assert.equal(locationService.activeGrant(u), null);
  });
});

describe('API لوکیشن', { skip: hasDeps ? false : 'express نصب نیست' }, () => {
  const config = require('../src/config');
  let ctx;
  const start = async () => { ctx = await require('./helpers/miniappClient').startServer(); config.allowedNetworkCidr = '10.99.0.0/16'; };
  const stop = () => { ctx.close(); config.allowedNetworkCidr = '127.0.0.0/8'; };

  test('Mini App: خارج از محدوده ۴۰۳؛ داخل محدوده تأیید و ثبت ورود ممکن؛ مختصات محدوده لو نمی‌رود', async () => {
    await start();
    try {
      enable();
      const u = makeUser();
      assert.equal((await ctx.call(u, 'GET', 'network-state')).json.locationAvailable, true);
      assert.equal((await ctx.call(u, 'POST', 'check-in')).json.code, 'OUT_OF_NETWORK');
      const bad = await ctx.call(u, 'POST', 'location/verify', FAR);
      assert.equal(bad.status, 403);
      assert.deepEqual(Object.keys(bad.json).sort(), ['code', 'error']);
      const ok = await ctx.call(u, 'POST', 'location/verify', AT_OFFICE);
      assert.equal(ok.status, 200);
      assert.deepEqual(Object.keys(ok.json).sort(), ['expiresAt', 'locationName', 'ok']);
      assert.equal((await ctx.call(u, 'POST', 'check-in')).status, 201);
    } finally { stop(); }
  });

  test('پنل: admin/owner اضافه، ویرایش و حذف می‌کنند؛ سرپرست و کارمند نه؛ ورودی نامعتبر رد می‌شود', async () => {
    await start();
    try {
      const cookies = Object.fromEntries(['admin', 'owner', 'manager', 'employee'].map((role) => [role, sessionCookie(makeUser({ role }).id)]));
      const hit = async (role, method, path, body) => {
        const res = await fetch(`${ctx.base}/api/admin/${path}`, { method, headers: { 'content-type': 'application/json', 'x-requested-with': 'AttendancePanel', cookie: cookies[role] }, body: body ? JSON.stringify(body) : undefined });
        return { status: res.status, json: await res.json().catch(() => ({})) };
      };
      assert.equal((await hit('manager', 'POST', 'work-locations', OFFICE)).status, 403);
      assert.equal((await hit('employee', 'GET', 'work-locations')).status, 403);
      const created = await hit('admin', 'POST', 'work-locations', OFFICE);
      assert.equal(created.status, 201);
      assert.equal((await hit('owner', 'POST', 'work-locations', BRANCH)).status, 201);
      assert.equal((await hit('owner', 'GET', 'work-locations')).json.length, 2);
      for (const bad of [{ ...OFFICE, name: '' }, { ...OFFICE, latitude: '' }, { ...OFFICE, longitude: 999 }, { ...OFFICE, radiusM: 5 }]) {
        assert.equal((await hit('admin', 'POST', 'work-locations', bad)).status, 400);
      }
      assert.equal((await hit('admin', 'PUT', `work-locations/${created.json.id}`, { ...OFFICE, radiusM: 300 })).json.radiusM, 300);
      assert.equal((await hit('admin', 'DELETE', `work-locations/${created.json.id}`)).status, 200);
      assert.equal((await hit('admin', 'DELETE', `work-locations/${created.json.id}`)).status, 404);
    } finally { stop(); }
  });
});
