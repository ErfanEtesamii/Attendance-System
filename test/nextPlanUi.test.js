// D1 (فاز ۱۳): صفحه‌ی «برنامه هفته بعد» در پنل — DOM ساختگی با vm (الگوی disputePanelUi) + بررسی ایستای اتصال‌ها. مرورگر واقعی اجرا نمی‌شود.
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8').replace(/\r\n/g, '\n');
const esc = (v) => String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const makeEl = (extra = {}) => {
  const listeners = {};
  return { dataset: {}, value: '', checked: false, disabled: false, innerHTML: '', children: [], listeners,
    addEventListener(ev, fn) { (listeners[ev] = listeners[ev] || []).push(fn); },
    appendChild(c) { this.children.push(c); return c; },
    replaceChildren(...cs) { this.children = cs; },
    fire(ev) { (listeners[ev] || []).forEach((fn) => fn({ target: this })); }, ...extra };
};
const makePage = ({ single = {}, multi = {} } = {}) => ({ querySelector: (s) => single[s] || null, querySelectorAll: (s) => multi[s] || [] });

const EMPLOYEES = [
  { id: 7, fullName: 'الف <img src=x onerror=alert(1)>', department: 'فروش', role: 'employee', planStatus: 'submitted', taskCount: 3, needsAttention: false },
  { id: 8, fullName: 'ب', department: null, role: 'employee', planStatus: 'draft', taskCount: 1, needsAttention: true },
  { id: 9, fullName: 'ج', department: 'انبار', role: 'employee', planStatus: 'none', taskCount: 0, needsAttention: true },
];
const OV = (o = {}) => ({ ok: true, weekStart: '2026-09-26', weekEnd: '2026-10-02', jalaliStart: '۱۴۰۵/۰۷/۰۴', jalaliEnd: '۱۴۰۵/۰۷/۱۰', isNextWeek: true, minTasks: 1, employees: EMPLOYEES, ...o });
const PLAN = (o = {}) => ({
  ok: true, employee: { id: 7, fullName: 'الف', managerId: 2 }, weekStart: '2026-09-26',
  plan: { id: 5, status: 'submitted', editable: true, lockReason: null, ...(o.plan || {}) },
  days: [{ date: '2026-09-26', schedule: { shift: { id: 1, name: 'عصر' }, start: '15:30', end: '21:00' }, tasks: [] }],
  anyDay: [], ...o.rest,
});

const WEEK = (o = {}) => ({ ok: true, user: { id: 7, fullName: 'الف' }, week: { start: '2026-09-26' }, days: [], ...o });

function setup({ ov = OV(), plan = PLAN(), week = WEEK(), planError = null, ovError = null, perms = ['team.week_view', 'plan.edit_team'] } = {}) {
  const gos = []; const urls = []; const printed = []; const boards = []; const posts = [];
  let refreshes = 0;
  const AP = {
    views: {}, nav: [], state: { me: { id: 1, role: 'admin' } },
    can: (...p) => p.every((x) => perms.includes(x)),
    esc, icon: () => '',
    avatar: (n) => `<span class="avatar">${esc(n)}</span>`,
    badge: (cls, text) => `<span class="badge ${esc(cls)}">${esc(text)}</span>`,
    ROLE: { admin: 'ادمین', manager: 'سرپرست', employee: 'کارمند', hr: 'منابع انسانی' },
    glance: Object.assign((o) => `<section class="card pfx"><h2>${esc(o && o.hero && o.hero.title)}</h2><p>${(o && o.hero && o.hero.metaHtml) || ''}</p>${(o && o.hero && o.hero.actionsHtml) || ''}<pre class="g">${JSON.stringify((o && o.groups) || [])}</pre></section>`, { mount: () => {} }), // glance.js جداگانه تست می‌شود
    weekUi: { mountBoard: (host, r, opts) => boards.push({ host, r, opts }) },
    $: (sel, r) => (r && r.querySelector ? r.querySelector(sel) : null),
    $$: (sel, r) => (r && r.querySelectorAll ? Array.from(r.querySelectorAll(sel)) : []),
    view(id, def) { AP.views[id] = def; if (def.nav) AP.nav.push({ id, ...def.nav }); },
    go: (id, p) => gos.push([id, p]),
    refresh: () => { refreshes += 1; },
    toast: () => {},
    api: async (url, o) => {
      urls.push(url);
      if (o && o.method === 'POST') { posts.push([url, o.body]); return { ok: true, notified: true }; }
      if (url.startsWith('/admin/plan-overview')) { if (ovError) throw ovError; return ov; }
      if (/^\/admin\/users\/\d+\/week/.test(url)) { if (planError) throw planError; return week; }
      if (/^\/admin\/users\/\d+\/plan/.test(url)) { if (planError) throw planError; return typeof plan === 'function' ? plan(url) : plan; }
      throw new Error(`مسیر پیش‌بینی‌نشده: ${url}`);
    },
  };
  const window = { AP, print: () => printed.push(1), addEventListener() {}, removeEventListener() {} };
  vm.runInNewContext(read('public-admin/js/views-nextplan.js'), { window, encodeURIComponent, Date, Number, String, Array, Object, JSON, Promise }, { filename: 'views-nextplan.js' });
  return { AP, def: AP.views.nextplan, gos, urls, printed, boards, posts, refreshes: () => refreshes, ui: AP.nextPlan.ui };
}
const err = (status, message) => Object.assign(new Error(message), { status });

describe('ثبت صفحه و منو', () => {
  test('منوی «برنامه هفته بعد»، مجوز team.week_view', () => {
    const { def, AP } = setup();
    assert.equal(def.perm, 'team.week_view');
    assert.deepEqual(AP.nav[0], { id: 'nextplan', icon: 'attendance', label: 'برنامه هفته بعد', group: 'کارمندان و تردد' });
  });
});

describe('کارت هیرو و انتخاب کارمند (لیست کشویی)', () => {
  test('هیرو: شمار ثبت‌شده/پیش‌نویس/ثبت‌نشده/نیازمند توجه + گروه خلاصه‌ی کارمند انتخاب‌شده', async () => {
    const t = setup();
    const { html } = await t.def.render('7');
    const groups = JSON.parse(html.match(/<pre class="g">(.*?)<\/pre>/)[1].replace(/&quot;/g, '"'));
    assert.equal(groups.length, 2);
    assert.deepEqual(groups[0].tiles.map((x) => x.label), ['کارمند فعال', 'ثبت‌شده', 'پیش‌نویس', 'ثبت نشده']);
    assert.deepEqual(groups[0].tiles.map((x) => x.valueHtml.replace(/<[^>]+>/g, '')), ['۳', '۱', '۱', '۱']);
    assert.equal(groups[1].tiles[0].valueHtml.replace(/<[^>]+>/g, ''), '۲'); // ب و ج نیازمند توجه
    const withSummary = setup({ plan: PLAN({ rest: { summary: { workingDays: 5, plannedHours: 40, tasks: { total: 9, urgent: 1 } } } }) });
    const g2 = JSON.parse((await withSummary.def.render('7')).html.match(/<pre class="g">(.*?)<\/pre>/)[1].replace(/&quot;/g, '"'));
    assert.equal(g2.length, 3);
    assert.equal(g2[2].tiles[0].valueHtml.replace(/<[^>]+>/g, ''), '۹');
  });

  test('لیست کشویی: همه‌ی کارمندانِ پاسخ سرور در optgroup وضعیت؛ نام مخرب escape؛ ⚠ برای نیازمند توجه؛ انتخاب‌شده selected', async () => {
    const t = setup();
    const { html } = await t.def.render('7');
    assert.doesNotMatch(html, /<img/);
    assert.match(html, /الف &lt;img src=x onerror=alert\(1\)&gt;/);
    assert.equal((html.match(/<option value="\d+"/g) || []).length, 3);
    assert.match(html, /<option value="7" selected>/);
    for (const label of ['ثبت‌شده (۱)', 'پیش‌نویس (۱)', 'ثبت نشده (۱)']) assert.ok(html.includes(label), label);
    assert.equal((html.match(/⚠/g) || []).length, 2); // ب و ج
    assert.ok(html.indexOf('ثبت نشده (۱)') < html.indexOf('ثبت‌شده (۱)'), 'ثبت‌نشده‌ها اول');
    assert.match(html, /انتخاب کارمند \(۳ نفر\)/);
  });

  test('تغییر لیست کشویی ⇒ AP.go(nextplan, id)؛ انتخاب بین رفرش‌ها حفظ می‌شود', async () => {
    const t = setup();
    const { mount } = await t.def.render('8');
    const sel = makeEl({ value: '9' });
    mount(makePage({ single: { '#np-select': sel } }));
    sel.fire('change');
    assert.deepEqual(t.gos, [['nextplan', '9']]);
    t.urls.length = 0;
    const again = await t.def.render(null); // بدون پارامتر مسیر ⇒ همان کارمند قبلی
    assert.ok(t.urls.some((u) => u.startsWith('/admin/users/8/plan')));
    assert.match(again.html, /<option value="8" selected>/);
  });

  test('اولین ورود: اولین کارمندِ نیازمند توجه خودکار باز می‌شود؛ هم تابلو (week) و هم وضعیت برنامه (plan) با هفته‌ی سرور خوانده می‌شود', async () => {
    const t = setup();
    const { html } = await t.def.render(null);
    assert.doesNotMatch(html, /یک کارمند را از فهرست انتخاب کنید/);
    assert.match(html, /<option value="8" selected>/);
    assert.deepEqual(t.urls, ['/admin/plan-overview', '/admin/users/8/week?start=2026-09-26', '/admin/users/8/plan?start=2026-09-26']);
  });

  test('فهرست خالی: پیام راهنما و هیچ درخواست برنامه‌ای نمی‌رود', async () => {
    const t = setup({ ov: OV({ employees: [] }) });
    const { html } = await t.def.render(null);
    assert.match(html, /یک کارمند را از فهرست انتخاب کنید/);
    assert.deepEqual(t.urls, ['/admin/plan-overview']);
  });
});

describe('اطلاعات کارمند، حالت‌ها و تابلو', () => {
  test('نشان‌ها: شیفت مؤثر، وضعیت برنامه؛ فقط‌خواندنی فقط با دلیل قفل (نشان «قابل ویرایش» نیست)', async () => {
    let t = setup();
    let { html } = await t.def.render('7');
    assert.match(html, /شیفت مؤثر: <b>عصر \(<bdi dir="ltr">15:30–21:00<\/bdi>\)<\/b>/);
    assert.doesNotMatch(html, /قابل ویرایش|تنظیم‌شده توسط سرپرست/); // نشان‌های اضافی حذف شده‌اند
    assert.match(html, /np-wr-date">۱۴۰۵\/۰۷\/۰۴<\/b><span class="np-wr-sep">تا<\/span><b class="np-wr-date">۱۴۰۵\/۰۷\/۱۰<\/b><span class="np-wr-tag">هفته‌ی بعد<\/span>/);
    for (const [plan, text] of [
      [{ editable: false, lockReason: 'week_started' }, 'فقط‌خواندنی (هفته شروع شده)'],
      [{ editable: false, lockReason: 'month_closed' }, 'فقط‌خواندنی (ماه بسته)'],
      [{ editable: false, lockReason: null }, 'فقط‌خواندنی (بدون مجوز ویرایش)'], // hr
    ]) {
      t = setup({ plan: PLAN({ plan }) });
      ({ html } = await t.def.render('7'));
      assert.ok(html.includes(text), text);
    }
  });

  test('بدون شیفت: «بدون شیفت اختصاصی»', async () => {
    const t = setup({ plan: PLAN({ rest: { days: [{ date: 'x', schedule: { shift: null }, tasks: [] }] } }) });
    assert.match((await t.def.render('7')).html, /بدون شیفت اختصاصی/);
  });

  test('حالت خالی: «برنامه‌ای ثبت نشده» + پیشنهاد افزودن فقط وقتی مجوز ویرایش هست', async () => {
    let t = setup({ plan: PLAN({ plan: { id: null, status: 'draft', editable: true } }) });
    let { html } = await t.def.render('7');
    assert.match(html, /برای این هفته برنامه‌ای ثبت نشده است\./);
    assert.match(html, /می‌توانید برای این کارمند تسک اضافه کنید/);
    t = setup({ plan: PLAN({ plan: { id: null, status: 'draft', editable: false } }) });
    ({ html } = await t.def.render('7'));
    assert.match(html, /برنامه‌ای ثبت نشده است\./);
    assert.doesNotMatch(html, /تسک اضافه کنید/);
  });

  test('خطا: ۴۰۳ ⇒ «دسترسی غیرمجاز» (لیست می‌ماند)؛ خطای دیگر ⇒ پیام + «تلاش دوباره»؛ خطای فهرست ⇒ پرتاب برای صفحه‌ی خطای روتر', async () => {
    let t = setup({ planError: err(403, 'این کارمند خارج از دامنه‌ی دسترسی شماست.') });
    let { html } = await t.def.render('7');
    assert.match(html, /role="alert"/);
    assert.match(html, /دسترسی غیرمجاز: این کارمند خارج از دامنه‌ی دسترسی شماست\./);
    assert.match(html, /id="np-select"/);

    t = setup({ planError: err(500, 'خطای سرور') });
    const r = await t.def.render('7');
    assert.match(r.html, /خطای سرور/);
    assert.match(r.html, /id="np-retry"/);
    const retry = makeEl();
    r.mount(makePage({ single: { '#np-retry': retry } }));
    retry.fire('click');
    assert.equal(t.refreshes(), 1);

    t = setup({ ovError: err(500, 'فهرست در دسترس نیست') });
    await assert.rejects(() => t.def.render('7'), /فهرست در دسترس نیست/);
  });

  test('mount: تابلوی مشترک «روزهای هفته» (AP.weekUi.mountBoard) با مدل /week و refresh؛ چاپ ⇒ window.print؛ میان‌بر نمای هفتگی F2', async () => {
    const week = WEEK();
    const t = setup({ week });
    const { mount } = await t.def.render('7');
    const host = makeEl(); const print = makeEl(); const weekly = makeEl({ dataset: { goWeekly: '7' } });
    mount(makePage({ single: { '#np-board': host, '[data-print]': print, '[data-go-weekly]': weekly } }));
    assert.equal(t.boards.length, 1);
    assert.equal(t.boards[0].host, host);
    assert.equal(t.boards[0].r, week);
    t.boards[0].opts.refresh(); assert.equal(t.refreshes(), 1);
    print.fire('click'); assert.equal(t.printed.length, 1);
    weekly.fire('click'); assert.deepEqual(t.gos, [['weekly', '7']]);
  });

  test('تغییر اطلاع‌داده‌نشده: نوار + «📣 اطلاع به کارمند» ⇒ POST notify و رفرش؛ بدون مجوز ویرایش نوار نیست', async () => {
    const plan = PLAN({ plan: { unnotifiedChanges: 2 } });
    const t = setup({ plan });
    const { html, mount } = await t.def.render('7');
    assert.match(html, /۲ تغییر هنوز به کارمند اطلاع داده نشده است/);
    const nb = makeEl();
    mount(makePage({ single: { '#np-notify': nb } }));
    nb.fire('click');
    await new Promise((r) => setImmediate(r));
    assert.equal(JSON.stringify(t.posts), JSON.stringify([['/admin/users/7/plan/notify', { weekStart: '2026-09-26' }]]));
    assert.equal(t.refreshes(), 1);
    const ro = setup({ plan, perms: ['team.week_view'] });
    assert.doesNotMatch((await ro.def.render('7')).html, /اطلاع به کارمند/);
  });
});

describe('ترک صفحه', () => {
  test('با تغییر اطلاع‌داده‌نشده: onLeave یادآوری توست می‌دهد؛ بدون مجوز ویرایش onLeave ست نمی‌شود', async () => {
    const toasts = [];
    const t = setup({ plan: PLAN({ plan: { unnotifiedChanges: 2 } }) });
    t.AP.toast = (m, isErr) => toasts.push([m, !!isErr]);
    const { mount } = await t.def.render('7');
    mount(makePage({}));
    t.AP.onLeave();
    assert.equal(JSON.stringify(toasts), JSON.stringify([['۲ تغییر هنوز به کارمند اطلاع داده نشده است.', true]]));
    const ro = setup({ plan: PLAN({ plan: { unnotifiedChanges: 2 } }), perms: ['team.week_view'] });
    (await ro.def.render('7')).mount(makePage({}));
    assert.equal(ro.AP.onLeave, undefined);
  });
});

describe('ناوبری هفته', () => {
  test('قبل/بعدتر از weekStart پاسخ سرور؛ «هفته‌ی بعد» به پیش‌فرض برمی‌گردد و در هفته‌ی بعد غیرفعال است', async () => {
    const t = setup({ ov: OV({ weekStart: '2026-09-26', isNextWeek: false }) });
    const { html, mount } = await t.def.render('7');
    assert.match(html, /data-week-nav="2026-09-19"/);
    assert.match(html, /data-week-nav="2026-10-03"/);
    assert.doesNotMatch(html, /data-week-nav="" disabled/);
    const next = setup(); // isNextWeek = true
    assert.match((await next.def.render('7')).html, /data-week-nav="" disabled/);

    const prev = makeEl({ dataset: { weekNav: '2026-09-19' } }); const jump = makeEl({ dataset: { weekNav: '' } });
    mount(makePage({ multi: { '[data-week-nav]': [prev, jump] } }));
    prev.fire('click');
    assert.equal(t.ui.start, '2026-09-19'); assert.equal(t.refreshes(), 1);
    jump.fire('click');
    assert.equal(t.ui.start, ''); assert.equal(t.refreshes(), 2);
  });

  test('هفته‌ی انتخاب‌شده به overview می‌رود و بین رفرش‌ها می‌ماند؛ دکمه‌ی غیرفعال کار نمی‌کند', async () => {
    const t = setup();
    t.ui.start = '2026-09-19';
    await t.def.render('7');
    assert.ok(t.urls.includes('/admin/plan-overview?start=2026-09-19'));
    assert.ok(t.urls.includes('/admin/users/7/week?start=2026-09-26'));
    assert.ok(t.urls.includes('/admin/users/7/plan?start=2026-09-26'));
    const { mount } = await t.def.render('7');
    const dis = makeEl({ dataset: { weekNav: '' }, disabled: true });
    mount(makePage({ multi: { '[data-week-nav]': [dis] } }));
    dis.fire('click');
    assert.equal(t.refreshes(), 0);
  });
});

describe('اتصال‌ها (ایستا)', () => {
  test('index.html: اسکریپت صفحه بعد از notebook.js و views-weekly.js؛ میان‌بر دوطرفه با F2', () => {
    const idx = read('public-admin/index.html');
    assert.ok(idx.indexOf('/admin/js/notebook.js') < idx.indexOf('/admin/js/views-nextplan.js'));
    assert.ok(idx.indexOf('/admin/js/views-weekly.js') < idx.indexOf('/admin/js/views-nextplan.js'));
    const weekly = read('public-admin/js/views-weekly.js');
    assert.match(weekly, /data-go="nextplan"/);
    assert.match(weekly, /AP\.can\('team\.week_view'\)/);
    assert.match(read('public-admin/js/views-nextplan.js'), /AP\.go\('weekly'/);
  });

  test('skeleton «notebook» امن است (بدون style/on*)؛ چاپ: ستون کارمندان پنهان، هر دو صفحه‌ی دفترچه، فنر/سایه حذف', () => {
    const S = require('../public/js/states.js');
    const h = S.skeletonHtml('notebook');
    assert.match(h, /role="status" aria-busy="true"/);
    assert.doesNotMatch(h, /<[^>]*\s(on[a-z]+|style)\s*=|<script/i);
    assert.match(h, /class="nb-spread"/);

    const page = read('public-admin/css/style.css');
    assert.match(page, /@media print \{\s*\.np-side \{ display: none !important; \}/);
    const nb = read('public-admin/css/notebook.css');
    const printCss = nb.slice(nb.indexOf('@media print'));
    assert.match(printCss, /\.nb \.nb-spread > \.nb-page \{ display: flex !important;/);
    const hide = printCss.match(/([^{}]*)\{ display: none !important; \}/g).join(' ');
    for (const c of ['nb-spring', 'nb-pager', 'nb-card__toggle', 'nb-task__actions', 'nb-task__handle', 'nb-edit-slot', 'nb-routine-add']) assert.match(hide, new RegExp(`\\.nb \\.${c}\\b`), `چاپ: ${c} باید پنهان شود`);
    assert.match(printCss, /box-shadow: none/);
  });

  test('چاپ همیشه روشن: توکن‌های @media print دقیقاً همان توکن‌های تم روشن‌اند (حتی اگر تم تیره باشد)', () => {
    const nb = read('public-admin/css/notebook.css');
    const vars = (b) => Object.fromEntries([...b.matchAll(/(--nb-[\w-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
    const light = nb.match(/:root\[data-theme="light"\] \.nb \{([\s\S]*?)\n\}/)[1];
    const print = nb.slice(nb.indexOf('@media print')).match(/:root\[data-theme="light"\] \.nb \{([\s\S]*?)\n  \}/)[1];
    assert.deepEqual(vars(print), vars(light));
  });
});
