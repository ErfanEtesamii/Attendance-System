// صفحه‌ی خانه: core.js و views-home.js واقعی داخل vm با DOM ساختگی اجرا می‌شوند.
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8').replace(/\r\n/g, '\n');

function makeEl() {
  const cls = new Set();
  return {
    innerHTML: '', textContent: '', style: {}, dataset: {},
    classList: {
      add: (...c) => c.forEach((x) => cls.add(x)), remove: (...c) => c.forEach((x) => cls.delete(x)), contains: (c) => cls.has(c),
      toggle: (c, f) => { const on = f === undefined ? !cls.has(c) : !!f; if (on) cls.add(c); else cls.delete(c); return on; },
    },
    setAttribute() {}, getAttribute: () => null, removeAttribute() {}, addEventListener() {}, focus() {},
    querySelector: () => null, querySelectorAll: () => [],
  };
}

function load({ hash = '', perms = ['me.read'], role = 'employee', fullName = 'علی رضایی' } = {}) {
  const els = new Map();
  const $ = (sel) => { if (!els.has(sel)) els.set(sel, makeEl()); return els.get(sel); };
  const html = makeEl();
  const stored = [];
  const requests = [];
  const sandbox = {
    document: { querySelector: $, querySelectorAll: () => [], addEventListener() {}, createElement: makeEl, documentElement: html },
    console, URL, URLSearchParams, Intl, setTimeout, clearTimeout, setInterval: () => 0, clearInterval() {},
    location: { href: '/admin/', hash, reload() {} }, history: { replaceState() {} },
    scrollTo() {}, addEventListener() {},
    localStorage: { getItem: () => null, setItem: (k, v) => stored.push([k, v]) },
    fetch: async (url) => { requests.push(url); return { ok: true, json: async () => ({}) }; },
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  for (const f of ['jalali.js', 'core.js', 'views-home.js']) vm.runInContext(read(`public-admin/js/${f}`), sandbox, { filename: f });
  const { AP } = sandbox;
  AP.state.me = { id: 7, fullName, role };
  AP.state.perms = new Set(perms);
  for (const id of ['dashboard', 'leave', 'mystatus']) {
    AP.view(id, { perm: id === 'dashboard' ? 'dashboard.read' : 'me.read', render: () => ({ html: `<p>${id}</p>` }) });
  }
  return { AP, $, html, stored, requests };
}

describe('صفحه‌ی خانه', () => {
  test('hash خالی ⇒ خانه با سلام و تاریخ؛ منوی باز بدون ذخیره؛ بدون درخواست API', async () => {
    const { AP, $, html, stored, requests } = load();
    await AP.refresh();
    assert.equal(AP.currentRoute.id, 'home');
    assert.match($('#page').innerHTML, /بخیر، علی رضایی<\/h1><p>.+<\/p>/);
    assert.ok(html.classList.contains('ap-home'));
    assert.ok($('#app-shell').classList.contains('rail-expanded'));
    assert.deepEqual(stored, []);
    assert.deepEqual(requests, []);
  });

  test('لینک مستقیم سر جایش می‌ماند', async () => {
    const { AP, html } = load({ hash: '#/leave' });
    await AP.refresh();
    assert.equal(AP.currentRoute.id, 'leave');
    assert.equal(html.classList.contains('ap-home'), false);
  });

  test('نقش کارمند و ادمین خانه را می‌بینند؛ بدون آیتم منو؛ homeRoute تغییر نکرده', async () => {
    const employee = load();
    assert.ok(employee.AP.viewAllowed(employee.AP.views.home));
    assert.equal(employee.AP.homeRoute().id, 'mystatus');
    assert.equal(employee.AP.nav.some((n) => n.id === 'home'), false);
    const admin = load({ role: 'admin', perms: ['dashboard.read'] });
    await admin.AP.refresh();
    assert.equal(admin.AP.currentRoute.id, 'home');
    assert.equal(admin.AP.homeRoute().id, 'dashboard');
  });

  test('با خروج از خانه کلاس برداشته و منو به حالت انتخابی برمی‌گردد', async () => {
    const { AP, $, html, stored } = load();
    await AP.refresh();
    AP.onLeave();
    assert.equal(html.classList.contains('ap-home'), false);
    assert.equal($('#app-shell').classList.contains('rail-expanded'), false);
    assert.deepEqual(stored, []);
  });

  test('نام escape می‌شود', async () => {
    const { AP, $ } = load({ fullName: '<img src=x>' });
    await AP.refresh();
    assert.doesNotMatch($('#page').innerHTML, /<img/);
  });

  test('تصویر روز/شب با طلوع و غروب تهران', () => {
    const { AP } = load();
    const day = (iso) => AP.homeUi.isDaylight(new Date(iso));
    // ۳ دی: طلوع حدود ۰۷:۱۲ و غروب حدود ۱۶:۵۷ به وقت تهران
    assert.equal(day('2026-12-24T07:00:00+03:30'), false);
    assert.equal(day('2026-12-24T07:30:00+03:30'), true);
    assert.equal(day('2026-12-24T16:40:00+03:30'), true);
    assert.equal(day('2026-12-24T17:15:00+03:30'), false);
    // اول تیر: غروب حدود ۱۹:۲۴ (ایران دیگر ساعت تابستانی ندارد)
    assert.equal(day('2026-06-22T19:00:00+03:30'), true);
    assert.equal(day('2026-06-22T19:45:00+03:30'), false);
  });

  test('متن سلام و ساعت تهران', () => {
    const { AP } = load();
    assert.deepEqual([4, 5, 12, 15, 20].map(AP.homeUi.greeting), ['شب بخیر', 'صبح بخیر', 'ظهر بخیر', 'عصر بخیر', 'شب بخیر']);
    const t = AP.homeUi.tehranNow(new Date('2026-12-24T21:00:00Z'));
    assert.equal(t.iso, '2026-12-25');
    assert.equal(t.hour, 0);
  });

  test('فایل‌ها در index.html ثبت‌اند و تصویرها در سقف حجم', () => {
    const idx = read('public-admin/index.html');
    assert.ok(idx.indexOf('65-home.css') > -1 && idx.indexOf('65-home.css') < idx.indexOf('35-mobile.css'));
    assert.ok(idx.indexOf('views-home.js') > idx.indexOf('/admin/js/core.js'));
    assert.match(idx, /<a class="brand-mark" href="#\/home"/);
    for (const [name, max] of [['day', 250000], ['night', 250000], ['day-mobile', 180000], ['night-mobile', 180000]]) {
      assert.ok(fs.statSync(path.join(root, `public/images/home-${name}.webp`)).size < max, name);
    }
  });
});
