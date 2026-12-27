// منطق سمت کلاینت Telegram Mini App (فاز ۴).
// بدون فریم‌ورک/بیلد؛ فقط Vanilla JS + fetch، طبق تصمیم سادگی پروژه.

(function () {
  'use strict';

  const bale = window.Bale ? window.Bale.WebApp : null;
  const tg = !bale && window.Telegram ? window.Telegram.WebApp : null;
  const TGI = window.MiniAppTelegram && window.MiniAppTelegram.create
    ? window.MiniAppTelegram.create(tg, document)
    : {
        init() {}, impact() {}, notify() {}, setBackHandler() {},
        ask(_message, fallback) { return Promise.resolve(fallback ? fallback() : false); },
      };
  TGI.init();
  if (tg) {
    // رنگ نوار بالا/پایین را theme.js با تم روشن/تیره هماهنگ می‌کند (S5-8a)؛ اینجا فقط اگر theme.js بارگذاری نشده بود
    if (window.Theme && window.Theme.apply) window.Theme.apply();
    else {
      try {
        tg.setHeaderColor('#f4f3fb');
        tg.setBackgroundColor('#f4f3fb');
        if (tg.setBottomBarColor) tg.setBottomBarColor('#f4f3fb');
      } catch (_) { /* نسخه‌های قدیمی تلگرام */ }
    }
  }

  // initData خام (امضاشده توسط تلگرام) - همین رشته مستقیم برای سرور فرستاده می‌شود
  // تا سرور خودش اعتبارش را تأیید کند؛ کلاینت هیچ داده‌ی هویتی را «ادعا» نمی‌کند.
  // telegram-web-app.js داخل بله هم window.Telegram می‌سازد؛ به همین دلیل بالاتر، در صورت وجود window.Bale
  // اصلاً tg ست نمی‌شود تا اشتباهی مسیر احراز هویت تلگرام انتخاب نشود.
  const tgInitData = tg ? tg.initData : '';
  const baleInitData = bale ? (bale.initData || '') : '';
  const initData = tgInitData || baleInitData || '';
  const escapeHtml = window.SafeHtml ? window.SafeHtml.esc : (value) => String(value == null ? '' : value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // محیط‌های قدیمی/تست ممکن است URLSearchParams یا location کامل نداشته باشند.
  // در مرورگرهای واقعی مسیر استاندارد URLSearchParams استفاده می‌شود.
  const locationSearch = window.location && typeof window.location.search === 'string' ? window.location.search : '';
  const baleLinkToken = typeof URLSearchParams === 'function'
    ? new URLSearchParams(locationSearch).get('bale_token')
    : ((locationSearch.match(/[?&]bale_token=([^&]*)/) || [])[1] || null);
  let baleSession = (() => { try { return window.sessionStorage.getItem('bale_miniapp_session') || ''; } catch (_) { return ''; } })();
  const initDataUnsafe = baleInitData ? bale.initDataUnsafe : (tg ? tg.initDataUnsafe : (bale ? bale.initDataUnsafe : {}));
  try { if (bale && typeof bale.ready === 'function') bale.ready(); } catch (_) { /* SDK اختیاری است */ }

  const state = {
    me: null,
    today: null,
    timerInterval: null,
    network: null,
    currentView: 'today',
  };

  if (document && typeof document.addEventListener === 'function') {
    document.addEventListener('click', (event) => {
      if (event.target && event.target.closest && event.target.closest('button, [role="button"]')) TGI.impact('light');
    }, true);
  }

  // حالت دورکاری (R4): active = نمای دورکاری باز است؛ accepted = کاربر در همین نشست دیالوگ را «تأیید» کرده
  const remoteUi = { active: false, accepted: false, dialog: null, today: null, busy: false };
  // ثبت با لوکیشن: accepted = در همین نشست با لوکیشن تأیید شده؛ failure = دلیل آخرین تازه‌سازی ناموفق
  const locationUi = { accepted: false, busy: false, failure: null };

  // ---------- شناسه‌ی دستگاه (S2-3) ----------
  // یک شناسه‌ی تصادفی پایدار برای همین مرورگر/نصب تلگرام که فقط همراه ورود/خروج فرستاده می‌شود.
  // فقط یک «نشانه» برای بررسی‌های بعدی است (قابل جعل) و هرگز روی مجاز بودن ثبت تردد اثر ندارد؛
  // هر خطایی در ساخت/خواندن آن نادیده گرفته می‌شود و ورود/خروج بدون آن هم ثبت می‌شود.
  // ترتیب: localStorage اولویت دارد؛ اگر تلگرام CloudStorage داشت، پشتیبان آن است (وقتی localStorage خالی شد برمی‌گردد).
  const DEVICE_KEY = 'attendance_device_id';
  const DEVICE_ID_RE = /^[A-Za-z0-9_-]{16,64}$/;
  const CLOUD_TIMEOUT_MS = 1500;
  let deviceIdPromise = null;

  function newDeviceId() {
    try {
      if (window.crypto && typeof window.crypto.randomUUID === 'function') return window.crypto.randomUUID();
      if (window.crypto && window.crypto.getRandomValues) {
        const bytes = new Uint8Array(16);
        window.crypto.getRandomValues(bytes);
        return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
      }
    } catch (_) { /* می‌رویم سراغ جایگزین */ }
    let out = '';
    while (out.length < 32) out += Math.floor(Math.random() * 16).toString(16);
    return out;
  }

  function readLocalDeviceId() {
    try {
      const v = window.localStorage.getItem(DEVICE_KEY);
      return v && DEVICE_ID_RE.test(v) ? v : null;
    } catch (_) { return null; }
  }

  function writeLocalDeviceId(id) {
    try { window.localStorage.setItem(DEVICE_KEY, id); } catch (_) { /* حالت خصوصی/محدود */ }
  }

  function cloudAvailable() {
    return !!(tg && tg.CloudStorage && (!tg.isVersionAtLeast || tg.isVersionAtLeast('6.9')));
  }

  // خواندن از CloudStorage تلگرام؛ در هر شکست/کندی null (بیشترین انتظار CLOUD_TIMEOUT_MS)
  function cloudGetDeviceId() {
    return new Promise((resolve) => {
      if (!cloudAvailable()) return resolve(null);
      const timer = setTimeout(() => resolve(null), CLOUD_TIMEOUT_MS);
      try {
        tg.CloudStorage.getItem(DEVICE_KEY, (err, value) => {
          clearTimeout(timer);
          resolve(!err && value && DEVICE_ID_RE.test(value) ? value : null);
        });
      } catch (_) { clearTimeout(timer); resolve(null); }
    });
  }

  function cloudSetDeviceId(id) {
    try { if (cloudAvailable()) tg.CloudStorage.setItem(DEVICE_KEY, id, () => {}); } catch (_) { /* مهم نیست */ }
  }

  async function resolveDeviceId() {
    let id = readLocalDeviceId();
    const cloudId = await cloudGetDeviceId();
    if (!id) id = cloudId || newDeviceId();
    writeLocalDeviceId(id);
    // فقط اگر ابر خالی بود می‌نویسیم؛ شناسه‌ی موجود در ابر (مثلاً از دستگاه دیگر) بازنویسی نمی‌شود
    if (!cloudId) cloudSetDeviceId(id);
    return id;
  }

  // یک‌بار در هر بار باز شدن صفحه محاسبه و cache می‌شود
  function getDeviceId() {
    if (!deviceIdPromise) deviceIdPromise = resolveDeviceId().catch(() => null);
    return deviceIdPromise;
  }

  // ---------- ابزار کمکی ----------

  function $(sel) { return document.querySelector(sel); }
  function $all(sel) { return Array.from(document.querySelectorAll(sel)); }
  function icon(name, { size = '', label = '' } = {}) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', `icon${size ? ` icon-${size}` : ''}`);
    if (label) { svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', label); }
    else svg.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('href', `/icons.svg#i-${name}`); svg.appendChild(use); return svg;
  }

  function showToast(msg, isErr) {
    const el = $('#toast');
    el.textContent = msg;
    el.classList.toggle('err', !!isErr);
    el.setAttribute('role', isErr ? 'alert' : 'status'); // خطا فوراً اعلام شود (S5-9c)
    el.classList.remove('hidden');
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => el.classList.add('hidden'), Math.min(8000, Math.max(2600, String(msg || '').length * 60)));
  }

  function showActionFeedback(message) {
    const card = $('#action-feedback');
    if (!card) return;
    const text = $('#action-feedback-text');
    if (text) text.textContent = message;
    card.classList.remove('hidden', 'is-visible');
    void card.offsetWidth;
    card.classList.add('is-visible');
    clearTimeout(showActionFeedback._t);
    showActionFeedback._t = setTimeout(() => card.classList.add('hidden'), 4200);
  }

  function arrangeToday() {
    const view = $('#view-today'); const actions = $('#today-actions'); const times = $('#today-times-card');
    if (!view || !actions || !times || typeof view.insertBefore !== 'function') return;
    const warnings = ['#late-limit-card', '#plan-gate-banner', '#report-banner', '#urgent-card', '#missing-checkout-card'];
    view.insertBefore(actions, view.querySelector('.earnings-card'));
    warnings.forEach((selector) => { const el = $(selector); if (el) view.insertBefore(el, times); });
    view.insertBefore(times, view.querySelector('.earnings-card'));
  }

  function initStickyStatus() {
    const source = $('#today-status-card'); const target = $('#sticky-status'); if (!source || !target || !window.IntersectionObserver) return;
    const update = () => { const label = $('#status-label'); const timer = $('#timer'); target.textContent = `${label ? label.textContent : 'وضعیت'} · ${timer ? timer.textContent : ''}`; };
    new MutationObserver(update).observe(source, { childList: true, subtree: true, characterData: true }); update();
    new IntersectionObserver(([entry]) => target.classList.toggle('hidden', entry.isIntersecting || state.currentView !== 'today'), { threshold: .1 }).observe(source); // فقط در نمای «امروز» (در نماهای دیگر کارت وضعیت پنهان است و نوار روی محتوا می‌افتاد)
  }

  function applyAccessibility() {
    try {
      document.documentElement.setAttribute('data-text-size', localStorage.getItem('textSize') || 'normal');
      document.documentElement.setAttribute('data-contrast', localStorage.getItem('contrast') || 'normal');
    } catch (_) {}
  }
  function initAppearance() {
    const sheet = $('#appearance-sheet'); const toggle = $('[data-theme-toggle]'); if (!sheet || !toggle) return;
    const close = () => sheet.classList.add('hidden');
    $('#appearance-close').addEventListener('click', close); sheet.addEventListener('click', (event) => { if (event.target === sheet) close(); });
    $('#appearance-theme').addEventListener('change', (event) => { if (window.Theme) window.Theme.set(event.target.value); });
    $('#appearance-text').addEventListener('change', (event) => { try { localStorage.setItem('textSize', event.target.value); } catch (_) {} applyAccessibility(); });
    $('#appearance-contrast').addEventListener('change', (event) => { try { localStorage.setItem('contrast', event.target.checked ? 'high' : 'normal'); } catch (_) {} applyAccessibility(); });
  }
  function initSeasonalBanner() {
    let type = 'off'; try { type = localStorage.getItem('seasonalTheme') || 'off'; } catch (_) {}
    const labels = { nowruz: 'نوروزتان پیروز باد', yalda: 'شب یلدایتان روشن', ramadan: 'ماه رمضان مبارک', custom: 'پیام مناسبتی' }; const box = $('#seasonal-banner');
    let closed = false; try { closed = localStorage.getItem(`seasonalClosed:${type}`) === '1'; } catch (_) {} if (!box || !labels[type] || closed) return; $('#seasonal-text').textContent = labels[type]; box.classList.remove('hidden');
    $('#seasonal-close').addEventListener('click', () => { try { localStorage.setItem(`seasonalClosed:${type}`, '1'); } catch (_) {} box.classList.add('hidden'); });
  }

  // ---------- حالت‌های UI (S5-9c): skeleton، خالی، خطا با «تلاش دوباره»، دکمه‌ی در حال ارسال ----------
  const U = window.UiStates;
  function renderLoading(el, kind) {
    el.setAttribute('aria-busy', 'true');
    el.innerHTML = U ? U.skeletonHtml(kind, { rows: 4 }) : '<div class="list-item">در حال بارگذاری…</div>';
  }
  function renderEmpty(el, message) {
    el.removeAttribute('aria-busy');
    el.innerHTML = U ? U.emptyHtml(message, { hint: 'وقتی چیزی ثبت شود، همین‌جا نمایش داده می‌شود.' }) : `<div class="list-item">${message}</div>`;
  }
  function renderError(el, err, retry, retryId) {
    el.removeAttribute('aria-busy');
    el.innerHTML = U ? U.errorHtml(err.message, { retryId }) : '<div class="list-item"></div>';
    if (!U) { if (el.firstChild) el.firstChild.textContent = err.message; return; }
    const b = el.querySelector('#' + retryId);
    if (b) b.addEventListener('click', retry);
  }
  // دکمه را تا پایان درخواست غیرفعال می‌کند (جلوگیری از ارسال دوباره)
  async function withBusy(btn, fn) {
    if (btn) { btn.disabled = true; btn.setAttribute('aria-busy', 'true'); }
    try { const result = await fn(); if (btn) { btn.classList.add('success-pop'); setTimeout(() => btn.classList.remove('success-pop'), 650); } return result; } finally { if (btn) { btn.disabled = false; btn.removeAttribute('aria-busy'); } }
  }

  // هدرهای هویت برای همه‌ی fetchها (تلگرام، initData بله یا نشست لینک یک‌بارمصرف بله)
  function authHeaders() {
    return {
      'X-Telegram-Init-Data': initData,
      ...(baleInitData ? { 'X-Bale-Init-Data': baleInitData } : {}),
      ...(baleSession ? { 'X-MiniApp-Session': baleSession } : {}),
    };
  }

  async function api(path, options = {}) {
    const method = options.method || 'GET';
    const retries = method === 'GET' ? 2 : 0;
    for (let attempt = 0; ; attempt += 1) try {
      const controller = typeof AbortController === 'function' ? new AbortController() : null;
      const timer = controller ? setTimeout(() => controller.abort(), Number(options.timeoutMs) || 15000) : null;
      let res;
      try {
        res = await fetch('/api/miniapp' + path, {
      method: options.method || 'GET',
      headers: {
        'Content-Type': 'application/json',
        ...authHeaders(),
      },
        body: options.body ? JSON.stringify(options.body) : undefined, signal: controller ? controller.signal : undefined,
      });
      } finally { if (timer) clearTimeout(timer); }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      if ((options.method || 'GET') !== 'GET') TGI.notify(res.status === 409 ? 'warning' : 'error');
      // مجوز لوکیشن منقضی شده و کاربر قبلاً در همین نشست لوکیشن را پذیرفته ⇒ یک‌بار موقعیت تازه می‌گیریم و همان درخواست را تکرار می‌کنیم
      if (data.code === 'OUT_OF_NETWORK' && locationUi.accepted && !options.locationRetried && OUT_OF_NETWORK_PATHS.includes(path)) {
        const check = await verifyLocation();
        if (check.ok) return api(path, { ...options, locationRetried: true });
        locationUi.failure = check;
      }
      const err = new Error(data.error || 'خطای ناشناخته');
      err.status = res.status;
      err.data = data;
      throw err;
    }
      if (method !== 'GET') TGI.notify('success');
      return data;
    } catch (cause) {
      const timeout = cause && cause.name === 'AbortError';
      // فقط خطای شبکه/تایم‌اوت تکرار می‌شود؛ پاسخ خطای سرور (۴xx/۵xx) هرگز دوباره پرسیده نمی‌شود
      if (attempt < retries && !(cause && cause.status)) { await new Promise((resolve) => setTimeout(resolve, attempt ? 3000 : 1000)); continue; }
      if (timeout) { const err = new Error('اتصال ضعیف است. دوباره تلاش کنید.'); err.code = 'TIMEOUT'; throw err; }
      throw cause;
    }
  }

  function setOffline(offline) {
    const bar = $('#offline-bar'); if (bar) bar.classList.toggle('hidden', !offline);
    $all('#today-actions button, #remote-actions button').forEach((button) => { button.setAttribute('aria-disabled', String(offline)); });
  }
  // محیط‌های embed/test ممکن است رویدادهای پنجره را پیاده‌سازی نکرده باشند.
  if (typeof window.addEventListener === 'function') {
    window.addEventListener('offline', () => setOffline(true));
    window.addEventListener('online', () => { setOffline(false); loadToday().catch(() => {}); });
  }
  setOffline(typeof navigator !== 'undefined' && navigator.onLine === false);

  async function authenticateBaleMiniApp() {
    if (!baleLinkToken) return false;
    const res = await fetch('/api/miniapp/auth/bale', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: baleLinkToken }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.session) throw new Error(data.error || 'ورود به مینی‌اپ بله ناموفق بود.');
    baleSession = data.session;
    try { window.sessionStorage.setItem('bale_miniapp_session', baleSession); } catch (_) { /* نشست همان تب همچنان کار می‌کند */ }
    history.replaceState(null, '', window.location.pathname + window.location.hash);
    return true;
  }

  // «۱ ساعت و ۱۰ دقیقه» / «۲۵ دقیقه» (بدون «۰ ساعت»)
  function fmtDurationCompact(totalMinutes) {
    const abs = Math.max(0, Math.round(totalMinutes));
    const h = Math.floor(abs / 60);
    const m = abs % 60;
    const fa = (n) => n.toLocaleString('en-US');
    if (h > 0 && m > 0) return `${fa(h)} ساعت و ${fa(m)} دقیقه`;
    if (h > 0) return `${fa(h)} ساعت`;
    return `${fa(m)} دقیقه`;
  }

  // سلول «استراحت» کارت امروز: دو خط جدا (کوتاه / ناهار)؛ خطِ بدون مقدار نمایش داده نمی‌شود؛ هیچ‌کدام ⇒ «—». فقط با textContent
  function renderBreakBreakdown(el, totals) {
    if (!el) return;
    el.textContent = '';
    const rows = [['کوتاه', totals.short], ['ناهار', totals.lunch]].filter(([, v]) => v > 0);
    if (!rows.length) { el.textContent = '—'; return; }
    rows.forEach(([label, minutes]) => {
      const line = document.createElement('span');
      line.className = 'break-split-line';
      const name = document.createElement('span');
      name.className = 'break-split-label';
      name.textContent = label;
      const val = document.createElement('span');
      val.textContent = fmtDurationCompact(minutes);
      line.append(name, val);
      el.appendChild(line);
    });
  }
  function fmtDuration(totalMinutes) {
    if (totalMinutes == null) return '—';
    const sign = totalMinutes < 0 ? '-' : '';
    const abs = Math.abs(Math.round(totalMinutes));
    const h = Math.floor(abs / 60);
    const m = abs % 60;
    return `${sign}${h} ساعت و ${m} دقیقه`;
  }

  function fmtClock(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false });
  }

  // ---------- تاریخ شمسی (S3-11d) ----------
  // jalali.js/datepicker.js همان فایل‌های پنل‌اند (/admin/js). اگر بارگذاری نشدند، نمایش به ICU برمی‌گردد
  // و ورودی تاریخ همان input بومی (میلادی) می‌ماند؛ هیچ‌کدام مانع کار برنامه نمی‌شود.
  const J = window.Jalali || null;
  const DP = window.JalaliDatepicker || null;
  const pad2 = (n) => String(n).padStart(2, '0');

  // «YYYY-MM-DD» (یا YYYY-MM-DD HH:MM:SS دیتابیس) ⇒ همان بخش تاریخ؛ نامعتبر ⇒ null
  function isoPart(v) {
    const m = /^(\d{4}-\d{2}-\d{2})/.exec(String(v == null ? '' : v));
    return m ? m[1] : null;
  }

  // تاریخ میلادی ISO رکورد ⇒ «۱۵ مهر ۱۴۰۵». عمداً از new Date(iso) استفاده نمی‌کند (UTC نیمه‌شب در منطقه‌های منفی روز قبل می‌شد).
  function fmtDate(dateStr) {
    if (!dateStr) return '—';
    const iso = isoPart(dateStr);
    if (!iso) return String(dateStr);
    if (J) {
      try {
        const out = J.formatIso(iso, { long: true });
        if (out) return out;
      } catch (_) { /* خارج از بازه‌ی پشتیبانی ⇒ جایگزین */ }
    }
    try {
      return new Date(`${iso}T12:00:00`).toLocaleDateString('fa-IR-u-ca-persian', { year: 'numeric', month: 'long', day: 'numeric' });
    } catch (_) {
      return iso;
    }
  }

  // «امروز» به وقت دستگاه (همان مبنای «امروز»ِ datepicker) ⇒ «چهارشنبه ۱۵ مهر»؛ بدون سال چون جا کم است
  function fmtTodayShort() {
    const d = new Date();
    const iso = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
    if (J) {
      try {
        const j = J.isoToJalali(iso);
        return `${J.weekdayName(iso)} ${J.toFaDigits(j.jd)} ${J.MONTH_NAMES[j.jm - 1]}`;
      } catch (_) { /* جایگزین */ }
    }
    return d.toLocaleDateString('fa-IR-u-ca-persian', { weekday: 'long', month: 'long', day: 'numeric' });
  }

  const STATUS_LABELS = {
    normal: 'عادی', late: 'تأخیر', incomplete: 'ناقص', leave: 'مرخصی', holiday: 'تعطیل',
  };
  const LEAVE_STATUS_LABELS = { pending: 'در انتظار', approved: 'تأیید شده', rejected: 'رد شده' };

  // ---------- ناوبری ----------

  function switchView(name) {
    // R4: در حالت دورکاری فقط نماهای بی‌خطر؛ بدون تأیید دیالوگ هم نمای دورکاری باز نمی‌شود
    if (remoteUi.active && !REMOTE_VIEWS.includes(name)) name = 'remote';
    else if (!remoteUi.active && REMOTE_VIEWS.includes(name)) return;
    $all('.view').forEach((v) => v.classList.add('hidden'));
    $('#view-' + name).classList.remove('hidden');
    const navName = name === 'dispute' ? 'profile' : name; // گفت‌وگوی اعتراض زیرمجموعه‌ی «پروفایل» است
    $all('.nav-btn').forEach((b) => b.classList.toggle('active', b.dataset.view === (navName === 'myday' ? 'today' : navName))); // «امروزِ من» زیرمجموعه‌ی «امروز» است
    state.currentView = name;
    const backTargets = { myday: 'today', leave: 'today', mission: 'today', plan: 'today', dreport: 'today', dispute: 'profile', 'remote-history': 'remote' };
    TGI.setBackHandler(backTargets[name] ? () => name === 'dreport' ? reportBack() : switchView(backTargets[name]) : null);
    if (name !== 'dreport') guardClosing(false);

    hideUndoBar(); // نوار «واگرد» انتقال فقط روی همان صفحه معتبر است
    if (name === 'myday') loadMyDay();
    if (name === 'history') loadHistory();
    if (name === 'report') loadReport($('.tab-btn.active')?.dataset.period || 'week');
    if (name === 'leave') { loadLeaveTypes(); loadLeaveList(); }
    if (name === 'mission') loadMissionList();
    if (name !== 'plan') planUi.onSubmitted = null; // خروجِ معلق فقط با ثبت برنامه اجرا شود، نه با برگشت به صفحه‌ی دیگر
    if (name === 'plan') openPlanWizard();
    if (name === 'profile') { loadProfile(); loadDisputeList(); }
    if (name === 'dispute') loadDisputeThread();
    if (name === 'remote') { loadRemoteToday(); loadMyDay(); }
    if (name === 'remote-history') loadRemoteHistory();
  }

  $all('.nav-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchView(btn.dataset.view));
  });

  // ---------- صفحه اصلی: وضعیت امروز ----------

  function stopTimer() {
    if (state.timerInterval) clearInterval(state.timerInterval);
    state.timerInterval = null;
  }

  // offsetMs: حضورِ نوبت‌های قبلیِ امروز (بعد از ورود مجدد، شمارنده از صفر شروع نمی‌شود و ادامه‌ی حضور قبلی است)
  function startTimer(fromIso, sel = '#timer', offsetMs = 0) {
    stopTimer();
    const from = new Date(fromIso).getTime();
    const offset = Number.isFinite(offsetMs) && offsetMs > 0 ? offsetMs : 0;
    function tick() {
      const diff = Math.max(0, Date.now() - from) + offset;
      const h = String(Math.floor(diff / 3600000)).padStart(2, '0');
      const m = String(Math.floor((diff % 3600000) / 60000)).padStart(2, '0');
      const s = String(Math.floor((diff % 60000) / 1000)).padStart(2, '0');
      $(sel).textContent = `${h}:${m}:${s}`;
      if (sel === '#timer' && state.breakNoteTick) state.breakNoteTick(diff); // C1: پیام «استراحت با حقوق» هم‌گام با تایمر
    }
    tick();
    state.timerInterval = setInterval(tick, 1000);
  }

  const ICONS = {
    in: 'in',
    out: 'out',
    tempout: 'clock',
    lunch: 'break',
    resume: 'play',
    plan: 'plan',
    mission: 'mission',
    myday: 'checklist',
  };

  // ---------- اجازه‌ی ورود (D2) ----------
  // وقتی POST /check-in با ۴۰۹ LATE_LIMIT_REACHED رد شد، کارت اجازه باز می‌شود؛ وضعیت درخواست (در انتظار/تأییدشده/ردشده) با polling سبک (۱۰ ثانیه)
  // یا دکمه‌ی «بررسی وضعیت» به‌روز می‌شود. همه‌ی متن‌ها با textContent درج می‌شوند.
  const lateLimitUi = { open: false, gate: null, timer: null, busy: false };

  function hideLateLimitCard() {
    const card = $('#late-limit-card');
    if (card) { card.classList.add('hidden'); card.textContent = ''; }
    if (lateLimitUi.timer) { clearInterval(lateLimitUi.timer); lateLimitUi.timer = null; }
    lateLimitUi.open = false;
  }

  function lateLimitPermission() { return (lateLimitUi.gate && lateLimitUi.gate.permission) || null; }

  async function pollLateGate(manual) {
    try {
      const { gate } = await api('/checkin-permission');
      if (!lateLimitUi.open) return;
      lateLimitUi.gate = gate;
      renderLateLimitCard();
      if (manual) showToast('وضعیت درخواست به‌روز شد.');
    } catch (err) { if (manual) showToast(err.message, true); }
  }

  function renderLateLimitCard() {
    const card = $('#late-limit-card');
    if (!card) return;
    const g = lateLimitUi.gate || {};
    const p = lateLimitPermission();
    const fa = (n) => (J ? J.toFaDigits(String(n)) : String(n));
    const el = (tag, cls, text) => { const x = document.createElement(tag); if (cls) x.className = cls; if (text !== undefined) x.textContent = text; return x; };
    card.textContent = '';
    card.classList.remove('hidden');
    card.appendChild(el('div', 'card-title', 'اجازه‌ی ثبت ورود'));
    card.appendChild(el('p', 'late-limit-msg', `این ماه ${fa(g.limit || 0)} بار تأخیر داشته‌اید؛ برای ثبت ورود باید از سرپرست خود اجازه بگیرید.`));

    const status = p && p.status;
    if (status === 'pending') {
      card.appendChild(el('p', 'late-limit-status is-pending', 'درخواست شما ارسال شد؛ در انتظار تأیید سرپرست…'));
      const b = el('button', 'btn secondary', 'بررسی وضعیت');
      b.addEventListener('click', () => pollLateGate(true));
      card.appendChild(b);
    } else if (status === 'approved') {
      const until = p.expiresAt ? new Date(p.expiresAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false }) : '';
      card.appendChild(el('p', 'late-limit-status is-approved', `اجازه تأیید شد${until ? ` — تا ساعت ${until} معتبر است` : ''}.`));
      const b = el('button', 'btn primary', 'ثبت ورود');
      b.addEventListener('click', async () => { b.disabled = true; const ok = await doAction('/check-in', {}, 'ورود ثبت شد (با اجازه‌ی سرپرست).'); if (!ok) b.disabled = false; });
      card.appendChild(b);
    } else {
      if (status === 'rejected') card.appendChild(el('p', 'late-limit-status is-rejected', `درخواست قبلی رد شد${p.decisionNote ? `: ${p.decisionNote}` : '.'}`));
      if (status === 'expired') card.appendChild(el('p', 'late-limit-status is-rejected', 'مهلت اجازه‌ی قبلی تمام شد؛ دوباره درخواست دهید.'));
      const ta = el('textarea', 'late-limit-reason');
      ta.maxLength = 200;
      ta.rows = 3;
      ta.placeholder = 'علت تأخیر را بنویسید (حداکثر ۲۰۰ نویسه)';
      const send = el('button', 'btn primary', 'ارسال درخواست اجازه');
      send.addEventListener('click', async () => {
        const reason = ta.value.trim();
        if (!reason) { showToast('علت درخواست را بنویسید.', true); return; }
        send.disabled = true;
        try {
          const { permission } = await api('/checkin-permission', { method: 'POST', body: { reason } });
          lateLimitUi.gate = { ...g, permission };
          showToast('درخواست برای سرپرست ارسال شد.');
        } catch (err) {
          showToast(err.message, true);
          if (err.data && err.data.permission) lateLimitUi.gate = { ...g, permission: err.data.permission }; // درخواست فعال از قبل هست
        }
        renderLateLimitCard();
      });
      card.append(ta, send);
    }
    // polling سبک فقط وقتی منتظر تصمیم‌ایم
    if (status === 'pending' && !lateLimitUi.timer) lateLimitUi.timer = setInterval(() => pollLateGate(false), 10000);
    if (status !== 'pending' && lateLimitUi.timer) { clearInterval(lateLimitUi.timer); lateLimitUi.timer = null; }
  }

  // بعد از reload: اگر امروز درخواستِ فعال/ردشده‌ای هست کارت دوباره باز شود (وگرنه با اولین ورودِ مسدود از ۴۰۹ باز می‌شود)
  async function syncLateGate() {
    try {
      const { gate } = await api('/checkin-permission');
      const p = gate && gate.permission;
      if (gate && gate.enabled && p && ['pending', 'approved', 'rejected', 'expired'].includes(p.status) && gate.overLimit) {
        lateLimitUi.gate = gate;
        lateLimitUi.open = true;
        renderTodayActions();
      }
    } catch (_) { /* بی‌صدا: ورود عادی کار می‌کند */ }
  }

  function renderTodayActions() {
    const box = $('#today-actions');
    box.innerHTML = '';
    box.className = 'actions';
    const r = state.today && state.today.record;
    const openBreak = state.today && state.today.openBreak;
    function addTile({ title, sub, color, icon: iconKey, wide, primary, handler, locked }) {
      const b = document.createElement('button');
      b.className = 'action-tile t-' + color + (wide ? ' wide' : '') + (primary ? ' is-primary' : '');
      const iconEl = document.createElement('span');
      iconEl.className = 'tile-icon'; if (ICONS[iconKey]) iconEl.appendChild(icon(ICONS[iconKey]));
      const text = document.createElement('span'); text.className = 'tile-text';
      const titleEl = document.createElement('span'); titleEl.className = 'tile-title'; titleEl.textContent = title;
      const subEl = document.createElement('span'); subEl.className = 'tile-sub'; subEl.textContent = sub;
      text.append(titleEl, subEl); b.append(iconEl, text);
      if (locked) { b.disabled = true; b.setAttribute('aria-disabled', 'true'); b.dataset.locked = '1'; }
      else b.addEventListener('click', handler);
      box.appendChild(b);
    }
    // کاشی ماموریت (C2): همیشه هست؛ با استراحت باز غیرفعال است (ابتدا استراحت را پایان دهید)
    const addMissionTile = () => addTile({
      title: 'ماموریت', sub: openBreak ? 'ابتدا استراحت را پایان دهید' : 'ثبت درخواست ماموریت', color: 'purple', icon: 'mission', wide: true,
      handler: () => openMissionView(), locked: !!openBreak,
    });

    // D1 (فاز ۱۵): یک تایلِ «امروز من» (نوار پایین شلوغ نمی‌شود)؛ در حالت دورکاری این صفحه نیست
    const addMyDayTile = () => addTile({ title: 'امروز من', sub: 'تیک تسک‌ها و انتقال', color: 'blue', icon: 'myday', wide: true, handler: () => switchView('myday') });

    const addPlanTile = () => addTile({ title: 'برنامه‌ی هفتگی', sub: 'ثبت یا ویرایش برنامه‌ی هفته', color: 'green', icon: 'plan', wide: true, handler: () => switchView('plan') });

    if (!r) {
      box.classList.add('single');
      // D2: سقف تأخیر ماهانه رد شده ⇒ به‌جای دکمه‌ی ورود، کارت «درخواست اجازه‌ی ورود» (با تأیید سرپرست، دکمه‌ی ورود داخل همان کارت فعال می‌شود)
      if (lateLimitUi.open) renderLateLimitCard();
      else {
        hideLateLimitCard();
        addTile({
          title: 'ثبت ورود', sub: 'شروع روز کاری', color: 'green', icon: 'in', wide: true,
          primary: true, handler: () => doAction('/check-in', {}, 'ورود ثبت شد.'),
        });
      }
      addMissionTile();
      addMyDayTile();
      addPlanTile();
      return;
    }

    hideLateLimitCard(); // رکورد امروز هست ⇒ کارت اجازه لازم نیست
    if (r.check_out_time) {
      box.classList.add('single');
      if (state.today && state.today.canReEnter) {
        addTile({
          title: 'ورود مجدد', sub: state.today.reEntriesUnlimited || state.today.reEntriesMax === null ? 'هر زمان برگردید، نوبت کاری جدید ثبت می‌شود' : `امروز هنوز ${(state.today.reEntriesMax - state.today.reEntriesUsed).toLocaleString('en-US')} بار می‌توانید برگردید`, color: 'green', icon: 'in', wide: true,
          primary: true, handler: async () => { if (await confirmReEntry()) doAction('/re-check-in', {}, 'ورود مجدد ثبت شد.'); },
        });
      }
      const done = document.createElement('div');
      if (state.today && state.today.tempExit) {
        // خروج موقت ثبت شده و خروج اصلی هنوز نه: یادآوری زیبا و پررنگ، نه «امروز تمام شد»
        done.className = 'card tx-banner';
        const ico = document.createElement('span'); ico.className = 'tx-banner-ico'; ico.setAttribute('aria-hidden', 'true'); ico.textContent = '🌿';
        const txt = document.createElement('div'); txt.className = 'tx-banner-text';
        const h = document.createElement('strong'); h.textContent = 'خروج موقت ثبت شده؛ روز شما هنوز تمام نشده';
        const p = document.createElement('p'); p.textContent = 'برگردید، «ورود مجدد» بزنید، تسک‌هایتان را کامل کنید و در پایان «خروج اصلی» را ثبت کنید؛ وگرنه رکورد امروز ثبت نمی‌شود.';
        txt.append(h, p); done.append(ico, txt);
      } else {
        done.className = 'card done-card';
        done.textContent = 'امروز به پایان رسید. تا فردا خوش باشید.';
      }
      box.appendChild(done);
      addMissionTile();
      addMyDayTile();
      addPlanTile();
      return;
    }

    if (openBreak) {
      box.classList.add('single');
      addTile({
        title: 'پایان استراحت', sub: 'بازگشت به کار', color: 'orange', icon: 'resume', wide: true,
        primary: true, handler: () => doAction('/break/end', {}, 'استراحت پایان یافت.'),
      });
      addMissionTile();
      addMyDayTile();
      addPlanTile();
      return;
    }

    addTile({
      title: 'ثبت خروج', sub: 'خروج اصلی · پایان روز (فقط یک‌بار)', color: 'red', icon: 'out', primary: true, wide: true,
      handler: () => startCheckout(),
    });
    if (state.today && state.today.canTempExit) {
      addTile({
        title: 'خروج موقت', sub: 'کار بیرون یا وقفه‌ی طولانی', color: 'blue', icon: 'tempout',
        handler: async () => { if (await askTempExit()) doAction('/temp-check-out', {}, 'خروج موقت ثبت شد.'); },
      });
    }
    if (!state.today || state.today.breakButtonsEnabled !== false) { // تنظیم «دکمه‌ی ثبت استراحت/ناهار» خاموش ⇒ پنهان (استراحت طبق ساعت ثابت و پیام خودکار)
      if (state.today && state.today.breakCanStart === false) { // سقف تعداد استراحت امروز (تنظیم breakMaxPerDay)
        addTile({ title: 'ثبت استراحت', sub: 'سقف استراحت امروز تکمیل شد', color: 'orange', icon: 'lunch', handler: () => {}, locked: true });
      } else {
        addTile({
          title: 'ثبت استراحت', sub: 'شروع وقفه', color: 'orange', icon: 'lunch',
          handler: () => openBreakSheet(),
        });
      }
    }
    addMissionTile();
    addMyDayTile();
    addPlanTile();
  }

  function confirmSheet({ title, message, confirmLabel, cancelLabel = 'انصراف', tone = 'primary' }) {
    return new Promise((resolve) => {
      const backdrop = rEl('div', 'remote-backdrop');
      const box = rEl('div', 'remote-dialog');
      box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true');
      const titleEl = rEl('h2', 'remote-dialog-title', title);
      const text = rEl('p', 'remote-dialog-text', message);
      const actions = rEl('div', 'remote-dialog-actions');
      const finish = (answer) => { document.removeEventListener('keydown', onKey); if (backdrop.parentNode) backdrop.parentNode.removeChild(backdrop); resolve(answer); };
      const yes = rEl('button', `btn ${tone === 'danger' ? 'danger' : 'primary'}`, confirmLabel); yes.type = 'button'; yes.addEventListener('click', () => finish(true));
      const no = rEl('button', 'btn secondary', cancelLabel); no.type = 'button'; no.addEventListener('click', () => finish(false));
      const onKey = (event) => { if (event.key === 'Escape') finish(false); }; document.addEventListener('keydown', onKey);
      actions.appendChild(no); actions.appendChild(yes); box.appendChild(titleEl); box.appendChild(text); box.appendChild(actions); backdrop.appendChild(box);
      backdrop.addEventListener('click', (event) => { if (event.target === backdrop) finish(false); });
      document.body.appendChild(backdrop); yes.focus();
    });
  }

  // فرم کوتاه (جایگزین prompt): فیلدها با label، Esc/انصراف ⇒ null، تأیید ⇒ { [name]: value }
  function formSheet({ title, message, fields, confirmLabel, cancelLabel = 'انصراف' }) {
    return new Promise((resolve) => {
      const backdrop = rEl('div', 'remote-backdrop');
      const box = rEl('div', 'remote-dialog');
      box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true');
      const titleEl = rEl('h2', 'remote-dialog-title', title);
      const text = rEl('p', 'remote-dialog-text', message);
      box.append(titleEl, text);
      const inputs = {};
      fields.forEach((f, i) => {
        const id = `form-sheet-${i}`;
        const label = rEl('label', 'form-sheet-label', f.label); label.setAttribute('for', id);
        const input = document.createElement('input');
        input.id = id; input.type = 'text'; input.value = f.value || ''; input.dir = f.ltr ? 'ltr' : 'auto';
        if (f.inputmode) input.setAttribute('inputmode', f.inputmode);
        inputs[f.name] = input; box.append(label, input);
      });
      const actions = rEl('div', 'remote-dialog-actions');
      const finish = (answer) => { document.removeEventListener('keydown', onKey); if (backdrop.parentNode) backdrop.parentNode.removeChild(backdrop); resolve(answer); };
      const yes = rEl('button', 'btn primary', confirmLabel); yes.type = 'button';
      yes.addEventListener('click', () => finish(Object.fromEntries(Object.entries(inputs).map(([k, el]) => [k, el.value]))));
      const no = rEl('button', 'btn secondary', cancelLabel); no.type = 'button'; no.addEventListener('click', () => finish(null));
      const onKey = (event) => { if (event.key === 'Escape') finish(null); }; document.addEventListener('keydown', onKey);
      actions.append(no, yes); box.appendChild(actions); backdrop.appendChild(box);
      backdrop.addEventListener('click', (event) => { if (event.target === backdrop) finish(null); });
      document.body.appendChild(backdrop);
      const first = Object.values(inputs)[0]; (first || yes).focus();
    });
  }

  function confirmDialog(message, titleText, yesText) { return confirmSheet({ title: titleText, message, confirmLabel: yesText }); }

  function confirmAction(message, titleText, yesText) {
    return TGI.ask(message, () => confirmDialog(message, titleText, yesText));
  }

  function confirmReEntry() {
    return confirmAction('از ورود مجدد برای ادامه‌ی کار مطمئن هستید؟', 'تأیید ورود مجدد', 'ورود مجدد');
  }

  // ---------- خروج موقت ----------
  // پیام تأیید و پیام موفقیت زیبا؛ تأکید می‌کند خروج اصلی یک‌بار است و رکورد بدون آن ثبت نمی‌شود.
  function txSheet(html, onClick) {
    const root = document.createElement('div');
    root.className = 'sheet-backdrop idle-backdrop';
    root.innerHTML = `<div class="sheet idle-sheet tx-sheet" role="dialog" aria-modal="true" tabindex="-1"><div class="idle-body">${html}</div></div>`;
    document.body.appendChild(root);
    root.addEventListener('click', (e) => { if (e.target === root) onClick('cancel', root); const b = e.target.closest('[data-tx]'); if (b) onClick(b.dataset.tx, root); });
    const f = root.querySelector('.tx-sheet'); if (f && f.focus) f.focus();
    return root;
  }
  const TX_STEPS = '<ol class="tx-steps"><li><span class="tx-n">۱</span>برگردید و «ورود مجدد» را بزنید</li><li><span class="tx-n">۲</span>تسک‌های امروز را کامل کنید</li><li><span class="tx-n">۳</span>آخر روز «خروج اصلی» را ثبت کنید</li></ol>';
  const TX_WARN = '<p class="tx-warn"><span aria-hidden="true">⚠️</span> بدون خروج اصلی، رکورد امروز شما ثبت نمی‌شود و ساعتتان حساب نمی‌شود.</p>';

  function askTempExit() {
    return new Promise((resolve) => {
      const root = txSheet(`<div class="idle-badge tx-badge" aria-hidden="true">🚪</div>
        <h3 class="idle-title">خروج موقت می‌زنید؟</h3>
        <p class="idle-sub">برای کار بیرون یا وقفه‌ی طولانی. فعلاً گزارش تسک‌ها را نمی‌خواهیم؛ اما روز شما تا «خروج اصلی» تمام نمی‌شود.</p>
        ${TX_STEPS}${TX_WARN}
        <div class="idle-actions"><button type="button" class="idle-btn idle-primary" data-tx="ok"><span class="idle-btn-ico">✓</span>بله، خروج موقت می‌زنم</button></div>
        <button type="button" class="idle-cancel" data-tx="cancel">انصراف</button>`, (a, r) => { r.remove(); resolve(a === 'ok'); });
      return root;
    });
  }

  function showTempExitDone() {
    txSheet(`<div class="idle-badge tx-badge" aria-hidden="true">🌿</div>
      <h3 class="idle-title">خروج موقت ثبت شد</h3>
      <p class="idle-sub">به سلامتی! هر وقت کارتان تمام شد برگردید؛ ما منتظریم.</p>
      ${TX_STEPS}${TX_WARN}
      <div class="idle-actions"><button type="button" class="idle-btn idle-primary" data-tx="ok"><span class="idle-btn-ico">👍</span>باشه، برمی‌گردم</button></div>`, (a, r) => r.remove());
  }

  function confirmCheckout() {
    return confirmAction('از ثبت خروج و پایان روز کاری مطمئن هستید؟', 'تأیید ثبت خروج', 'ثبت خروج');
  }

  // ---------- پرسش «تایم پرت» هنگام خروج ----------
  // نتیجه: عدد دقیقه (۰ = خیر) یا null (انصراف). پاسخ تا ثبت موفق خروج نگه داشته می‌شود تا اگر ویزارد گزارش/برنامه وسط راه آمد دوباره نپرسد.
  let idleAnswer = null;
  const idleLabel = (m) => { const h = Math.floor(m / 60); const r = m % 60; return h && r ? `${faDigits(h)} ساعت و ${faDigits(r)} دقیقه` : (h ? `${faDigits(h)} ساعت` : `${faDigits(r)} دقیقه`); };

  function askIdleMinutes(cfg) {
    return new Promise((resolve) => {
      const step = Math.max(1, Number(cfg.step) || 5);
      const max = Math.max(step, Math.floor((Number(cfg.max) || 120) / step) * step);
      let value = Math.min(max, Math.max(step, 30 - (30 % step) || step));
      const root = document.createElement('div');
      root.className = 'sheet-backdrop idle-backdrop';
      root.innerHTML = '<div class="sheet idle-sheet" role="dialog" aria-modal="true" aria-label="تایم پرت" tabindex="-1"><div class="sheet-handle"></div><div class="idle-body"></div></div>';
      document.body.appendChild(root);
      const body = root.querySelector('.idle-body');
      const done = (v) => { root.remove(); resolve(v); };
      root.addEventListener('click', (e) => { if (e.target === root) done(null); });
      const renderAsk = () => {
        body.innerHTML = `<div class="idle-badge" aria-hidden="true">⏳</div>
          <h3 class="idle-title">امروز تایم پرت داشتید؟</h3>
          <p class="idle-sub">اگر بخشی از ساعت حضورتان کار مفید نبوده، همین الان مقدارش را مشخص کنید تا از ساعت مفید امروز کم شود.</p>
          <div class="idle-actions">
            <button type="button" class="idle-btn idle-primary" data-idle="no"><span class="idle-btn-ico">✓</span>نه، تایم پرت نداشتم</button>
            <button type="button" class="idle-btn idle-soft" data-idle="yes"><span class="idle-btn-ico">⏱</span>بله، تایم پرت داشتم</button>
          </div>
          <button type="button" class="idle-cancel" data-idle="cancel">انصراف</button>`;
      };
      const pct = () => (max - step) > 0 ? Math.round(((value - step) / (max - step)) * 100) : 100;
      const syncPick = () => {
        const num = body.querySelector('.idle-num'); if (!num) return;
        num.textContent = faDigits(value);
        body.querySelector('.idle-words').textContent = value >= 60 ? `یعنی ${idleLabel(value)}` : '';
        const rg = body.querySelector('.idle-range'); rg.value = value; rg.style.setProperty('--p', `${pct()}%`);
        body.querySelectorAll('[data-idle-set]').forEach((c) => c.classList.toggle('on', Number(c.dataset.idleSet) === value));
        body.querySelector('.idle-ok-text').textContent = `ثبت خروج با ${idleLabel(value)} تایم پرت`;
        body.querySelector('[data-idle="minus"]').disabled = value <= step;
        body.querySelector('[data-idle="plus"]').disabled = value >= max;
      };
      const renderPick = () => {
        const chips = [10, 15, 30, 45, 60, 90, 120, 180, 240].filter((m) => m <= max && m % step === 0);
        body.innerHTML = `<div class="idle-badge idle-badge-sm" aria-hidden="true">⏱</div>
          <h3 class="idle-title">چقدر تایم پرت داشتید؟</h3>
          <div class="idle-dial">
            <button type="button" class="idle-step" data-idle="minus" aria-label="کمتر">−</button>
            <div class="idle-read"><span class="idle-num" aria-live="polite"></span><span class="idle-unit">دقیقه</span></div>
            <button type="button" class="idle-step" data-idle="plus" aria-label="بیشتر">+</button>
          </div>
          <div class="idle-words"></div>
          <input class="idle-range" type="range" min="${step}" max="${max}" step="${step}" value="${value}" aria-label="مقدار تایم پرت (دقیقه)" dir="ltr" />
          <div class="idle-scale" dir="ltr"><span>${faDigits(step)}</span><span>${faDigits(Math.round(max / 2))}</span><span>${faDigits(max)}</span></div>
          <div class="idle-chips">${chips.map((m) => `<button type="button" class="idle-chip" data-idle-set="${m}">${idleLabel(m)}</button>`).join('')}</div>
          <p class="idle-note">این مقدار از ساعت مفید امروز شما کم می‌شود.</p>
          <div class="idle-actions"><button type="button" class="idle-btn idle-primary" data-idle="ok"><span class="idle-btn-ico">✓</span><span class="idle-ok-text"></span></button></div>
          <button type="button" class="idle-cancel" data-idle="back">بازگشت</button>`;
        body.querySelector('.idle-range').addEventListener('input', (e) => { value = Number(e.target.value); syncPick(); });
        syncPick();
      };
      root.addEventListener('click', (e) => {
        const chip = e.target.closest('[data-idle-set]');
        if (chip) { value = Number(chip.dataset.idleSet); syncPick(); return; }
        const b = e.target.closest('[data-idle]'); if (!b) return;
        const a = b.dataset.idle;
        if (a === 'no') done(0);
        else if (a === 'cancel') done(null);
        else if (a === 'yes') renderPick();
        else if (a === 'back') renderAsk();
        else if (a === 'minus') { value = Math.max(step, value - step); syncPick(); }
        else if (a === 'plus') { value = Math.min(max, value + step); syncPick(); }
        else if (a === 'ok') done(value);
      });
      renderAsk();
      const f = root.querySelector('.idle-sheet'); if (f && f.focus) f.focus();
    });
  }

  // ---------- bottom-sheet انتخاب نوع استراحت (A1) ----------
  // سه گزینه: ناهار (lunch)، نماز و استراحت کوتاه (هر دو short_break). آخرین انتخاب پیش‌انتخاب است.
  const BREAK_KIND_KEY = 'lastBreakKind';
  const BREAK_KINDS = ['lunch', 'prayer', 'short'];

  function readLastBreakKind() {
    try {
      const v = window.localStorage.getItem(BREAK_KIND_KEY);
      return BREAK_KINDS.includes(v) ? v : 'lunch';
    } catch (e) { return 'lunch'; }
  }
  function saveLastBreakKind(kind) {
    try { window.localStorage.setItem(BREAK_KIND_KEY, kind); } catch (e) { /* حافظه‌ی محلی در دسترس نیست؛ مشکلی نیست */ }
  }

  // ریست برنامه (B4): با تغییر reset_epoch، state محلیِ کاربر (آخرین نوع استراحت و پیش‌نویس‌ها) پاک می‌شود.
  // شناسه‌ی دستگاه عمداً حفظ می‌شود (هویت دستگاه است، نه state برنامه).
  const RESET_EPOCH_KEY = 'resetEpoch';
  function syncResetEpoch(epoch) {
    if (epoch === undefined || epoch === null) return;
    try {
      const ls = window.localStorage;
      const prev = ls.getItem(RESET_EPOCH_KEY);
      if (prev !== null && prev !== String(epoch)) {
        ls.removeItem(BREAK_KIND_KEY);
        Object.keys(ls).filter((k) => k.indexOf('draft:') === 0 || k.indexOf(DISPUTE_SEEN_PREFIX) === 0 || k.indexOf(URGENT_SEEN_PREFIX) === 0).forEach((k) => ls.removeItem(k));
        state.today = null;
      }
      ls.setItem(RESET_EPOCH_KEY, String(epoch));
    } catch (e) { /* حافظه‌ی محلی در دسترس نیست */ }
  }

  let breakSheetReturnFocus = null;

  function closeBreakSheet() {
    const root = $('#break-sheet');
    if (!root || root.classList.contains('hidden')) return;
    root.classList.add('hidden');
    document.removeEventListener('keydown', onBreakSheetKey, true);
    const back = breakSheetReturnFocus;
    breakSheetReturnFocus = null;
    if (back && back.isConnected) { try { back.focus(); } catch (e) { /* ignore */ } }
  }

  // Esc بسته می‌کند؛ Tab داخل sheet می‌چرخد (focus trap)
  function onBreakSheetKey(ev) {
    const root = $('#break-sheet');
    if (!root || root.classList.contains('hidden')) return;
    if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); closeBreakSheet(); return; }
    if (ev.key !== 'Tab') return;
    const items = Array.from(root.querySelectorAll('button:not([disabled])'));
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;
    if (!root.contains(active)) { ev.preventDefault(); first.focus(); }
    else if (ev.shiftKey && active === first) { ev.preventDefault(); last.focus(); }
    else if (!ev.shiftKey && active === last) { ev.preventDefault(); first.focus(); }
  }

  function chooseBreakKind(btn) {
    saveLastBreakKind(btn.dataset.breakKind);
    closeBreakSheet();
    doAction('/break/start', { breakType: btn.dataset.breakType }, 'استراحت شروع شد.');
  }

  function openBreakSheet() {
    const root = $('#break-sheet');
    if (!root) { doAction('/break/start', { breakType: 'lunch' }, 'استراحت شروع شد.'); return; }
    breakSheetReturnFocus = document.activeElement;
    const last = readLastBreakKind();
    const options = Array.from(root.querySelectorAll('.sheet-option'));
    options.forEach((b) => {
      const on = b.dataset.breakKind === last;
      b.classList.toggle('is-selected', on);
      b.setAttribute('aria-checked', on ? 'true' : 'false');
    });
    root.classList.remove('hidden');
    document.addEventListener('keydown', onBreakSheetKey, true);
    const pre = options.find((b) => b.dataset.breakKind === last) || options[0];
    if (pre) pre.focus();
  }

  let breakSheetBound = false;
  function initBreakSheet() {
    const root = $('#break-sheet');
    if (!root || breakSheetBound) return;
    breakSheetBound = true;
    // یک شنونده‌ی واحد: گزینه‌ها، انصراف و لمس پس‌زمینه‌ی بیرون از sheet
    root.addEventListener('click', (ev) => {
      const t = ev.target;
      if (t === root) { closeBreakSheet(); return; }
      const opt = t && t.closest ? t.closest('.sheet-option') : null;
      if (opt) { chooseBreakKind(opt); return; }
      if (t && t.closest && t.closest('#break-sheet-cancel')) closeBreakSheet();
    });
  }

  // پیام موفقیتِ خروج: یادآوری‌های برنامه‌ی هفته‌ی بعد (D5) و گزارش روزانه در حالت soft (D7)
  function checkoutMessage(res, fallback) {
    const parts = ['خروج ثبت شد.'];
    const cheer = window.DailyReport ? window.DailyReport.encouragementOf(res) : '';
    if (cheer) parts.push(cheer);
    if (res && res.reportReminder && res.reportReminder.pendingTasks && res.reportReminder.pendingTasks.length) {
      parts.push(`${res.reportReminder.pendingTasks.length.toLocaleString('en-US')} تسک بدون پاسخ ماند؛ تا ۲۴ ساعت می‌توانید گزارش را تکمیل کنید.`);
    }
    if (res && res.planReminder) parts.push('فراموش نکنید برنامه‌ی هفته‌ی بعد را ثبت کنید.');
    return parts.length > 1 ? parts.join(' ') : fallback;
  }

  // پرسش «آخرین مهلت ثبت برنامه» هنگام خروج: پاپ‌آپ تلگرام (دو دکمه)؛ بدون آن، پیام + ماندن در مسیر ثبت برنامه
  function askPlanDeadline(message, onPlan, onExit) {
    try {
      if (tg && typeof tg.showPopup === 'function') {
        tg.showPopup({
          title: 'آخرین مهلت ثبت برنامه',
          message,
          buttons: [
            { id: 'plan', type: 'default', text: 'ثبت برنامه' },
            { id: 'exit', type: 'destructive', text: 'بله، خروج می‌زنم' },
          ],
        }, (id) => { if (id === 'exit') onExit(); else if (id === 'plan') onPlan(); });
        return;
      }
    } catch (_) { /* به مسیر امن برمی‌گردیم */ }
    showToast(message, true);
    onPlan();
  }

  // خروجی: true در موفقیت. گیت‌های سرور (D5/D7) خطای 409 با code می‌دهند و UI کاربر را به ویزارد مربوط می‌برد.
  async function doAction(path, body, successMsg) {
    const btns = $all('#today-actions button');
    btns.forEach((b) => { b.disabled = true; });
    const unlock = () => btns.forEach((b) => { if (b.isConnected && !(b.dataset && b.dataset.locked)) b.disabled = false; });
    try {
      // S2-3: device_id فقط همراه ورود/خروج؛ نبودنش مانع ثبت نیست
      if (path === '/check-out' && (!body || body.idleMinutes === undefined)) {
        let idleCfg = null;
        try { idleCfg = await api('/idle-config'); } catch (_) { /* بدون تنظیمات ⇒ بدون پرسش؛ ثبت خروج مانعی ندارد */ }
        if (idleCfg && idleCfg.enabled) {
          if (idleAnswer === null) {
            const picked = await askIdleMinutes(idleCfg);
            if (picked === null) { unlock(); return false; }
            idleAnswer = picked;
          }
          body = { ...(body || {}), idleMinutes: idleAnswer };
        }
      }
      if (path === '/check-in' || path === '/check-out' || path === '/re-check-in' || path === '/temp-check-out') {
        const deviceId = await getDeviceId();
        if (deviceId) body = { ...(body || {}), deviceId };
      }
      const res = await api(path, { method: 'POST', body });
      if (path === '/temp-check-out') { await loadToday(); showTempExitDone(); return true; }
      const feedback = path === '/check-out' ? checkoutMessage(res, successMsg) : successMsg;
      if (window.celebrate && (path === '/check-out' || path === '/check-in')) window.celebrate('check');
      showToast(feedback);
      if (path === '/check-out') { clearDraft(); guardClosing(false); idleAnswer = null; reportUi.answers = new Map(); reportUi.extras = []; reportUi.date = ''; switchView('today'); }
      await loadToday();
      if (['/check-in', '/check-out', '/re-check-in'].includes(path)) showActionFeedback(feedback);
      return true;
    } catch (err) {
      const code = err && err.data && err.data.code;
      // R4: بیرون از شبکه ⇒ دیالوگ دورکاری به‌جای توست خطا (اگر سرور دورکاری را مجاز نداند همان پیام قبلی توست می‌شود)
      if (code === 'OUT_OF_NETWORK' && OUT_OF_NETWORK_PATHS.includes(path)) {
        unlock();
        await handleOutOfNetwork(err.message);
        return false;
      }
      // گیت D2: سقف تأخیر ماهانه رد شده ⇒ کارت «درخواست اجازه‌ی ورود» (سرور چیزی ثبت نکرده)
      if (path === '/check-in' && code === 'LATE_LIMIT_REACHED') {
        showToast(err.message, true);
        unlock();
        lateLimitUi.gate = { enabled: true, overLimit: true, blocked: true, limit: err.data.limit, lateCount: err.data.lateCount, permission: err.data.permission || null };
        lateLimitUi.open = true;
        renderTodayActions();
        return false;
      }
      // گیت D7: گزارش تسک‌های امروز لازم است ⇒ ویزارد؛ پاسخ‌های قبلیِ همین بدنه حفظ می‌شود
      if (path === '/check-out' && code === 'daily_report_required') {
        showToast('قبل از خروج، وضعیت تسک‌های امروز را مشخص کنید.'); // پیام کامل سرور (لیست تسک‌ها) در خود ویزارد دیده می‌شود
        unlock();
        // A1: pendingTasks فقط الزامی‌هاست؛ اختیاری‌ها (low) بعد از آن‌ها می‌آیند و مانع نیستند
        openReportWizard({ mode: 'checkout', date: err.data.date, today: err.data.date, tasks: [...(err.data.pendingTasks || []), ...(err.data.optionalTasks || [])], body, allowLater: false, teamReview: err.data.teamReview });
        return false;
      }
      // آخرین فرصت (چهارشنبه): پرسش تأیید؛ سرور چیزی ثبت نکرده. «بله» ⇒ ارسال دوباره با confirmPlanDeadline، «ثبت برنامه» ⇒ ویزارد برنامه
      if (path === '/check-out' && code === 'weekly_plan_deadline_confirm') {
        unlock();
        const resend = body || {};
        const goPlan = () => {
          planUi.week = 'next';
          planUi.onSubmitted = () => {
            if (hasReportBody(resend)) openReportConfirm(resend);
            else { switchView('today'); doAction('/check-out', resend, 'خروج ثبت شد.'); }
          };
          switchView('plan');
        };
        const exitAnyway = () => doAction('/check-out', { ...resend, confirmPlanDeadline: true }, 'خروج ثبت شد.');
        askPlanDeadline(err.message, goPlan, exitAnyway);
        return false;
      }
      showToast(err.message, true);
      unlock();
      // گیت D5: ثبت برنامه‌ی هفته‌ی بعد لازم است ⇒ ویزارد؛ سرور چیزی ذخیره نکرده، پس بعد از ثبت برنامه همان بدنه (با گزارش) دوباره فرستاده می‌شود
      if (path === '/check-out' && code === 'weekly_plan_required') {
        planUi.week = 'next';
        const resend = body;
        planUi.onSubmitted = () => {
          if (hasReportBody(resend)) openReportConfirm(resend); // ترتیب: گزارش ← برنامه ← تأیید خروج
          else { switchView('today'); doAction('/check-out', resend, 'خروج ثبت شد.'); }
        };
        switchView('plan');
      }
      return false;
    }
  }

  function setStatus(label, cls, statusName) {
    $('#status-label').textContent = label;
    $('#status-pill').className = 'status-pill ' + cls;
    const card = $('#today-status-card');
    if (card) card.dataset.state = statusName || 'outside';
  }

  // اولین بارگذاری نمای «امروز»: skeleton به‌جای مقدارهای خالی (--:--:--)؛ بعد از پایان (موفق یا ناموفق) برداشته می‌شود (S5-9c)
  function showTodaySkeleton(on) {
    const view = $('#view-today');
    const box = $('#today-skeleton');
    if (!view || !box) return;
    if (on) {
      box.innerHTML = U ? U.skeletonHtml('today', { label: 'در حال بارگذاری وضعیت امروز…' }) : '';
      box.classList.remove('hidden');
      view.classList.add('is-loading');
      view.setAttribute('aria-busy', 'true');
    } else {
      box.innerHTML = '';
      box.classList.add('hidden');
      view.classList.remove('is-loading');
      view.removeAttribute('aria-busy');
    }
  }

  // استراحت با حقوق (C1): فقط برای استراحت کوتاهِ بازِ جاری وقتی سیاست روشن است؛ متن‌ها با textContent و هماهنگ با تایمر سرور
  function renderBreakNote(data) {
    const el = $('#break-note');
    if (!el) return;
    const paid = data && data.openBreakPaid;
    if (!paid || !data.openBreak || data.record?.check_out_time) { el.classList.add('hidden'); el.textContent = ''; el.classList.remove('is-over'); return; }
    const fa = (n) => (J ? J.toFaDigits(String(n)) : String(n));
    const from = new Date(data.openBreak.start_time).getTime();
    const paint = (diffMs) => {
      const remaining = paid.remainingMinutes == null ? paid.minutes : paid.remainingMinutes;
      const over = paid.isPaid && diffMs > remaining * 60000;
      let text;
      if (!paid.isPaid) text = paid.unlimited ? `سهمیه‌ی ${fa(paid.minutes)} دقیقه‌ایِ استراحت با حقوقِ امروز تمام شده؛ این استراحت از ساعت کاری کم می‌شود.` : `سهمیه‌ی استراحت با حقوقِ امروز (${fa(paid.count)} بار) تمام شده؛ این استراحت از ساعت کاری کم می‌شود.`;
      else if (over) text = paid.unlimited ? 'از این‌جا به بعد از ساعت کاری کم می‌شود.' : `استراحت با حقوق ${fa(paid.index)} از ${fa(paid.count)} — از این‌جا به بعد از ساعت کاری کم می‌شود.`;
      else text = paid.unlimited ? `استراحت با حقوق — ${fa(remaining)} دقیقه از سهمیه روزانه باقی مانده` : `استراحت با حقوق ${fa(paid.index)} از ${fa(paid.count)} — ${fa(remaining)} دقیقه از سهمیه روزانه باقی مانده`;
      if (el.textContent !== text) el.textContent = text;
      el.classList.toggle('is-over', over || !paid.isPaid);
    };
    el.classList.remove('hidden');
    paint(Math.max(0, Date.now() - from));
    state.breakNoteTick = paid.isPaid ? paint : null; // سهمیه‌ی تمام‌شده ثابت است؛ تیک لازم ندارد
  }

  function renderEarnings(earnings) {
    const card = $('#earnings-card');
    if (!card) return;
    if (!earnings) {
      stopEarningsLive();
      card.classList.add('hidden');
      return;
    }

    card.classList.remove('hidden');
    const usefulMinutes = Math.max(0, Number(earnings.usefulMinutes) || 0);
    const amount = Math.max(0, Number(earnings.amountToman) || 0);
    const faNumber = (value) => Number(value).toLocaleString('en-US');
    $('#earnings-intro').textContent = `تا امروز در ${earnings.monthLabel} کار کرده‌ای`;
    $('#earnings-useful').textContent = `${faNumber(Math.floor(usefulMinutes / 60))} ساعت و ${faNumber(usefulMinutes % 60)} دقیقه ساعت مفید`;
    const excluded = Array.isArray(earnings.excludedDays) ? earnings.excludedDays : [];
    const excludedEl = $('#earnings-excluded');
    excludedEl.classList.toggle('hidden', excluded.length === 0);
    excludedEl.textContent = '';
    if (excluded.length) {
      excludedEl.append(document.createTextNode(`${faNumber(excluded.length)} روز هنوز در بازه لحاظ نشده است. `));
      const details = document.createElement('button');
      details.type = 'button'; details.className = 'btn-link'; details.textContent = 'جزئیات';
      details.addEventListener('click', async () => {
        const labels = excluded.map((d) => `${fmtDate(d.date)}${d.reason === 'missing_checkout' ? ' (خروج ثبت نشده)' : ' (اعتراض باز)'}`).join('\n');
        const hasMissing = excluded.some((d) => d.reason === 'missing_checkout');
        const moveToRepair = await confirmDialog(`${labels}${hasMissing ? '\n\nبرای اصلاح خروج ثبت‌نشده، کارت زرد را باز کنید.' : ''}`, 'روزهای خارج از برآورد', hasMissing ? 'رفتن به اصلاح' : 'بستن');
        if (hasMissing && moveToRepair) $('#missing-checkout-card')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
      excludedEl.appendChild(details);
    }

    const amountEl = $('#earnings-amount');
    if (state.earningsAnimationFrame) cancelAnimationFrame(state.earningsAnimationFrame);
    stopEarningsLive();
    const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    // تیک زنده: فقط وقتی کاربر الان در شرکت است (ورود ثبت‌شده، خروج نخورده، استراحتِ بدون حقوق باز نیست).
    // نرخ از خودِ پاسخ استخراج می‌شود (مبلغ ÷ دقیقه‌ی مفید)؛ هیچ فیلد جدیدی از API نمی‌آید و مقدار با هر loadToday با سرور هم‌گام می‌شود.
    const startLive = () => {
      if (!isEarningsLive(state.today) || usefulMinutes <= 0 || amount <= 0) return;
      startEarningsLive({ amount, usefulMinutes, reduceMotion, amountEl, faNumber });
    };
    if (reduceMotion || !window.requestAnimationFrame) {
      amountEl.textContent = faNumber(amount);
      startLive();
      return;
    }
    const startedAt = performance.now();
    const tick = (now) => {
      const progress = Math.min(1, (now - startedAt) / 800);
      amountEl.textContent = faNumber(Math.round(amount * progress));
      if (progress < 1) state.earningsAnimationFrame = requestAnimationFrame(tick);
      else state.earningsAnimationFrame = null;
    };
    state.earningsAnimationFrame = requestAnimationFrame(tick);
    startLive();
  }

  function isEarningsLive(today) {
    const r = today && today.record;
    if (!r || !r.check_in_time || r.check_out_time) return false;
    if (today.openBreak) return !!(today.openBreakPaid && today.openBreakPaid.isPaid);
    return true;
  }

  function stopEarningsLive() {
    if (state.earningsLiveTimer) { clearInterval(state.earningsLiveTimer); state.earningsLiveTimer = null; }
    if (state.earningsLiveFrame) { cancelAnimationFrame(state.earningsLiveFrame); state.earningsLiveFrame = null; }
    const badge = $('#earnings-live');
    if (badge) badge.classList.add('hidden');
  }

  // هر دقیقه‌ی تمام‌شده: مبلغ با count-up کوتاه بالا می‌رود، «+N» شناور می‌شود و ساعت مفید یک دقیقه جلو می‌رود.
  function startEarningsLive({ amount, usefulMinutes, reduceMotion, amountEl, faNumber }) {
    const perMinute = amount / usefulMinutes;
    const fetchedAt = Date.now();
    let applied = 0;
    let shown = amount;
    const badge = $('#earnings-live');
    if (badge) badge.classList.remove('hidden');
    const usefulEl = $('#earnings-useful');
    const row = $('#earnings-amount-row');
    const setUseful = (mins) => { if (usefulEl) usefulEl.textContent = `${faNumber(Math.floor(mins / 60))} ساعت و ${faNumber(mins % 60)} دقیقه ساعت مفید`; };
    const animateTo = (target) => {
      if (state.earningsLiveFrame) cancelAnimationFrame(state.earningsLiveFrame);
      const from = shown;
      shown = target;
      if (reduceMotion || !window.requestAnimationFrame) { amountEl.textContent = faNumber(target); return; }
      const t0 = performance.now();
      const step = (now) => {
        const p = Math.min(1, (now - t0) / 900);
        const eased = 1 - Math.pow(1 - p, 3);
        amountEl.textContent = faNumber(Math.round(from + (target - from) * eased));
        state.earningsLiveFrame = p < 1 ? requestAnimationFrame(step) : null;
      };
      state.earningsLiveFrame = requestAnimationFrame(step);
    };
    const floatGain = (delta) => {
      if (reduceMotion || !row || delta <= 0) return;
      const chip = document.createElement('span');
      chip.className = 'earnings-gain'; chip.dir = 'ltr';
      chip.setAttribute('aria-hidden', 'true');
      chip.textContent = `+${faNumber(delta)}`;
      row.appendChild(chip);
      setTimeout(() => chip.remove(), 1800);
    };
    state.earningsLiveTimer = setInterval(() => {
      if (!amountEl.isConnected) { stopEarningsLive(); return; }
      const minutes = Math.floor((Date.now() - fetchedAt) / 60000);
      if (minutes <= applied) return;
      applied = minutes;
      const target = Math.round(amount + perMinute * applied);
      const delta = target - shown;
      animateTo(target);
      floatGain(delta);
      setUseful(usefulMinutes + applied);
    }, 1000);
  }

  async function loadToday() {
    const data = await api('/today');
    state.today = data;
    renderEarnings(data.earnings);
    loadMissingCheckout();
    loadWeekStrip();
    const r = data.record;

    $('#ti-checkin').textContent = fmtClock(r?.check_in_time);
    $('#ti-checkout').textContent = fmtClock(r?.check_out_time);
    const segments = Array.isArray(data.segments) ? data.segments : [];
    const segmentBadge = $('#ti-segments');
    if (segmentBadge) {
      segmentBadge.textContent = segments.length > 1 ? `${segments.length.toLocaleString('en-US')} نوبت کاری` : '';
      segmentBadge.classList.toggle('hidden', segments.length <= 1);
    }

    // جمع استراحت‌های بسته‌شده به تفکیک نوع: ناهار (lunch) و کوتاه (short_break؛ شامل نماز)
    const breakTotals = { short: 0, lunch: 0 };
    (data.breaks || []).forEach((b) => {
      if (!b.end_time) return;
      const min = Math.max(0, (new Date(b.end_time) - new Date(b.start_time)) / 60000);
      breakTotals[b.break_type === 'lunch' ? 'lunch' : 'short'] += min;
    });
    renderBreakBreakdown($('#ti-breaks'), breakTotals);

    const TARGET_MIN = Number(data.dailyTargetMinutes) > 0 ? Number(data.dailyTargetMinutes) : 8 * 60; // تنظیم dailyTargetMinutes
    const timerEl = $('#timer');
    let progressMin = 0;
    state.breakNoteTick = null;
    renderBreakNote(data); // C1: خاموش/بدون استراحت باز ⇒ پنهان

    if (!r) {
      setStatus('هنوز ورود ثبت نشده', '', 'outside');
      stopTimer();
      timerEl.textContent = '--:--:--';
      timerEl.classList.remove('is-text');
      $('#today-summary').textContent = 'برای شروع، ورود خود را ثبت کنید';
    } else if (r.check_out_time) {
      setStatus('خروج ثبت شد', 'is-done', 'done');
      stopTimer();
      progressMin = data.summary?.effectiveMinutes || 0;
      timerEl.textContent = fmtDuration(data.summary?.effectiveMinutes);
      timerEl.classList.add('is-text');
      const sm = data.summary || {};
      $('#today-summary').textContent = sm.remoteMinutes
        ? `ساعت مفید کل امروز — حضوری ${fmtDuration(sm.onsiteEffectiveMinutes || 0)} + دورکاری ${fmtDuration(sm.remoteMinutes)}${sm.idleMinutes ? ` − تایم پرت ${fmtDuration(sm.idleMinutes)}` : ''}`
        : 'ساعت مفید کاری امروز';
    } else if (data.openBreak) {
      setStatus('در حال استراحت', 'is-break', 'break');
      startTimer(data.openBreak.start_time);
      timerEl.classList.remove('is-text');
      progressMin = data.summary?.effectiveMinutes || 0;
      $('#today-summary').textContent = 'مدت استراحت جاری';
    } else {
      const mission = state.network && state.network.viaMission;
      setStatus(mission ? 'در مأموریت' : 'حاضر در شرکت', mission ? 'is-mission' : 'is-active', mission ? 'mission' : 'active');
      const allSegments = data.segments || [];
      const currentSegment = allSegments.at(-1);
      // جمع حضورِ نوبت‌های بسته‌شده‌ی قبلی؛ بعد از «ورود مجدد» شمارنده از همان‌جا ادامه می‌یابد
      const previousMs = allSegments.slice(0, -1).reduce((sum, sg) => (sg.check_out_time ? sum + Math.max(0, new Date(sg.check_out_time) - new Date(sg.check_in_time)) : sum), 0);
      startTimer(currentSegment?.check_in_time || r.check_in_time, '#timer', previousMs);
      timerEl.classList.remove('is-text');
      progressMin = data.summary?.effectiveMinutes || 0;
      $('#today-summary').textContent = previousMs > 0 ? 'مجموع حضور امروز (ادامه‌ی نوبت قبلی)' : 'مدت حضور از لحظه ورود';
    }

    const pct = Math.max(0, Math.min(100, Math.round((progressMin / TARGET_MIN) * 100)));
    $('#progress-bar').style.strokeDashoffset = String(100 - pct);
    const progress = $('#today-progress');
    if (progress) {
      progress.setAttribute('aria-valuenow', String(pct));
      progress.setAttribute('aria-label', `${pct.toLocaleString('en-US')} درصد از هدف روزانه`);
    }
    const targetHours = TARGET_MIN / 60;
    $('#progress-text').textContent = pct.toLocaleString('en-US') + '% از ' + (Number.isInteger(targetHours) ? targetHours : targetHours.toFixed(1)).toLocaleString('en-US') + ' ساعت';

    renderTodayActions();
    if (!(data && data.record)) syncLateGate();
    loadWorkHours();
    loadUrgentCard();
    loadPlanGateBanner();
    loadReportBanner();
  }

  async function loadWeekStrip() {
    const box = $('#week-strip'); if (!box) return;
    try {
      const data = await api('/week-strip'); const days = data && data.days;
      if (!Array.isArray(days) || days.length !== 7) { box.classList.add('hidden'); return; }
      box.textContent = '';
      days.forEach((d) => {
        const status = d.isFuture ? 'future' : (d.kind === 'leave' || d.kind === 'mission' ? d.kind : (d.absent ? 'absent' : (d.attendance && d.attendance.flags && d.attendance.flags.includes('missing_checkout') ? 'incomplete' : (d.attendance && d.attendance.lateMinutes > 0 ? 'late' : (d.attendance ? 'present' : 'off')))));
        const b = document.createElement('button'); b.type = 'button'; b.className = `week-dot is-${status}${d.isToday ? ' is-today' : ''}`; b.setAttribute('role', 'listitem'); b.textContent = String(d.weekday || '').slice(0, 1); b.setAttribute('aria-label', `${fmtDate(d.date)}، ${status}`);
        b.addEventListener('click', () => { switchView('history'); renderHistoryDetail(null, d.date); }); box.appendChild(b);
      }); box.classList.remove('hidden');
    } catch (_) { box.classList.add('hidden'); }
  }

  async function loadMissingCheckout() {
    const card = $('#missing-checkout-card');
    if (!card) return;
    try {
      const item = await api('/missing-checkout');
      card.textContent = '';
      if (!item || !item.record) { card.classList.add('hidden'); return; }
      const title = document.createElement('h3'); title.textContent = 'خروج یک روز ثبت نشده است';
      const text = document.createElement('p'); text.textContent = `روز ${fmtDate(item.record.record_date)} را با ثبت ساعت خروج تکمیل کنید.`;
      card.append(title, text);
      const button = document.createElement('button'); button.type = 'button'; button.className = 'btn secondary';
      button.textContent = item.canRequest ? 'اصلاح خروج' : 'درخواست در حال بررسی است';
      button.disabled = !item.canRequest;
      button.addEventListener('click', async () => {
        const form = await formSheet({
          title: 'اصلاح ساعت خروج', message: `ساعت خروج روز ${fmtDate(item.record.record_date)} را وارد کنید.`, confirmLabel: 'ارسال درخواست',
          fields: [{ name: 'time', label: 'ساعت خروج (مثلاً ۱۷:۳۰)', value: '17:30', ltr: true, inputmode: 'numeric' }, { name: 'note', label: 'توضیح کوتاه (اختیاری)' }],
        });
        if (!form) return;
        const normalized = String(form.time).trim().replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
        if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(normalized)) { showToast('ساعت خروج را به شکل ۱۷:۳۰ وارد کنید.', true); return; }
        const note = String(form.note || '').trim();
        try {
          await api(`/missing-checkout/${item.record.id}`, { method: 'POST', body: { checkoutTime: normalized, note } });
          showToast('درخواست اصلاح خروج برای مدیر ارسال شد.');
          loadMissingCheckout();
        } catch (err) { showToast(err.message, true); }
      });
      card.appendChild(button); card.classList.remove('hidden');
    } catch (_) { card.classList.add('hidden'); }
  }

  // ساعت کاری مؤثر امروز و فردا (B2): اگر ادمین/سرپرست «برنامه‌ی ویژه» گذاشته باشد با نشان جدا؛ خطا هرگز نمای امروز را نمی‌شکند.
  // متن‌ها (از جمله عنوان تعطیلی که ادمین وارد کرده) فقط با textContent درج می‌شوند.
  async function loadWorkHours() {
    const card = $('#work-hours-card');
    if (!card) return;
    try {
      const { days } = await api('/schedule/upcoming');
      const fa = (t) => String(t == null ? '' : t);
      card.textContent = '';
      days.forEach((d, i) => {
        const row = document.createElement('div');
        row.className = 'row';
        const label = document.createElement('span');
        label.className = 'row-label';
        label.textContent = i === 0 ? 'ساعت کاری امروز' : 'ساعت کاری فردا';
        const value = document.createElement('span');
        value.className = 'row-value';
        value.textContent = d.isWorkingDay
          ? ((d.expectedStart && d.expectedEnd) ? `${fa(d.expectedStart)} تا ${fa(d.expectedEnd)}` : 'ساعت مشخص نشده')
          : (d.special === 'off' ? 'آف' : (d.holidayTitle ? `تعطیل — ${d.holidayTitle}` : 'روز غیرکاری'));
        if (d.special) {
          const badge = document.createElement('span');
          badge.className = 'chip-special';
          badge.textContent = 'برنامه‌ی ویژه';
          value.append(' ', badge);
        }
        row.append(label, value);
        card.appendChild(row);
      });
      card.classList.remove('hidden');
    } catch (_) {
      card.classList.add('hidden');
    }
  }

  // تسک‌های فوریِ امروز (E2): کارت بالای فهرست با برچسب «⚡ فوری»، تعیین‌کننده و مهلت، و بنر «N تسک فوری جدید».
  // «جدید» سمت کلاینت است (سرور وضعیت دیده‌شدن ندارد): شناسه‌ی تسک‌های دیده‌شده در localStorage (هر دستگاه جدا)؛ حافظه در دسترس نبود ⇒ همه «جدید»اند.
  // منبع داده همان GET /daily-tasks است (سرور فوری‌ها را بالا می‌دهد). خطای آن هرگز نمای امروز را نمی‌شکند.
  const URGENT_SEEN_PREFIX = 'attendance_urgent_seen:';
  const urgentSeenKey = () => URGENT_SEEN_PREFIX + (state.me && state.me.id != null ? state.me.id : '0');
  function readUrgentSeen() {
    try {
      const parsed = JSON.parse(window.localStorage.getItem(urgentSeenKey()) || '[]');
      return new Set(Array.isArray(parsed) ? parsed : []);
    } catch (_) { return new Set(); }
  }
  function writeUrgentSeen(set) {
    try { window.localStorage.setItem(urgentSeenKey(), JSON.stringify([...set].slice(-200))); } catch (_) { /* حالت خصوصی/محدود */ }
  }
  function renderUrgentCard(box, list) {
    box.textContent = '';
    const seen = readUrgentSeen();
    const fresh = list.filter((t) => !seen.has(t.id));
    box.appendChild(planEl('h4', { class: 'urgent-card-title', id: 'urgent-card-title', text: '⚡ تسک فوری امروز' }));
    if (fresh.length) box.appendChild(planEl('div', { class: 'urgent-new', role: 'status', text: `${fresh.length.toLocaleString('en-US')} تسک فوری جدید` }));
    box.appendChild(planEl('ul', { class: 'urgent-list' }, list.map((t) => planEl('li', { class: 'urgent-item' },
      planEl('div', { class: 'day-task-main' }, urgentBadge(t), planEl('strong', { class: 'urgent-title', text: t.title }), !seen.has(t.id) ? planEl('span', { class: 'urgent-fresh', text: 'جدید' }) : null),
      planEl('div', { class: 'plan-meta', text: urgentMetaText(t) }),
      t.urgentNote ? planEl('div', { class: 'plan-meta', text: t.urgentNote }) : null))));
    if (fresh.length) {
      box.appendChild(planEl('button', {
        type: 'button', class: 'btn secondary urgent-seen-btn', text: 'دیدم',
        on: { click: () => { const s = readUrgentSeen(); list.forEach((t) => s.add(t.id)); writeUrgentSeen(s); renderUrgentCard(box, list); } },
      }));
    }
    box.classList.remove('hidden');
  }
  async function loadUrgentCard() {
    const box = $('#urgent-card');
    if (!box) return;
    try {
      const d = await api('/daily-tasks');
      const list = d && !d.fullDayOff && Array.isArray(d.tasks) ? d.tasks.filter((t) => t.isUrgent && t.systemKey !== 'remote_work') : []; // دورکاری فوری نیست
      if (!list.length) { box.classList.add('hidden'); return; }
      renderUrgentCard(box, list);
    } catch (_) { box.classList.add('hidden'); }
  }

  // بنر الزام برنامه‌ی هفتگی (D5): فقط اطلاع‌رسانی؛ خطای آن هرگز نمای امروز را نمی‌شکند
  async function loadPlanGateBanner() {
    const box = $('#plan-gate-banner');
    if (!box) return;
    try {
      const g = await api('/plan-gate');
      box.textContent = '';
      const done = state.today && state.today.record && state.today.record.check_out_time;
      const show = g && (g.opened || g.banner || ((g.blocked || g.warn) && !done));
      if (!show) { box.classList.add('hidden'); return; }
      const msg = document.createElement('div');
      msg.textContent = g.opened
        ? `دسترسی ثبت برنامه‌ی ${g.opened === 'current' ? 'این هفته' : 'هفته‌ی بعد'} برای شما باز شده است.`
        : g.banner
        ? 'خروج دیروز به‌صورت خودکار بسته شد و برنامه‌ی هفته‌ی بعد ثبت نشده بود. لطفاً همین حالا برنامه را ثبت کنید.'
        : (g.blocked
          ? 'امروز روز ثبت برنامه‌ی هفته‌ی بعد است؛ بدون ثبت برنامه، خروج ثبت نمی‌شود.'
          : 'برنامه‌ی هفته‌ی بعد را هنوز ثبت نکرده‌اید؛ اگر فردا نمی‌آیید، امروز آخرین مهلت شماست.');
      const btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'btn primary'; btn.textContent = 'ثبت برنامه‌ی هفتگی';
      btn.addEventListener('click', () => { planUi.week = g.opened || (g.banner ? 'current' : 'next'); switchView('plan'); });
      box.appendChild(msg); box.appendChild(btn);
      box.classList.remove('hidden');
    } catch (_) { box.classList.add('hidden'); }
  }

  // ---------- تاریخچه ----------

  function isoDateOffset(days) {
    const d = new Date();
    d.setHours(12, 0, 0, 0);
    d.setDate(d.getDate() + days);
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }

  const HISTORY_ICONS = { normal: '✓', late: '!', incomplete: '–', leave: 'م', holiday: 'ت' };

  function renderHistoryDetail(record, date) {
    const detail = $('#history-detail');
    if (!detail) return;
    detail.classList.remove('hidden');
    detail.innerHTML = '';
    const title = document.createElement('h3');
    title.textContent = fmtDate(date);
    const status = document.createElement('p');
    status.className = 'history-detail-status';
    status.textContent = record ? (STATUS_LABELS[record.status] || record.status) : 'بدون رکورد ثبت‌شده';
    const times = document.createElement('p');
    times.textContent = record
      ? `${fmtClock(record.check_in_time)} تا ${fmtClock(record.check_out_time)} · ${fmtDuration(record.summary?.effectiveMinutes)}${record.summary?.remoteMinutes ? ` (حضوری ${fmtDuration(record.summary.onsiteEffectiveMinutes || 0)} + دورکاری ${fmtDuration(record.summary.remoteMinutes)})` : ''}`
      : 'برای این روز جزئیات ترددی وجود ندارد.';
    const dispute = document.createElement('button');
    dispute.type = 'button'; dispute.className = 'btn secondary'; dispute.textContent = 'اعتراض یا درخواست اصلاح این روز';
    dispute.addEventListener('click', () => {
      switchView('profile');
      const input = $('#dispute-form textarea[name="message"]');
      if (input) { input.value = `مغایرت رکورد ${fmtDate(date)}: `; input.focus(); }
    });
    detail.append(title, status, times, dispute);
    detail.scrollIntoView({ block: 'nearest' });
  }

  async function loadHistory() {
    const list = $('#history-list');
    renderLoading(list, 'list');
    try {
      const records = await api('/history?days=30');
      const oldLegend = $('#view-history .history-legend'); if (oldLegend && typeof oldLegend.remove === 'function') oldLegend.remove();
      list.removeAttribute('aria-busy');
      list.innerHTML = '';
      const byDate = new Map(records.map((r) => [r.record_date, r]));
      const weekdays = ['ش', 'ی', 'د', 'س', 'چ', 'پ', 'ج'];
      weekdays.forEach((day) => { const h = document.createElement('span'); h.className = 'history-weekday'; h.textContent = day; list.appendChild(h); });
      const first = new Date(`${isoDateOffset(-29)}T12:00:00`);
      const blankCount = (first.getDay() + 1) % 7;
      for (let i = 0; i < blankCount; i += 1) { const blank = document.createElement('span'); blank.className = 'history-day is-blank'; blank.setAttribute('aria-hidden', 'true'); list.appendChild(blank); }
      for (let offset = -29; offset <= 0; offset += 1) {
        const date = isoDateOffset(offset);
        const record = byDate.get(date) || null;
        const day = document.createElement('button');
        day.type = 'button';
        const effective = Number(record?.summary?.effectiveMinutes) || 0;
        const level = effective ? Math.min(4, Math.max(1, Math.ceil(effective / 120))) : 0;
        day.className = `history-day status-${record ? record.status : 'empty'}${level ? ` level-${level}` : ''}`;
        const dateObj = new Date(`${date}T12:00:00`);
        const dayNo = dateObj.toLocaleDateString('fa-IR-u-ca-persian', { day: 'numeric' });
        day.innerHTML = `<span class="history-day-number">${dayNo}</span><span class="history-day-icon" aria-hidden="true">${record ? (HISTORY_ICONS[record.status] || '•') : '·'}</span>`;
        day.setAttribute('aria-label', `${fmtDate(date)}، ${record ? (STATUS_LABELS[record.status] || record.status) : 'بدون رکورد'}`);
        day.addEventListener('click', () => renderHistoryDetail(record, date));
        list.appendChild(day);
      }
      const legend = document.createElement('div'); legend.className = 'history-legend'; legend.textContent = 'شدت رنگ = ساعت مفید'; if (list.parentNode && typeof list.parentNode.insertBefore === 'function') list.parentNode.insertBefore(legend, list.nextSibling);
      const detail = $('#history-detail');
      if (detail) detail.classList.add('hidden');
    } catch (err) {
      renderError(list, err, loadHistory, 'retry-history');
    }
  }

  // ---------- گزارش ----------

  $all('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      $all('.tab-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      loadReport(btn.dataset.period);
    });
  });


  const nfa = (v) => Number(v || 0).toLocaleString("en-US");
  async function loadReport(period) {
    const card = $('#report-card');
    renderLoading(card, 'table');
    try {
      // بازه را سرور می‌گوید: ماه جاری = از اول ماه شمسی، هفته جاری = از روز شروع هفته؛ هر دو تا امروز
      const r = await api('/report?period=' + period);
      const historyResult = await api('/history?from=' + encodeURIComponent(r.from) + '&to=' + encodeURIComponent(r.to));
      const records = Array.isArray(historyResult) ? historyResult : [];
      const chronological = records.slice().sort((a, b) => String(a.record_date).localeCompare(String(b.record_date)));
      const recent = chronological;
      const maxMinutes = Math.max(480, ...recent.map((x) => Number(x.summary?.effectiveMinutes) || 0));
      const barGap = recent.length > 14 ? 2 : 4;
      const barWidth = Math.max(3, (296 - barGap * Math.max(0, recent.length - 1)) / Math.max(recent.length, 1));
      const bars = recent.map((x, i) => {
        const minutes = Math.max(0, Number(x.summary?.effectiveMinutes) || 0);
        const height = Math.round((minutes / maxMinutes) * 92);
        const xPos = 12 + i * (barWidth + barGap);
        const label = recent.length <= 16 ? `<text class="report-bar-label" x="${xPos + barWidth / 2}" y="132" text-anchor="middle">${String(fmtDate(x.record_date)).split(" ")[0]}</text>` : "";
        return `<rect class="report-bar status-${x.status || "normal"}" x="${xPos}" y="${112 - height}" width="${barWidth}" height="${Math.max(height, 3)}" rx="4"><title>${fmtDate(x.record_date)}: ${fmtDuration(minutes)}</title></rect>${label}`;
      }).join("");
      const counts = { normal: 0, late: 0, incomplete: 0, leave: 0 };
      records.forEach((x) => { if (Object.prototype.hasOwnProperty.call(counts, x.status)) counts[x.status] += 1; });
      const total = Math.max(1, Object.values(counts).reduce((sum, n) => sum + n, 0));
      let offset = 0;
      const rings = Object.entries(counts).map(([key, count]) => {
        const pct = (count / total) * 100;
        const ring = `<circle class="report-ring status-${key}" cx="60" cy="60" r="46" pathLength="100" stroke-dasharray="${pct} ${100 - pct}" stroke-dashoffset="${-offset}"><title>${STATUS_LABELS[key] || key}: ${count.toLocaleString('en-US')}</title></circle>`;
        offset += pct;
        return ring;
      }).join('');
      card.removeAttribute('aria-busy');
      card.innerHTML = `
        <section class="rp-hero">
          <div class="rp-hero-label">ساعت مفید ${period === "month" ? "این ماه" : "این هفته"}</div>
          <div class="rp-hero-value">${fmtDuration(r.totalEffective)}</div>
          <div class="rp-hero-sub"><span>${nfa(r.dayCount)} روز کاری</span>${counts.normal ? `<span class="rp-good">${nfa(counts.normal)} روز سر ساعت</span>` : ""}</div>
        </section>
        <section class="rp-kpis" aria-label="خلاصه‌ی شاخص‌ها">
          <div class="rp-kpi is-good"><b>${nfa(counts.normal)}</b><span>روز بدون تأخیر</span></div>
          <div class="rp-kpi ${Number(r.lateCount) > 0 ? "is-warn" : "is-zero"}"><b>${nfa(r.lateCount)}</b><span>تأخیر</span></div>
          <div class="rp-kpi ${Number(r.earlyLeaveCount) > 0 ? "is-warn" : "is-zero"}"><b>${nfa(r.earlyLeaveCount)}</b><span>خروج زودهنگام</span></div>
          <div class="rp-kpi ${Number(r.incompleteCount) > 0 ? "is-bad" : "is-zero"}"><b>${nfa(r.incompleteCount)}</b><span>رکورد ناقص</span></div>
        </section>
        <section class="report-chart rp-section" aria-labelledby="hours-chart-title"><h3 id="hours-chart-title">ساعت مفید روزانه</h3><svg class="report-bars" viewBox="0 0 320 140" role="img" aria-label="نمودار ساعت مفید روزانه">${bars}</svg></section>
        <section class="report-chart rp-section report-donut-wrap" aria-labelledby="status-chart-title">
          <div class="rp-donut-info"><h3 id="status-chart-title">ترکیب وضعیت روزها</h3>
            <div class="rp-legend">
              <span class="rp-leg status-normal"><i></i>عادی <b>${nfa(counts.normal)}</b></span>
              <span class="rp-leg status-late"><i></i>تأخیر <b>${nfa(counts.late)}</b></span>
              <span class="rp-leg status-incomplete"><i></i>ناقص <b>${nfa(counts.incomplete)}</b></span>
              <span class="rp-leg status-leave"><i></i>مرخصی <b>${nfa(counts.leave)}</b></span>
            </div>
          </div>
          <div class="rp-donut-box"><svg class="report-donut" viewBox="0 0 120 120" role="img" aria-label="نمودار ترکیب وضعیت روزها">${rings}<circle class="report-donut-hole" cx="60" cy="60" r="34"/></svg><div class="rp-donut-center"><b>${nfa(records.length)}</b><span>روز</span></div></div>
        </section>`;
    } catch (err) {
      renderError(card, err, () => loadReport(period), 'retry-report');
    }
  }

  // ---------- مرخصی ----------

  // فیلدهای تاریخ فرم مرخصی: با datepicker شمسی، ولی مقدارِ ارسالی همچنان میلادی YYYY-MM-DD است.
  // اگر datepicker بارگذاری نشده باشد، input بومی type=date (که خودش ISO می‌دهد) می‌ماند.
  const leaveForm = $('#leave-form');
  const leaveDates = { startDate: null, endDate: null };
  ['startDate', 'endDate'].forEach((name) => {
    const el = leaveForm[name];
    if (!DP || !el) return;
    el.type = 'text'; // type=date متن شمسی را نمی‌پذیرد
    leaveDates[name] = DP.attach(el, {});
  });

  function readLeaveDate(form, name) {
    return leaveDates[name] ? leaveDates[name].getValue() : form[name].value;
  }

  // ---- انواع و واحدها (S4-10c) ----
  // نوع‌ها از سرور می‌آیند (/leave-types)؛ اگر بارگذاری نشد، گزینه‌های ثابتِ HTML (مرخصی/مأموریتِ روزانه) می‌ماند و همه‌چیز مثل قبل کار می‌کند.
  const UNIT_ROWS = { day: ['#leave-end-row'], half_day: ['#leave-part-row'], hour: ['#leave-starttime-row', '#leave-endtime-row'] };
  const ALL_UNIT_ROWS = ['#leave-end-row', '#leave-part-row', '#leave-starttime-row', '#leave-endtime-row'];
  let leaveTypes = [];
  let leaveTypesLoaded = false;

  const fieldValue = (form, name, fallback = '') => (form[name] && form[name].value !== undefined ? form[name].value : fallback);
  const selectedType = (form) => {
    const v = String(fieldValue(form, 'leaveType'));
    return v.startsWith('id:') ? leaveTypes.find((t) => `id:${t.id}` === v) || null : null;
  };

  // گزینه‌های select به‌صورت دکمه‌های انتخابی (select اصلی پنهان می‌ماند و مقدارش همان است)
  function chipify(select, box, iconFor) {
    if (!select || !box || !select.options || typeof box.appendChild !== 'function' || typeof select.addEventListener !== 'function') return null;
    const render = () => {
      box.textContent = '';
      Array.from(select.options).forEach((opt) => {
        const b = document.createElement('button');
        b.type = 'button'; b.dataset.value = opt.value;
        b.textContent = `${iconFor ? iconFor(opt) : ''} ${opt.textContent}`.trim();
        b.setAttribute('aria-pressed', String(select.value === opt.value));
        b.addEventListener('click', () => { select.value = opt.value; select.dispatchEvent(new Event('change', { bubbles: true })); });
        box.appendChild(b);
      });
    };
    select.addEventListener('change', () => { Array.from(box.children).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.value === select.value))); });
    render();
    return render;
  }
  const leaveTypeIcon = (opt) => {
    const t = leaveTypes.find((x) => `id:${x.id}` === opt.value);
    return (t ? t.kind : opt.value) === 'mission' ? '🚗' : '🏖';
  };
  const renderTypeChips = chipify(leaveForm.leaveType, $('#leave-type-chips'), leaveTypeIcon);
  chipify(leaveForm.halfDayPart, $('#leave-part-chips'), (o) => (o.value === 'afternoon' ? '🌇' : '🌅'));

  // تاریخ امروز/فردا/پس‌فردا (به وقت تهران) و مدت سریع ساعتی
  const tehranIso = (addDays = 0) => {
    const d = new Date(Date.now() + addDays * 86400000);
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tehran', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  };
  const qsa = (sel) => (typeof document.querySelectorAll === 'function' ? document.querySelectorAll(sel) : []);
  qsa('#leave-date-quick [data-add]').forEach((btn) => btn.addEventListener('click', () => {
    const addN = Number(btn.dataset && btn.dataset.add);
    if (!Number.isFinite(addN)) return;
    const iso = tehranIso(addN);
    if (leaveDates.startDate) leaveDates.startDate.setValue(iso); else leaveForm.startDate.value = iso;
    if (leaveDates.endDate && !leaveDates.endDate.getValue()) leaveDates.endDate.setValue(iso);
  }));
  qsa('#leave-hour-quick [data-h]').forEach((btn) => btn.addEventListener('click', () => {
    const hours = Number(btn.dataset && btn.dataset.h);
    if (!Number.isFinite(hours) || !leaveForm.startTime || !leaveForm.endTime) return;
    const pad = (n) => String(n).padStart(2, '0');
    const toMinL = (v) => { const m = /^(\d{1,2}):(\d{2})$/.exec(v || ''); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
    let a = toMinL(leaveForm.startTime.value);
    if (a == null) {
      const now = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Tehran', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date());
      const n = toMinL(now); a = Math.ceil((n == null ? 600 : n) / 15) * 15;
    }
    const b = Math.min(a + hours * 60, 23 * 60 + 59);
    leaveForm.startTime.value = `${pad(Math.floor(a / 60))}:${pad(a % 60)}`;
    leaveForm.endTime.value = `${pad(Math.floor(b / 60))}:${pad(b % 60)}`;
    leaveForm.startTime.dispatchEvent(new Event('input', { bubbles: true }));
    leaveForm.endTime.dispatchEvent(new Event('input', { bubbles: true }));
  }));

  // خلاصه‌ی مدت در حالت ساعتی («مدت: ۲ ساعت و ۳۰ دقیقه»)
  function updateHourSum(form, unit) {
    const el = $('#leave-hour-sum');
    if (!el) return;
    const toMin = (v) => { const m = /^(\d{1,2}):(\d{2})$/.exec(v || ''); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
    const a = toMin(fieldValue(form, 'startTime')); const b = toMin(fieldValue(form, 'endTime'));
    const ok = unit === 'hour' && a != null && b != null && b > a;
    el.hidden = unit !== 'hour' || a == null || b == null;
    el.classList.toggle('is-bad', !el.hidden && !ok);
    el.textContent = el.hidden ? '' : (ok ? `مدت: ${fmtDuration(b - a)}` : 'ساعت پایان باید بعد از شروع باشد');
  }

  function applyUnitUI(form) {
    const type = selectedType(form);
    const units = type ? type.allowedUnits : ['day'];
    const unitRow = $('#leave-unit-row');
    if (unitRow) unitRow.hidden = units.length < 2;
    if (form.unit && !units.includes(form.unit.value)) form.unit.value = units[0];
    const unit = units.length < 2 ? units[0] : fieldValue(form, 'unit', 'day');
    ALL_UNIT_ROWS.forEach((sel) => { const row = $(sel); if (row) row.hidden = !(UNIT_ROWS[unit] || []).includes(sel); });
    if (form.endDate) form.endDate.required = unit === 'day';
    qsa('#leave-unit-seg [data-unit]').forEach((btn) => { btn.hidden = !units.includes(btn.dataset.unit); btn.setAttribute('aria-pressed', String(btn.dataset.unit === unit)); });
    updateHourSum(form, unit);
    const hq = $('#leave-hour-quick'); if (hq) hq.hidden = unit !== 'hour';
    const bal = $('#leave-balance');
    if (bal) bal.textContent = type && type.balance ? `مانده‌ی مرخصی شما: ${type.balance.remainingText}` : '';
    return unit;
  }

  async function loadLeaveTypes() {
    if (leaveTypesLoaded) return;
    try {
      const items = await api('/leave-types');
      if (!Array.isArray(items) || !items.length) return;
      leaveTypes = items;
      leaveTypesLoaded = true;
      const sel = leaveForm.leaveType;
      if (sel && typeof sel.appendChild === 'function') {
        sel.innerHTML = '';
        items.forEach((t) => {
          const opt = document.createElement('option');
          opt.value = `id:${t.id}`;
          opt.textContent = t.title;
          sel.appendChild(opt);
        });
        sel.value = `id:${items[0].id}`;
      }
      if (renderTypeChips) renderTypeChips();
      applyUnitUI(leaveForm);
    } catch (_) { /* بدون نوع‌های پویا: فرم قدیمی */ }
  }

  qsa('#leave-unit-seg [data-unit]').forEach((btn) => btn.addEventListener('click', () => {
    if (leaveForm.unit) { leaveForm.unit.value = btn.dataset.unit; applyUnitUI(leaveForm); }
  }));
  ['startTime', 'endTime'].forEach((name) => {
    const el = leaveForm[name];
    if (el && typeof el.addEventListener === 'function') ['change', 'input'].forEach((ev) => el.addEventListener(ev, () => applyUnitUI(leaveForm)));
  });
  ['leaveType', 'unit'].forEach((name) => {
    const el = leaveForm[name];
    if (el && typeof el.addEventListener === 'function') el.addEventListener('change', () => applyUnitUI(leaveForm));
  });

  leaveForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.target;
    const msg = $('#leave-msg');
    msg.textContent = '';
    msg.className = 'form-msg';
    const fail = (text) => { msg.textContent = text; msg.classList.add('err'); };
    const unit = applyUnitUI(form);
    const startDate = readLeaveDate(form, 'startDate');
    const endDate = unit === 'day' ? readLeaveDate(form, 'endDate') : startDate;
    // ورودی شمسی نامعتبر (مثلاً ۳۰ اسفند سال غیرکبیسه) ⇒ مقدار ISO خالی می‌ماند و نباید به سرور برود
    if (!startDate || !endDate) {
      fail(unit === 'day' ? 'تاریخ شروع و پایان را معتبر و به‌صورت شمسی وارد کنید (مثل ۱۴۰۵/۰۷/۱۵).' : 'تاریخ را معتبر و به‌صورت شمسی وارد کنید (مثل ۱۴۰۵/۰۷/۱۵).');
      return;
    }
    if (endDate < startDate) { // ISO میلادی: مقایسه‌ی متنی = مقایسه‌ی تاریخ
      fail('تاریخ پایان نباید قبل از تاریخ شروع باشد.');
      return;
    }
    const typeValue = String(form.leaveType.value);
    const body = { startDate, endDate, reason: form.reason.value };
    if (typeValue.startsWith('id:')) body.leaveTypeId = Number(typeValue.slice(3));
    else body.leaveType = typeValue;
    if (unit !== 'day') body.unit = unit;
    if (unit === 'half_day') body.halfDayPart = fieldValue(form, 'halfDayPart', 'morning');
    if (unit === 'hour') {
      body.startTime = fieldValue(form, 'startTime');
      body.endTime = fieldValue(form, 'endTime');
      if (!body.startTime || !body.endTime || body.endTime <= body.startTime) {
        fail('ساعت شروع و پایان را درست وارد کنید (پایان بعد از شروع).');
        return;
      }
    }
    const submitBtn = form.querySelector('[type="submit"]');
    try {
      const created = await withBusy(submitBtn, () => api('/leave', { method: 'POST', body }));
      const low = created && Array.isArray(created.warnings) && created.warnings.some((w) => w.code === 'LOW_BALANCE');
      msg.textContent = low ? 'درخواست ارسال شد؛ توجه: مانده‌ی مرخصی شما کافی نیست و ممکن است رد شود.' : 'درخواست با موفقیت ارسال شد.';
      msg.classList.add('ok');
      form.reset();
      ['leaveType', 'halfDayPart'].forEach((n) => { if (form[n] && typeof form[n].dispatchEvent === 'function' && typeof Event === 'function') form[n].dispatchEvent(new Event('change', { bubbles: true })); });
      // reset فرم حالت داخلی datepicker را پاک نمی‌کند
      Object.values(leaveDates).forEach((dp) => { if (dp) dp.setValue(''); });
      leaveTypesLoaded = false; // مانده عوض شده؛ دفعه‌ی بعد دوباره بخوان
      loadLeaveTypes();
      loadLeaveList();
    } catch (err) {
      fail(err.message);
    }
  });

  const UNIT_TEXT = { half_day: { morning: 'نیم‌روز صبح', afternoon: 'نیم‌روز عصر' } };
  function leaveWhenText(it) {
    if (it.unit === 'half_day') return `${fmtDate(it.start_date)} — ${(UNIT_TEXT.half_day[it.half_day_part]) || 'نیم‌روز'}`;
    if (it.unit === 'hour') return `${fmtDate(it.start_date)} — ${it.start_time} تا ${it.end_time}`;
    return `${fmtDate(it.start_date)} تا ${fmtDate(it.end_date)}`;
  }

  async function loadLeaveList() {
    const list = $('#leave-list');
    renderLoading(list, 'list');
    try {
      const items = await api('/leave');
      if (!items.length) { renderEmpty(list, 'درخواستی ثبت نشده است.'); return; }
      list.removeAttribute('aria-busy');
      list.innerHTML = '';
      items.forEach((it) => {
        const el = document.createElement('div');
        el.className = 'list-item';
        const top = document.createElement('div');
        top.className = 'li-top';
        const kind = document.createElement('span');
        kind.textContent = it.kind === 'mission' ? 'مأموریت' : 'مرخصی';
        const badge = document.createElement('span');
        badge.className = `badge ${['pending', 'approved', 'rejected'].includes(it.status) ? it.status : ''}`;
        badge.textContent = LEAVE_STATUS_LABELS[it.status] || String(it.status || '');
        const bottom = document.createElement('div');
        bottom.className = 'li-bottom';
        const when = document.createElement('span');
        when.textContent = leaveWhenText(it);
        top.appendChild(kind); top.appendChild(badge); bottom.appendChild(when); el.appendChild(top); el.appendChild(bottom);
        if (it.decidedBy && it.decidedBy.fullName) {
          const by = document.createElement('div'); by.className = 'mission-note';
          by.textContent = (it.status === 'approved' ? 'تأییدکننده: ' : 'ردکننده: ') + it.decidedBy.roleLabel + ' ' + it.decidedBy.fullName + (it.decidedBy.note ? ' — ' + it.decidedBy.note : '');
          el.appendChild(by);
        }
        list.appendChild(el);
      });
    } catch (err) {
      renderError(list, err, loadLeaveList, 'retry-leave');
    }
  }

  // ---------- ماموریت (C2) ----------
  // فرم و فهرست «ماموریت‌های من». همه‌ی قواعد (بازه‌ی ثبت، تداخل، علت ۵–۳۰۰ نویسه) سمت سرور اعمال می‌شود؛ این‌جا فقط راهنمای کاربر است.
  const MISSION_UNIT_ROWS = { day: ['#mission-end-row'], half_day: ['#mission-part-row'], hour: ['#mission-starttime-row', '#mission-endtime-row'] };
  const MISSION_ALL_ROWS = ['#mission-end-row', '#mission-part-row', '#mission-starttime-row', '#mission-endtime-row'];
  const missionForm = $('#mission-form');
  const missionDates = { startDate: null, endDate: null };
  const missionOk = !!(missionForm && typeof missionForm.addEventListener === 'function' && typeof missionForm.querySelector === 'function');

  if (missionOk) {
    ['startDate', 'endDate'].forEach((name) => {
      const el = missionForm[name];
      if (!DP || !el) return;
      el.type = 'text'; // type=date متن شمسی را نمی‌پذیرد
      missionDates[name] = DP.attach(el, {});
    });
  }
  const readMissionDate = (name) => (missionDates[name] ? missionDates[name].getValue() : missionForm[name].value);

  function openMissionView() { switchView('mission'); }

  function applyMissionUnitUI() {
    const unit = missionForm.unit ? missionForm.unit.value : 'day';
    MISSION_ALL_ROWS.forEach((sel) => { const row = $(sel); if (row) row.hidden = true; });
    (MISSION_UNIT_ROWS[unit] || []).forEach((sel) => { const row = $(sel); if (row) row.hidden = false; });
    return unit;
  }

  // هشدار «بیرون از ساعت کاری» (ساعت کاری روز از سرور می‌آید؛ فقط راهنماست، چیزی را مسدود نمی‌کند)
  const toMin = (hhmm) => { const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm || ''); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
  async function refreshMissionWarning() {
    const box = $('#mission-warning');
    if (!box) return;
    const unit = applyMissionUnitUI();
    const date = readMissionDate('startDate');
    let text = '';
    if (date && unit !== 'day') {
      try {
        const day = await api('/mission/day?date=' + encodeURIComponent(date));
        if (!day.isWorkingDay) text = 'این روز کاری نیست؛ آن بخش ساعت کاری حساب نمی‌شود.';
        else if (unit === 'hour') {
          const s = toMin(fieldValue(missionForm, 'startTime')); const en = toMin(fieldValue(missionForm, 'endTime'));
          const ws = toMin(day.expectedStart); const we = toMin(day.expectedEnd);
          if (s !== null && en !== null && ws !== null && we !== null && (s < ws || en > we)) text = 'بخشی از بازه بیرون ساعت کاری است؛ آن بخش ساعت کاری حساب نمی‌شود.';
        }
      } catch (_) { text = ''; }
    }
    box.textContent = text;
    box.hidden = !text;
  }

  const MISSION_STATUS = { pending: 'در انتظار تأیید', approved: 'تأیید شده', rejected: 'رد شده' };
  function missionWhenText(m) {
    if (m.unit === 'half_day') return `${fmtDate(m.startDate)} — ${m.halfDayPart === 'afternoon' ? 'نیم‌روز عصر' : 'نیم‌روز صبح'}`;
    if (m.unit === 'hour') return `${fmtDate(m.startDate)} — ${m.startTime} تا ${m.endTime}`;
    return m.startDate === m.endDate ? fmtDate(m.startDate) : `${fmtDate(m.startDate)} تا ${fmtDate(m.endDate)}`;
  }

  // C6: «ماموریت همین حالا» — دکمه‌ی شروع/پایان بر پایه‌ی وجود ماموریتِ بازِ خودِ کاربر
  function syncMissionNow(items) {
    const startBtn = $('#mission-now-start');
    const endBtn = $('#mission-now-end');
    if (!startBtn || !endBtn) return;
    const open = (items || []).some((m) => m.openNow);
    startBtn.hidden = open;
    endBtn.hidden = !open;
  }

  async function loadMissionList() {
    const list = $('#mission-list');
    if (!list) return;
    renderLoading(list, 'list');
    try {
      const items = await api('/missions');
      syncMissionNow(items);
      if (!items.length) { renderEmpty(list, 'ماموریتی ثبت نشده است.'); return; }
      list.removeAttribute('aria-busy');
      list.innerHTML = '';
      items.forEach((m) => {
        const el = document.createElement('div');
        el.className = 'list-item';
        const top = document.createElement('div');
        top.className = 'li-top';
        const t1 = document.createElement('span'); t1.textContent = m.destination ? `ماموریت — ${m.destination}` : 'ماموریت';
        const badge = document.createElement('span'); badge.className = 'badge ' + m.status; badge.textContent = MISSION_STATUS[m.status] || m.status;
        top.appendChild(t1); top.appendChild(badge);
        const bottom = document.createElement('div');
        bottom.className = 'li-bottom';
        const when = document.createElement('span'); when.textContent = missionWhenText(m);
        bottom.appendChild(when);
        el.appendChild(top); el.appendChild(bottom);
        const reason = document.createElement('div'); reason.className = 'mission-note'; reason.textContent = m.reason || '';
        el.appendChild(reason);
        if (m.decidedBy && m.decidedBy.fullName) {
          const by = document.createElement('div'); by.className = 'mission-note';
          by.textContent = (m.status === 'approved' ? 'تأییدکننده: ' : 'ردکننده: ') + m.decidedBy.roleLabel + ' ' + m.decidedBy.fullName;
          el.appendChild(by);
        }
        if (m.managerNote) {
          const note = document.createElement('div'); note.className = 'mission-note'; note.textContent = 'یادداشت ' + (m.decidedBy ? m.decidedBy.roleLabel : 'سرپرست') + ': ' + m.managerNote;
          el.appendChild(note);
        }
        if (m.status === 'pending') {
          const btn = document.createElement('button');
          btn.type = 'button'; btn.className = 'btn secondary mission-cancel'; btn.textContent = 'لغو درخواست';
          let armed = false;
          btn.addEventListener('click', async () => {
            if (!armed) { armed = true; btn.textContent = 'مطمئنید؟ دوباره بزنید'; setTimeout(() => { armed = false; if (btn.isConnected) btn.textContent = 'لغو درخواست'; }, 4000); return; }
            try { await withBusy(btn, () => api('/missions/' + m.id, { method: 'DELETE' })); showToast('درخواست ماموریت لغو شد.'); loadMissionList(); } catch (err) { showToast(err.message, true); }
          });
          el.appendChild(btn);
        }
        list.appendChild(el);
      });
    } catch (err) {
      renderError(list, err, loadMissionList, 'retry-mission');
    }
  }

  // آپلود پیوست اختیاری بعد از ثبت (بدنه = خودِ فایل). شکست آپلود ثبت ماموریت را باطل نمی‌کند.
  async function uploadMissionAttachment(id, file) {
    const res = await fetch('/api/miniapp/missions/' + id + '/attachment', {
      method: 'POST',
      headers: {
        'Content-Type': file.type,
        ...authHeaders(),
        'X-File-Name': encodeURIComponent(file.name || ''),
      },
      body: file,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'ارسال پیوست ناموفق بود.');
  }

  if (missionOk) {
    const backBtn = $('#mission-back');
    if (backBtn && typeof backBtn.addEventListener === 'function') backBtn.addEventListener('click', () => switchView('today'));
    ['unit', 'halfDayPart', 'startTime', 'endTime'].forEach((name) => {
      const el = missionForm[name];
      if (el && typeof el.addEventListener === 'function') el.addEventListener('change', refreshMissionWarning);
    });
    if (missionDates.startDate && typeof missionForm.startDate.addEventListener === 'function') missionForm.startDate.addEventListener('change', refreshMissionWarning);

    const nowStart = $('#mission-now-start');
    const nowEnd = $('#mission-now-end');
    if (nowStart && typeof nowStart.addEventListener === 'function') {
      nowStart.addEventListener('click', async () => {
        try { await withBusy(nowStart, () => api('/mission/now', { method: 'POST', body: {} })); showToast('ماموریت شروع شد. پایان آن را فراموش نکنید.'); loadMissionList(); } catch (err) { showToast(err.message, true); }
      });
    }
    if (nowEnd && typeof nowEnd.addEventListener === 'function') {
      nowEnd.addEventListener('click', async () => {
        try { await withBusy(nowEnd, () => api('/mission/now/end', { method: 'POST', body: {} })); showToast('ماموریت پایان یافت.'); loadMissionList(); } catch (err) { showToast(err.message, true); }
      });
    }

    missionForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const form = e.target;
      const msg = $('#mission-msg');
      msg.textContent = ''; msg.className = 'form-msg';
      const fail = (text) => { msg.textContent = text; msg.classList.add('err'); };
      const unit = applyMissionUnitUI();
      const startDate = readMissionDate('startDate');
      const endDate = unit === 'day' ? readMissionDate('endDate') : startDate;
      if (!startDate || !endDate) { fail('تاریخ را معتبر و به‌صورت شمسی وارد کنید (مثل ۱۴۰۵/۰۷/۱۵).'); return; }
      if (endDate < startDate) { fail('تاریخ پایان نباید قبل از تاریخ شروع باشد.'); return; }
      const reason = String(form.reason.value || '').trim();
      if (reason.length < 5) { fail('علت ماموریت را حداقل ۵ نویسه بنویسید.'); return; }
      if (reason.length > 300) { fail('علت ماموریت حداکثر ۳۰۰ نویسه است.'); return; }
      const body = { unit, startDate, endDate, reason, destination: String(form.destination.value || '').trim() };
      if (unit === 'half_day') body.halfDayPart = fieldValue(form, 'halfDayPart', 'morning');
      if (unit === 'hour') {
        body.startTime = fieldValue(form, 'startTime');
        body.endTime = fieldValue(form, 'endTime');
        if (!body.startTime || !body.endTime || body.endTime <= body.startTime) { fail('ساعت شروع و پایان را درست وارد کنید (پایان بعد از شروع).'); return; }
      }
      const file = form.attachment && form.attachment.files && form.attachment.files[0];
      const submitBtn = form.querySelector('[type="submit"]');
      try {
        const created = await withBusy(submitBtn, () => api('/mission', { method: 'POST', body }));
        let note = 'درخواست ماموریت ارسال شد و منتظر تأیید است.';
        if (file) {
          try { await uploadMissionAttachment(created.id, file); } catch (upErr) { note += ' (پیوست ارسال نشد: ' + upErr.message + ')'; }
        }
        msg.textContent = note; msg.classList.add('ok');
        form.reset();
        Object.values(missionDates).forEach((dp) => { if (dp) dp.setValue(''); });
        applyMissionUnitUI();
        const box = $('#mission-warning'); if (box) { box.textContent = ''; box.hidden = true; }
        loadMissionList();
      } catch (err) {
        fail(err.message);
      }
    });
    applyMissionUnitUI();
  }

  // ---------- برنامه‌ی هفتگی (D4): ویزارد انتقال ← افزودن تسک ← مرور ← ثبت ----------
  const PLAN_PRIORITY = { low: 'کم', normal: 'عادی', high: 'بالا' };
  // C2: ترتیب نمایش «بالا / عادی / کم»، توضیح هر اولویت و پیام قفل هفته‌ی شروع‌شده
  const PLAN_PRIORITY_ORDER = ['high', 'normal', 'low'];
  const PLAN_PRIORITY_HELP = {
    high: 'تا انجام ندهی یا علتش را ننویسی نمی‌توانی ثبت خروج کنی.',
    normal: 'تا انجام ندهی یا علتش را ننویسی نمی‌توانی ثبت خروج کنی.',
    low: 'ثبت خروج را مسدود نمی‌کند.',
  };
  const PLAN_PRIORITY_NOTE = 'بالا و عادی: تا انجام ندهی یا علتش را ننویسی نمی‌توانی ثبت خروج کنی. کم: ثبت خروج را مسدود نمی‌کند.';
  const PLAN_LOCKED_MSG = 'هفته شروع شده و برنامه‌اش قابل ویرایش نیست.';
  const PLAN_MONTH_CLOSED_MSG = 'این هفته در ماهِ بسته‌شده است و فقط قابل مشاهده است.';
  const planPrio = (p) => (PLAN_PRIORITY[p] ? p : 'normal');
  const planUi = { data: null, tasks: [], carry: new Set(), step: 'tasks', week: 'next', msg: '', busy: false, drafts: {}, focus: null, focusTop: false, board: null, boardMsg: '', boardErr: false, boardBusy: new Set(), collapsed: new Map(), focusCheck: null, rowEls: new Map(), sheet: null, fresh: new Set(), shown: '', editing: null, undo: null, undoTimer: null };

  function planEl(tag, props, ...kids) {
    const e = document.createElement(tag);
    Object.entries(props || {}).forEach(([k, v]) => {
      if (v === undefined || v === null || v === false) return;
      if (k === 'text') e.textContent = v; else if (k === 'class') e.className = v; else if (k === 'on') Object.entries(v).forEach(([ev, fn]) => e.addEventListener(ev, fn)); else e[k] = v;
    });
    kids.flat().forEach((c) => { if (c) e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return e;
  }

  // C2 (فاز ۱۵): رنگ روز از Planner.dayHue (کلاس pl-day-N)؛ بدون Planner هم کار می‌کند. کارت «هر روز / بدون روز مشخص» رنگ خنثی (pl-day-any) دارد.
  const PL = window.Planner || null;
  const dayHueCls = (i) => (i == null ? 'pl-day-any' : (PL ? PL.dayHue(i).cls : `pl-day-${(((i % 7) + 7) % 7) + 1}`));

  // اعتبارسنجی سمت کاربر (سرور دوباره همه‌چیز را چک می‌کند)
  function planValidate(tasks, data) {
    const mine = tasks.filter((t) => !t.isSystem && !t.isUrgent && !t.managerLocked);
    for (let i = 0; i < mine.length; i += 1) {
      const t = mine[i];
      const title = String(t.title || '').trim();
      if (!title) return `عنوان تسک ${i + 1} را بنویسید.`;
      if (title.length > 120) return `عنوان تسک ${i + 1} حداکثر ۱۲۰ نویسه است.`;
      if (String(t.description || '').length > 500) return `توضیح تسک ${i + 1} حداکثر ۵۰۰ نویسه است.`;
    }
    if (data.maxTasks != null && mine.length + tasks.filter((t) => t.managerLocked && !t.isSystem && !t.isUrgent).length > data.maxTasks) return `حداکثر ${data.maxTasks} تسک مجاز است.`;
    return '';
  }

  function planWeekDays(data) {
    const out = [];
    const [y, m, d] = data.weekStart.split('-').map(Number);
    for (let i = 0; i < 7; i += 1) {
      const dt = new Date(Date.UTC(y, m - 1, d + i));
      out.push(dt.toISOString().slice(0, 10));
    }
    return out;
  }

  // C1: روز هفته + تاریخ شمسی برای عنوان کارت («شنبه ۱۲ مهر»)؛ بدون سال چون جا کم است
  function fmtPlanDay(iso) {
    if (J) {
      try {
        const j = J.isoToJalali(iso);
        return `${J.weekdayName(iso)} ${J.toFaDigits(j.jd)} ${J.MONTH_NAMES[j.jm - 1]}`;
      } catch (_) { /* جایگزین */ }
    }
    try {
      return new Date(`${iso}T12:00:00`).toLocaleDateString('fa-IR-u-ca-persian', { weekday: 'long', month: 'long', day: 'numeric' });
    } catch (_) {
      return iso;
    }
  }

  // روزهای هفته با نوع روز از سرور (data.days)؛ اگر سرور نفرستاد همه کاری فرض می‌شود
  const PLAN_DAY_BADGE = { half: 'نیم‌روز', weekend: 'تعطیل', holiday: 'تعطیل رسمی' };
  function planDays(data) {
    const info = new Map((data.days || []).map((d) => [d.date, d]));
    return planWeekDays(data).map((date) => {
      const d = info.get(date) || {};
      return { date, kind: d.kind || 'working', holidayTitle: d.holidayTitle || null };
    });
  }

  // نشان رنگی اولویت (متن + نماد؛ فقط به رنگ متکی نیست)
  function prioBadge(p) {
    const v = planPrio(p);
    return planEl('span', { class: 'prio-badge prio-' + v, text: PLAN_PRIORITY[v] });
  }

  // E2: تسک فوری — برچسب «⚡ فوری» (متن + نماد؛ فقط به رنگ متکی نیست)، تعیین‌کننده و مهلت. همه‌ی متن‌ها با textContent درج می‌شوند.
  const URGENT_LABEL = '⚡ فوری';
  const REMOTE_LABEL = '🏠 دورکاری';
  const isRemoteTask = (t) => !!t && t.systemKey === 'remote_work'; // تسک ثبت‌شده از گزارش پایان دورکاری
  function urgentBadge(t) { return isRemoteTask(t) ? planEl('span', { class: 'urgent-badge remote-badge', text: REMOTE_LABEL }) : planEl('span', { class: 'urgent-badge', text: URGENT_LABEL }); }
  function urgentMetaText(t) {
    const fa = (s) => (J ? J.toFaDigits(String(s)) : String(s));
    const parts = [t.assignedByName ? `از طرف ${t.assignedByName}` : 'از طرف مدیر'];
    if (t.urgentDeadlineTime) parts.push(`مهلت: ساعت ${fa(t.urgentDeadlineTime)}`);
    return parts.join(' · ');
  }
  // A3-۲: تسکی که سرپرست/ادمین اضافه یا ویرایش کرده — «🔒 از طرف سرپرست» (متن + آیکون)، فقط‌خواندنی (بدون ویرایش/حذف/جابه‌جایی)
  const MANAGER_LABEL = '🔒 از طرف سرپرست';
  const MANAGER_CHANGED_MSG = 'سرپرست برنامه‌ی این هفته را تغییر داده است.';
  const isManagerTask = (t) => !!t.managerLocked && !t.isUrgent && !t.isSystem;
  function managerRow(t) {
    return planEl('li', { class: 'day-task day-task-ro day-task-manager' },
      planEl('div', { class: 'day-task-main' }, planEl('span', { class: 'manager-badge', text: MANAGER_LABEL }), prioBadge(t.priority), planEl('span', { class: 'day-task-text', text: t.title }), planEl('span', { class: 'sr-only', text: 'فقط‌خواندنی؛ توسط سرپرست ثبت شده' })),
      t.description ? planEl('div', { class: 'plan-meta', text: t.description }) : null);
  }
  // بنر «سرپرست برنامه را تغییر داده»؛ «متوجه شدم» ⇒ POST /plan/seen و خاموش‌شدن بنر
  function managerBanner(data) {
    const mc = data.managerChange;
    if (!mc || !mc.changed) return null;
    const btn = planEl('button', { type: 'button', class: 'btn secondary', text: 'متوجه شدم' });
    btn.addEventListener('click', async () => {
      try {
        await withBusy(btn, () => api('/plan/seen', { method: 'POST', body: { week: planUi.week } }));
        data.managerChange = { changed: false, count: 0, lastEditedAt: mc.lastEditedAt };
        renderPlan();
      } catch (err) { planUi.msg = err.message; renderPlan(); }
    });
    return planEl('div', { class: 'card manager-banner', role: 'status' },
      planEl('div', { class: 'manager-banner-text' }, planEl('strong', { text: '🔔 ' + MANAGER_CHANGED_MSG }), planEl('span', { text: ` (${(mc.count || 0).toLocaleString('en-US')} تغییر؛ تسک‌های سرپرست با برچسب «${MANAGER_LABEL}» مشخص شده‌اند)` })), btn);
  }
  const urgentFirst = (list) => [...list].sort((a, b) => Number(!!b.isUrgent) - Number(!!a.isUrgent)); // مرتب‌سازی پایدار؛ فوری بالا
  // ردیف فقط‌خواندنیِ تسک فوری (کارمند نمی‌تواند ویرایش/حذف کند)
  function urgentRow(t) {
    return planEl('li', { class: 'day-task day-task-ro day-task-urgent' },
      planEl('div', { class: 'day-task-main' }, urgentBadge(t), planEl('span', { class: 'day-task-text', text: t.title }), planEl('span', { class: 'sr-only', text: 'فقط‌خواندنی' })),
      planEl('div', { class: 'plan-meta', text: urgentMetaText(t) }),
      t.urgentNote ? planEl('div', { class: 'plan-meta', text: t.urgentNote }) : null);
  }

  // H5-ب: تسک واجب/سیستمیِ سرپرست («بررسی گزارش روز قبلِ تیم») — برچسب «🔒 واجب»، فقط‌خواندنی (بدون ویرایش/حذف/جابه‌جایی)،
  // پیشرفت زنده‌ی «۳ از ۴ گزارش مشاهده شد» (محاسبه‌ی سرور در هر بار دریافت برنامه) و دکمه‌ی «مشاهده‌ی گزارش‌ها» که صفحه‌ی teamreports پنل را برای همان روز باز می‌کند.
  const MANDATORY_LABEL = '🔒 واجب';
  const isReviewSysTask = (t) => !!t && t.isSystem && t.systemKey === ((window.DailyReport && window.DailyReport.REVIEW_KEY) || 'review_team_reports');
  const faDigits = (n) => (J ? J.toFaDigits(String(n)) : String(n == null ? '' : n).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[d]));
  function reviewProgressText(r) {
    if (!r) return '';
    if (r.notYet) return `گزارش‌های ${fmtDate(r.reviewDate)} هنوز ثبت نشده‌اند.`;
    if (!r.reportCount) return `گزارشی برای ${fmtDate(r.reviewDate)} ثبت نشده است.`;
    if (r.complete) return `✅ همه‌ی گزارش‌ها مشاهده شد (${faDigits(r.reviewedCount)} از ${faDigits(r.reportCount)})`;
    return `${faDigits(r.reviewedCount)} از ${faDigits(r.reportCount)} گزارش مشاهده شد`;
  }
  // رفتن به صفحه‌ی «گزارش‌های تیم» پنل برای روزِ گزارش‌ها؛ ورود با همان initData (پنل از #tgWebAppData می‌خواند) — بدون دکمه‌ی آبی هم کار می‌کند
  function openTeamReportsPanel(reviewDate) {
    // بله: پنل initData تلگرام ندارد؛ سرور لینک ورود یک‌بارمصرف می‌دهد
    if (baleSession || baleInitData) {
      api('/panel-link', { method: 'POST', body: { reviewDate: reviewDate || null } })
        .then((r) => window.location.assign(r.url))
        .catch((err) => showToast(err.message, true));
      return;
    }
    if (!initData) { showToast('برای باز کردن پنل از دکمه‌ی 📂 منو در بات استفاده کنید.'); return; }
    const go = reviewDate ? `teamreports/${reviewDate}` : 'teamreports';
    window.location.assign(`/admin/?go=${encodeURIComponent(go)}#tgWebAppData=${encodeURIComponent(initData)}`);
  }
  function mandatoryTaskRow(t) {
    const r = t.review || null;
    const kids = [
      planEl('div', { class: 'day-task-main' }, planEl('span', { class: 'mandatory-badge', text: MANDATORY_LABEL }), planEl('span', { class: 'day-task-text', text: t.title }), planEl('span', { class: 'sr-only', text: 'تسک سیستمی؛ فقط‌خواندنی' })),
    ];
    if (r) {
      kids.push(dEl('div', { class: 'plan-meta rv-progress-text', text: reviewProgressText(r), attrs: { role: 'status' } }));
      if (!r.notYet && r.reportCount > 0) {
        const bar = planEl('div', { class: 'rv-progress' }, planEl('div', { class: 'rv-progress-fill' }));
        bar.firstChild.style.width = Math.round((r.reviewedCount / r.reportCount) * 100) + '%';
        bar.setAttribute('role', 'progressbar');
        bar.setAttribute('aria-valuemin', '0');
        bar.setAttribute('aria-valuemax', String(r.reportCount));
        bar.setAttribute('aria-valuenow', String(r.reviewedCount));
        bar.setAttribute('aria-label', 'پیشرفت مشاهده‌ی گزارش‌ها');
        kids.push(bar);
      }
      if (!r.notYet) {
        kids.push(planEl('button', { type: 'button', class: 'btn primary rv-open', text: 'مشاهده‌ی گزارش‌ها', on: { click: () => openReviewInApp(r.reviewDate) } }));
        kids.push(planEl('button', { type: 'button', class: 'btn secondary rv-open', text: 'بازکردن در پنل', on: { click: () => openTeamReportsPanel(r.reviewDate) } }));
      }
    }
    return planEl('li', { class: 'day-task day-task-ro day-task-mandatory' }, kids);
  }

  // C2: نمای فقط‌خواندنی برنامه (هفته‌ی ثبت‌شده/شروع‌شده/ماه بسته) با همان ظاهر کارت‌ها؛ هیچ کنترل فعالی ندارد
  function planReadonlyBoard(data) {
    const days = planDays(data);
    const dayDates = new Set(days.map((d) => d.date));
    const rows = (list) => urgentFirst(list).map((t) => t.isUrgent ? urgentRow(t) : isManagerTask(t) ? managerRow(t) : (isReviewSysTask(t) ? mandatoryTaskRow(t) : planEl('li', { class: 'day-task day-task-ro' },
      t.isSystem ? planEl('span', { class: 'plan-sys', text: 'تسک خودکار: ' + t.title })
        : [planEl('div', { class: 'day-task-main' }, prioBadge(t.priority), planEl('span', { class: 'day-task-text', text: t.title })),
          t.description ? planEl('div', { class: 'plan-meta', text: t.description }) : null])));
    let seq = 0;
    const card = (titleText, badge, list, hue) => {
      seq += 1;
      const section = planEl('section', { class: `day-card day-card-ro pl-day ${dayHueCls(hue)}` },
        planEl('div', { class: 'day-card-head' }, planEl('h4', { class: 'day-card-title pl-day-title', id: 'plan-ro-' + seq, text: titleText }), badge ? planEl('span', { class: 'day-badge', text: badge }) : null),
        planEl('ul', { class: 'day-list' }, rows(list)));
      section.setAttribute('aria-labelledby', 'plan-ro-' + seq);
      return section;
    };
    const cards = [];
    const general = data.tasks.filter((t) => !t.plannedDate || !dayDates.has(t.plannedDate));
    if (general.length) cards.push(card('🔁 روتین روزانه (هر روز)', '', general, null));
    days.forEach((d, di) => {
      const list = data.tasks.filter((t) => t.plannedDate === d.date);
      if (list.length) cards.push(card(fmtPlanDay(d.date), PLAN_DAY_BADGE[d.kind] || '', list, di));
    });
    if (!cards.length) return planEl('div', { class: 'empty', role: 'status', text: 'تسکی در این برنامه ثبت نشده است.' });
    return planEl('div', { class: 'pl-board' }, cards);
  }

  // ---------- C2 (فاز ۱۵): تخته‌ی هفته‌ی جاری (فقط‌خواندنی + تیک مستقیم تا امروز) ----------
  // داده از GET /week-board؛ تیک با POST /daily-report و برداشتن تیک با POST /daily-report/undo (همان APIهای A1/A4). سرور دوباره همه‌چیز را اعتبارسنجی می‌کند؛ این‌جا فقط راهنمای UI است.
  const BOARD_REVIEW_WHY = 'با مشاهده‌ی گزارش‌ها انجام می‌شود.';
  const BOARD_FUTURE_WHY = 'روز آینده هنوز نرسیده است.';

  async function refreshBoard() {
    planUi.board = await api('/week-board?week=' + planUi.week);
  }

  // تیک/برداشتن تیک یک تسک؛ خطا ⇒ UI بدون تغییر + پیام سرور؛ ALREADY_ANSWERED ⇒ مدل تازه گرفته می‌شود.
  async function boardToggle(task, day) {
    const key = `${task.id}:${day.date}`;
    if (planUi.boardBusy.has(key)) return;
    const board = planUi.board;
    const wasDone = task.status === 'done';
    const date = day.date !== board.today ? day.date : undefined; // امروز ⇒ بدون date (مثل D1)
    planUi.boardBusy.add(key);
    planUi.boardMsg = 'در حال ذخیره…'; planUi.boardErr = false; planUi.focusCheck = key;
    renderPlan();
    try {
      if (wasDone) await api('/daily-report/undo', { method: 'POST', body: { taskId: task.id, date } });
      else {
        const r = await api('/daily-report', { method: 'POST', body: { answers: [{ taskId: task.id, status: 'done' }], date } });
        cheer(r);
      }
      planUi.boardMsg = wasDone ? 'تیک برداشته شد.' : 'ثبت شد: انجام شد ✓';
      planUi.boardErr = false;
      await refreshBoard();
    } catch (err) {
      planUi.boardErr = true;
      if (err.data && err.data.code === 'ALREADY_ANSWERED') {
        planUi.boardMsg = 'این تسک قبلاً پاسخ داده شده بود؛ فهرست تازه شد.';
        try { await refreshBoard(); } catch (_) { /* همان مدل قبلی می‌ماند */ }
      } else planUi.boardMsg = err.message || 'ذخیره نشد.';
    } finally {
      planUi.boardBusy.delete(key);
    }
    renderPlan();
  }

  function boardRow(task, day, board) {
    const meta = PL.statusMeta(task.status);
    const isDone = task.status === 'done';
    const review = PL.isReview(task);
    const key = `${task.id}:${day.date}`;
    let why = '';
    if (review) why = BOARD_REVIEW_WHY;
    else if (day.isFuture) why = BOARD_FUTURE_WHY;
    else if (!isDone && task.status !== 'pending') why = `پاسخ ثبت‌شده: ${meta.label}`;
    else if (isDone && task.canUndo === false) why = 'پاسخ این تسک قابل برداشتن نیست.';
    const busy = planUi.boardBusy.has(key);
    const check = planEl('button', { type: 'button', class: 'pl-check', disabled: !!why || busy });
    check.setAttribute('role', 'checkbox');
    check.setAttribute('aria-checked', isDone ? 'true' : 'false');
    check.setAttribute('aria-label', `${task.title}${why ? ` — ${why}` : (isDone ? ' — انجام شده؛ برای برداشتن تیک بزنید' : ' — انجام نشده؛ برای ثبت انجام بزنید')}`);
    if (why) check.title = why;
    check.appendChild(planEl('span', { class: 'pl-tick', text: isDone ? '✓' : '' }));
    check.appendChild(planEl('span', { class: 'sr-only', text: isDone ? 'انجام شد' : 'انجام نشده' }));
    check.addEventListener('click', () => boardToggle(task, day));
    if (planUi.focusCheck === key) { planUi.focusCheck = null; setTimeout(() => { if (typeof check.focus === 'function') check.focus(); }, 0); }

    const statusText = task.rescheduleTo && task.rescheduleTo !== 'drop' ? `${meta.icon} ${meta.label} به ${fmtDate(task.rescheduleTo)}` : `${meta.icon} ${meta.label}`;
    const chipDefs = PL.chipsFor(task, { today: board.today, fmtDate, carryMax: board.taskCarryMaxTimes });
    const limited = chipDefs.some((c) => c.key === 'carry-limit');
    const chips = chipDefs.map((c) => planEl('span', { class: `pl-chip ${c.cls}`, text: c.label }));
    const main = planEl('button', { type: 'button', class: 'pl-row-main' },
      planEl('span', { class: 'pl-row-title', text: task.title }),
      planEl('span', { class: `pl-row-status ${meta.cls}`, text: statusText }),
      isDone && task.note ? planEl('span', { class: 'pl-row-note', text: `توضیح: ${task.note}` }) : null,
      chips.length ? planEl('span', { class: 'pl-chips' }, chips) : null);
    main.dataset.taskId = String(task.id);
    main.setAttribute('aria-haspopup', 'dialog');
    main.addEventListener('click', () => openTaskSheet(task.id, day.date));
    planUi.rowEls.set(key, main);
    return planEl('li', { class: `pl-row${isDone ? ' is-done' : ''}${limited ? ' is-carry-limit' : ''}` }, main, check);
  }

  function planBoard(board) {
    planUi.rowEls = new Map();
    const faN = (n) => faDigits(n);
    const p = board.progress || { done: 0, total: 0, percent: null };
    const workDays = board.days.filter((d) => d.isWorkingDay).length;
    const summary = planEl('div', { class: 'card pl-summary' },
      planEl('div', { class: 'pl-summary-title', text: 'خلاصه‌ی هفته' }),
      planEl('div', { class: 'plan-meta', text: `روز کاری: ${faN(workDays)}` }));
    if (p.total) {
      const bar = planEl('progress', { class: 'pl-progress-bar', max: p.total, value: p.done });
      bar.setAttribute('aria-label', 'پیشرفت هفته');
      summary.appendChild(planEl('div', { class: 'pl-progress' }, bar,
        planEl('span', { class: 'pl-progress-text', text: `${PL.progressText(p)}${p.percent != null ? ` · ${faN(p.percent)}٪` : ''}` })));
    } else summary.appendChild(planEl('div', { class: 'plan-meta', text: 'تسکی برای شمارش پیشرفت ثبت نشده است.' }));

    const live = planEl('div', { class: 'pl-sheet-live' + (planUi.boardErr ? ' is-err' : ''), text: planUi.boardMsg });
    live.setAttribute('role', planUi.boardErr ? 'alert' : 'status');
    live.setAttribute('aria-live', 'polite');

    const cards = board.days.map((d, i) => {
      const collapsed = planUi.collapsed.has(d.date) ? planUi.collapsed.get(d.date) : !d.isToday;
      const listId = `pl-list-${d.date}`;
      const title = planEl('h4', { class: 'pl-day-title', id: `pl-day-${d.date}` }, planEl('span', { text: fmtPlanDay(d.date) }), d.isToday ? planEl('span', { class: 'pl-today-badge', text: 'امروز' }) : null);
      const metaBits = [PLAN_DAY_BADGE[d.kind] || '', d.hours && d.hours.startTime ? `ساعت ${faDigits(d.hours.startTime)}–${faDigits(d.hours.endTime || '')}` : '', d.total ? `${faN(d.done)} از ${faN(d.total)} انجام شد` : ''].filter(Boolean);
      const sec = planEl('section', { class: '' });
      const setCls = (c) => { sec.className = `pl-day ${dayHueCls(i)}${d.isToday ? ' is-today' : ''}${c ? ' is-collapsed' : ''}`; };
      setCls(collapsed);
      sec.setAttribute('aria-labelledby', `pl-day-${d.date}`);
      const toggle = planEl('button', { type: 'button', class: 'pl-day-toggle' });
      const syncToggle = (c) => { toggle.textContent = `${c ? 'نمایش' : 'پنهان‌کردن'} تسک‌ها (${faN(d.tasks.length)})`; toggle.setAttribute('aria-expanded', c ? 'false' : 'true'); };
      toggle.setAttribute('aria-controls', listId);
      syncToggle(collapsed);
      toggle.addEventListener('click', () => {
        const next = !(planUi.collapsed.has(d.date) ? planUi.collapsed.get(d.date) : !d.isToday);
        planUi.collapsed.set(d.date, next); setCls(next); syncToggle(next);
      });
      const list = planEl('ul', { class: 'pl-list', id: listId }, urgentFirst(d.tasks).map((t) => boardRow(t, d, board)));
      sec.appendChild(title);
      sec.appendChild(planEl('p', { class: 'pl-day-meta', text: metaBits.join(' · ') }));
      if (d.tasks.length) { sec.appendChild(toggle); sec.appendChild(list); } else sec.appendChild(planEl('p', { class: 'day-empty pl-day-meta', text: 'تسکی ندارد.' }));
      return sec;
    });
    return planEl('div', { class: 'pl-weekboard' }, summary, live, planEl('div', { class: 'pl-board' }, cards));
  }

  // ---------- C3/D2 (فاز ۱۵): شیت «جزئیات تسک» و انتقال (الگوی #break-sheet) ----------
  // مدل از Planner.detailModel (فلگ‌های دکمه‌ها فقط راهنمای UI؛ سرور دوباره اعتبارسنجی می‌کند). عمل‌ها با همان APIهای A1/A3/A4.
  // شیت از دو جا باز می‌شود: تخته‌ی هفته‌ی جاری (src='board'؛ داده‌ی planUi.board) و «امروزِ من» (src='myday'؛ داده‌ی myDay.model).
  const SHEET_ACTIONS = [['done', '✓ انجام شد'], ['move', '↪ انتقال'], ['undo', '↩ برداشتن پاسخ'], ['edit', '✎ ویرایش'], ['remove', '🗑 حذف']];
  const MOVE_MAX_DAYS = 60; // فقط راهنمای UI؛ سقف واقعی را سرور اعتبارسنجی می‌کند (MAX_RESCHEDULE_DAYS)
  const UNDO_BAR_MS = 8000;
  const moveCal = { map: new Map(), loading: null }; // تقویمِ شناخته‌شده برای هشدار نرمِ روز مقصد (روز ⇒ { isWorkingDay, kind, holidayTitle })
  const cheer = (r) => { const t = DR ? DR.encouragementOf(r) : ''; if (t) showToast(t); }; // پیام تشویقیِ سرور (رشته‌ی متنی، نه شیء)

  const sheetRoot = () => $('#pl-sheet');
  const sheetIsMyDay = () => !!planUi.sheet && planUi.sheet.src === 'myday';
  function sheetTask() {
    const sh = planUi.sheet;
    if (!sh) return null;
    if (sh.src === 'myday') {
      const t = PL && myDay.model ? PL.findInModel(myDay.model, sh.id) : null;
      return t ? { task: t, day: { date: myDay.model.date, isToday: true, isFuture: false } } : null;
    }
    if (!planUi.board) return null;
    const day = planUi.board.days.find((d) => d.date === sh.date);
    const task = day ? day.tasks.find((t) => t.id === sh.id) : null;
    return task ? { task, day } : null;
  }
  const sheetToday = () => (sheetIsMyDay() ? (myDay.model && myDay.model.today) : (planUi.board && planUi.board.today));
  const sheetDateParam = (day) => (sheetIsMyDay() || !planUi.board || day.date === planUi.board.today ? undefined : day.date); // امروز ⇒ بدون date
  const sheetRefresh = () => (sheetIsMyDay() ? refreshMyDay() : refreshBoard());
  const sheetRerender = () => (sheetIsMyDay() ? renderMyDay() : renderPlan());

  function openTaskSheet(id, date, opts = {}) {
    const root = sheetRoot();
    if (!root || !PL) return;
    const src = opts.src === 'myday' ? 'myday' : 'board';
    planUi.sheet = { id, date, src, editing: false, confirmRemove: false, moving: false, move: null, next: null, nextTried: false, refs: {}, msg: '', err: false, busy: false, returnKey: src === 'myday' ? `d:${id}` : `${id}:${date}` };
    if (opts.moving) beginMove();
    renderSheet();
    root.classList.remove('hidden');
    if (typeof document.addEventListener === 'function') document.addEventListener('keydown', onSheetKey, true);
    const box = $('#pl-sheet-box');
    if (box && typeof box.focus === 'function') box.focus();
  }

  function closeTaskSheet() {
    const root = sheetRoot();
    const sh = planUi.sheet;
    planUi.sheet = null;
    if (root) root.classList.add('hidden');
    if (typeof document.removeEventListener === 'function') document.removeEventListener('keydown', onSheetKey, true);
    const back = sh ? planUi.rowEls.get(sh.returnKey) : null;
    if (back && typeof back.focus === 'function') back.focus();
  }

  function onSheetKey(ev) {
    const root = sheetRoot();
    if (!planUi.sheet || !root) return;
    if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); closeTaskSheet(); return; }
    if (ev.key !== 'Tab' || typeof root.querySelectorAll !== 'function') return;
    const items = Array.from(root.querySelectorAll('button:not([disabled]), textarea, input'));
    if (!items.length) return;
    const first = items[0]; const last = items[items.length - 1]; const active = document.activeElement;
    if (!root.contains(active)) { ev.preventDefault(); first.focus(); }
    else if (ev.shiftKey && active === first) { ev.preventDefault(); last.focus(); }
    else if (!ev.shiftKey && active === last) { ev.preventDefault(); first.focus(); }
  }

  // اجرای یک عمل روی تسکِ شیت؛ موفق ⇒ داده‌ی تازه + بازسازی شیت (یا onOk)؛ ALREADY_ANSWERED ⇒ تازه‌سازی؛ خطا ⇒ پیام سرور و شیت باز می‌ماند
  async function sheetRun(op, okMsg, onOk) {
    const sh = planUi.sheet;
    if (!sh || sh.busy) return;
    sh.busy = true; sh.msg = 'در حال ذخیره…'; sh.err = false;
    renderSheet();
    try {
      await op();
      if (planUi.sheet !== sh) return;
      sh.msg = okMsg; sh.err = false; sh.editing = false; sh.confirmRemove = false;
      await sheetRefresh();
    } catch (err) {
      if (planUi.sheet !== sh) return;
      sh.err = true;
      if (err.data && err.data.code === 'ALREADY_ANSWERED') {
        sh.msg = 'این تسک قبلاً پاسخ داده شده بود؛ فهرست تازه شد.';
        try { await sheetRefresh(); } catch (_) { /* همان مدل قبلی */ }
      } else sh.msg = err.message || 'ذخیره نشد.';
    }
    if (planUi.sheet !== sh) return;
    sh.busy = false;
    sheetRerender();
    if (!sh.err && typeof onOk === 'function') { onOk(sh); return; }
    if (!sheetTask()) { closeTaskSheet(); showToast(sh.err ? sh.msg : okMsg); return; } // تسک دیگر در این روز نیست (حذف شد)
    renderSheet();
  }

  function sheetAction(kind) {
    const cur = sheetTask(); const sh = planUi.sheet;
    if (!cur || !sh) return;
    const { task, day } = cur; const date = sheetDateParam(day);
    if (kind === 'done') return sheetRun(async () => {
      const r = await api('/daily-report', { method: 'POST', body: { answers: [{ taskId: task.id, status: 'done' }], date } });
      cheer(r);
    }, 'ثبت شد: انجام شد ✓');
    if (kind === 'undo') return sheetRun(() => api('/daily-report/undo', { method: 'POST', body: { taskId: task.id, date } }), 'پاسخ برداشته شد.');
    if (kind === 'move') { beginMove(); sh.msg = ''; sh.err = false; renderSheet(); ensureMoveNext(sh); return; }
    if (kind === 'edit') { sh.editing = true; sh.confirmRemove = false; sh.msg = ''; renderSheet(); return; }
    if (kind === 'remove') {
      if (!sh.confirmRemove) { sh.confirmRemove = true; sh.msg = 'برای حذف دوباره بزنید «تأیید حذف».'; sh.err = false; renderSheet(); return; }
      return sheetRun(() => api('/my-urgent/' + task.id, { method: 'DELETE' }), 'تسک فوری حذف شد.');
    }
  }

  // ---------- D2: انتقال (فردا / تاریخ مشخص) داخل شیت ----------
  // قاعده‌ی سرور: انتقال = نیمه‌کاره/انجام‌نشده + علت الزامی (همان ویزارد گزارش). اعتبارسنجی با DailyReport.validateAnswer و بدنه با toApiAnswer (منبع واحد).
  function detailCtx(task, day) {
    return { today: sheetToday(), date: day.date, fmtDate, editable: true, carryMax: sheetIsMyDay() && myDay.model ? myDay.model.carryMax : (Number(planUi.board && planUi.board.taskCarryMaxTimes) || 0) };
  }

  function beginMove() {
    const sh = planUi.sheet; const cur = sheetTask();
    if (!sh || !cur || !PL || !DR) return;
    const a = PL.detailModel(cur.task, detailCtx(cur.task, cur.day)).actions.move;
    if (!a || !a.enabled) return; // دکمه‌ی غیرفعال (علتش در شیت دیده می‌شود)
    const draft = DR.emptyAnswer();
    draft.status = 'not_done';
    sh.moving = true; sh.move = draft; sh.refs = {};
    if (!sheetIsMyDay() && planUi.board) seedMoveCal(planUi.board.days);
  }

  function seedMoveCal(list) {
    (list || []).forEach((d) => { if (d && d.date) moveCal.map.set(d.date, { isWorkingDay: d.isWorkingDay, kind: d.kind, holidayTitle: d.holidayTitle || null }); });
  }

  // تقویمِ این هفته و هفته‌ی بعد (best-effort؛ فقط برای هشدار نرم). شکست ⇒ بی‌صدا بدون هشدار.
  function ensureMoveCalendar(sh) {
    if (!moveCal.loading) {
      moveCal.loading = Promise.all(['current', 'next'].map((w) => api('/week-board?week=' + w).then((b) => seedMoveCal(b && b.days)).catch(() => {})));
    }
    moveCal.loading.then(() => { if (planUi.sheet === sh) updateMoveWarn(sh); });
  }

  // «فردا» = روز کاریِ بعدیِ سرور؛ در «امروزِ من» همراه /daily-tasks می‌آید، در تخته‌ی هفته با یک GET جدا (best-effort)
  const moveNextOf = (sh) => (sh.src === 'myday' ? (myDay.model && myDay.model.nextWorkingDay) : sh.next);
  async function ensureMoveNext(sh) {
    if (sh.src === 'myday' || sh.next || sh.nextTried) return;
    sh.nextTried = true;
    try {
      const cur = sheetTask();
      const dp = cur ? sheetDateParam(cur.day) : undefined;
      const d = await api('/daily-tasks' + (dp ? `?date=${encodeURIComponent(dp)}` : ''));
      if (planUi.sheet !== sh) return;
      sh.next = d && d.nextWorkingDay ? d.nextWorkingDay : null;
      if (sh.refs && sh.refs.next && sh.next) sh.refs.next.textContent = PL.moveOptions(null, { nextWorkingDay: sh.next, fmtDate })[0].label;
    } catch (_) { /* برچسب عمومی «فردا (روز کاریِ بعدی)» می‌ماند؛ سرور تاریخ را خودش می‌گذارد */ }
  }

  function updateMoveWarn(sh) {
    const el = sh.refs && sh.refs.warn;
    const mv = sh.move;
    if (!el || !mv) return;
    el.textContent = mv.resType === 'date' ? PL.moveWarning(mv.resDate, moveCal.map.get(mv.resDate), fmtDate) : '';
  }

  // انتخاب تاریخ: JalaliDatepicker (همان فرم مرخصی)؛ نبودش/خطایش ⇒ input بومی type=date. مقدار همیشه میلادی YYYY-MM-DD است.
  function moveDateControl(sh, mv) {
    const base = sheetToday();
    const min = PL.shiftDate(base, 1); const max = PL.shiftDate(base, MOVE_MAX_DAYS);
    const input = planEl('input', { type: DP ? 'text' : 'date', class: 'pl-field', id: 'pl-move-date', dir: 'ltr', placeholder: 'تاریخ انتقال' });
    input.setAttribute('aria-label', 'تاریخ انتقال');
    const pick = (iso) => { mv.resDate = iso || ''; updateMoveWarn(sh); };
    let attached = false;
    if (DP) {
      try { DP.attach(input, { min, max, value: mv.resDate || '', onChange: pick }); attached = true; } catch (_) { input.type = 'date'; }
    }
    if (!attached) {
      input.min = min; input.max = max; input.value = mv.resDate || '';
      input.addEventListener('change', () => pick(input.value));
    }
    return input;
  }

  function toggleBtn(text, pressed, onClick, disabled) {
    const b = planEl('button', { type: 'button', text, disabled: !!disabled });
    b.setAttribute('aria-pressed', pressed ? 'true' : 'false');
    b.addEventListener('click', onClick);
    return b;
  }

  function renderMovePanel(body, task, sh) {
    const mv = sh.move;
    const redo = () => { sh.msg = ''; sh.err = false; renderSheet(); };
    body.appendChild(planEl('h3', { class: 'pl-move-title', id: 'pl-move-title', text: 'انتقال تسک' }));
    const wrap = planEl('div', { class: 'pl-move-choices' });
    wrap.setAttribute('role', 'group');
    wrap.setAttribute('aria-labelledby', 'pl-move-title');

    // وضعیت (انتقالِ تسک یعنی کار تمام نشده)
    const st = planEl('div', { class: 'pl-reasons' }, PL.MOVE_STATUSES.map((o) => toggleBtn(o.label, mv.status === o.value, () => { mv.status = o.value; redo(); }, sh.busy)));
    st.setAttribute('role', 'group'); st.setAttribute('aria-label', 'وضعیت تسک');
    wrap.appendChild(st);

    // علت
    const why = planEl('div', { class: 'pl-reasons' }, DR.REASONS.map((r) => toggleBtn(r.label, mv.reasonCode === r.value, () => { mv.reasonCode = r.value; redo(); }, sh.busy)));
    why.setAttribute('role', 'group'); why.setAttribute('aria-label', 'علت انتقال');
    wrap.appendChild(why);
    const rt = planEl('textarea', { class: 'pl-field', dir: 'auto', rows: 2, maxLength: DR.LIMITS.reasonText, id: 'pl-move-reason', value: mv.reasonText, placeholder: 'توضیح علت (برای «سایر» حداقل ۵ نویسه)' });
    rt.setAttribute('aria-label', 'توضیح علت');
    rt.addEventListener('input', () => { mv.reasonText = rt.value; });
    wrap.appendChild(rt);

    // مقصد: دو گزینه‌ی بزرگ
    const dest = planEl('div', { class: 'pl-sheet-actions pl-move-dest' });
    dest.setAttribute('role', 'group'); dest.setAttribute('aria-label', 'مقصد انتقال');
    const opts = PL.moveOptions(task, { nextWorkingDay: moveNextOf(sh), fmtDate });
    opts.forEach((o) => {
      const b = toggleBtn(o.label, mv.resType === o.value, () => { mv.resType = o.value; if (o.value === 'date') ensureMoveCalendar(sh); redo(); }, sh.busy);
      b.className = 'pl-btn pl-dest';
      b.dataset.dest = o.value;
      if (o.value === 'tomorrow') sh.refs.next = b;
      dest.appendChild(b);
    });
    wrap.appendChild(dest);
    if (mv.resType === 'date') wrap.appendChild(moveDateControl(sh, mv));
    const warn = planEl('p', { class: 'pl-why pl-move-warn' });
    warn.setAttribute('role', 'status');
    sh.refs.warn = warn;
    wrap.appendChild(warn);
    updateMoveWarn(sh);
    body.appendChild(wrap);

    const bar = planEl('div', { class: 'pl-sheet-actions' });
    const go = planEl('button', { type: 'button', class: 'pl-btn pl-primary', text: 'ثبت انتقال', disabled: sh.busy });
    go.addEventListener('click', submitMove);
    const back = planEl('button', { type: 'button', class: 'pl-btn', text: 'بازگشت', disabled: sh.busy });
    back.addEventListener('click', () => { sh.moving = false; sh.move = null; sh.msg = ''; sh.err = false; renderSheet(); });
    bar.appendChild(go); bar.appendChild(back);
    body.appendChild(bar);
  }

  function submitMove() {
    const cur = sheetTask(); const sh = planUi.sheet;
    if (!cur || !sh || !sh.move || sh.busy) return;
    const { task, day } = cur;
    const err = DR.validateAnswer(sh.move, DR.taskOpts(task, { today: sheetToday() }));
    if (err) { sh.msg = err; sh.err = true; renderSheet(); return; }
    const answer = DR.toApiAnswer(task.id, sh.move, { reviewTask: DR.isReviewTask(task) });
    const date = sheetDateParam(day);
    const info = { id: task.id, title: task.title, src: sh.src, date };
    sheetRun(() => api('/daily-report', { method: 'POST', body: { answers: [answer], date } }), 'انتقال ثبت شد.', () => {
      const now = sheetTask();
      const to = now && now.task ? now.task.rescheduleTo : null;
      closeTaskSheet();
      offerUndo(info, PL.movedText(info.title, to && to !== 'drop' ? to : null, fmtDate));
    });
  }

  // ---------- نوار «واگرد» چند‌ثانیه‌ای بعد از انتقال ----------
  function hideUndoBar() {
    if (state.undoTimer) { clearTimeout(state.undoTimer); state.undoTimer = null; }
    const box = $('#pl-undo');
    if (box) { box.classList.add('hidden'); box.textContent = ''; }
  }
  function offerUndo(info, text) {
    const box = $('#pl-undo');
    if (!box) { showToast(text); return; }
    hideUndoBar();
    const msg = planEl('span', { class: 'pl-undo-text', text });
    const btn = planEl('button', { type: 'button', class: 'pl-btn', text: '↩ واگرد' });
    btn.setAttribute('aria-label', `واگرد انتقال «${info.title}»`);
    btn.addEventListener('click', () => undoMove(info));
    box.appendChild(msg); box.appendChild(btn);
    box.classList.remove('hidden');
    state.undoTimer = setTimeout(hideUndoBar, UNDO_BAR_MS);
    if (state.undoTimer && typeof state.undoTimer.unref === 'function') state.undoTimer.unref();
  }
  async function undoMove(info) {
    hideUndoBar();
    try {
      await api('/daily-report/undo', { method: 'POST', body: { taskId: info.id, date: info.date } });
      showToast('انتقال واگرد شد.');
    } catch (err) { showToast(err.message || 'واگرد انجام نشد.', true); }
    try {
      if (info.src === 'myday') { await refreshMyDay(); renderMyDay(); } else if (planUi.board) { await refreshBoard(); renderPlan(); }
    } catch (_) { /* با باز کردن دوباره‌ی صفحه تازه می‌شود */ }
  }

  function renderSheet() {
    const body = $('#pl-sheet-body');
    const sh = planUi.sheet; const cur = sheetTask();
    if (!body || !sh || !cur) return;
    const { task, day } = cur;
    const model = PL.detailModel(task, detailCtx(task, day));
    const keepNote = body.querySelector ? body.querySelector('#pl-note') : null;
    const noteDraft = keepNote && typeof keepNote.value === 'string' ? keepNote.value : null; // متن تایپ‌شده با بازسازی (مثل ALREADY_ANSWERED) نپرد
    body.innerHTML = '';
    body.appendChild(planEl('h2', { class: 'sheet-title pl-row-title', id: 'pl-sheet-title', text: model.title }));
    if (model.chips.length) body.appendChild(planEl('div', { class: 'pl-chips' }, model.chips.map((c) => planEl('span', { class: `pl-chip ${c.cls}`, text: c.label }))));
    body.appendChild(planEl('p', { class: `pl-row-status ${model.statusMeta.cls}`, text: `${model.statusMeta.icon} ${model.statusMeta.label}` }));
    if (sh.moving && sh.move && model.actions.move && model.actions.move.enabled) {
      renderMovePanel(body, task, sh);
    } else {
      sh.moving = false;
      body.appendChild(planEl('p', { class: 'pl-sheet-desc', text: model.description || 'توضیحی برای این تسک ثبت نشده است.' }));
      const dl = planEl('dl', { class: 'pl-sheet-rows' });
      model.rows.filter((r) => r.key !== 'status').forEach((r) => { dl.appendChild(planEl('dt', { text: r.label })); dl.appendChild(planEl('dd', { text: r.value })); });
      body.appendChild(dl);

      if (sh.editing && model.actions.edit && model.actions.edit.enabled) {
        const title = planEl('input', { type: 'text', class: 'pl-field', dir: 'auto', maxLength: 120, value: task.title, id: 'pl-edit-title' });
        title.setAttribute('aria-label', 'عنوان تسک فوری');
        const desc = planEl('textarea', { class: 'pl-field', dir: 'auto', rows: 3, maxLength: 500, value: task.description || '', id: 'pl-edit-desc' });
        desc.setAttribute('aria-label', 'توضیح تسک فوری');
        const save = planEl('button', { type: 'button', class: 'pl-btn pl-primary', text: 'ذخیره', disabled: sh.busy });
        save.addEventListener('click', () => sheetRun(() => api('/my-urgent/' + task.id, { method: 'PATCH', body: { title: title.value, description: desc.value } }), 'تسک فوری ویرایش شد.'));
        const cancel = planEl('button', { type: 'button', class: 'pl-btn', text: 'انصراف از ویرایش', disabled: sh.busy });
        cancel.addEventListener('click', () => { sh.editing = false; sh.msg = ''; renderSheet(); });
        body.appendChild(planEl('div', { class: 'pl-move-choices' }, title, desc, planEl('div', { class: 'pl-sheet-actions' }, save, cancel)));
      } else {
        if (model.noteEditable) {
          const ta = planEl('textarea', { class: 'pl-field', dir: 'auto', rows: 3, maxLength: 500, id: 'pl-note', value: noteDraft !== null ? noteDraft : (model.note || ''), placeholder: 'توضیح انجام (اختیاری)' });
          ta.setAttribute('aria-label', 'توضیح انجام');
          const saveNote = planEl('button', { type: 'button', class: 'pl-btn', text: 'ثبت توضیح', disabled: sh.busy });
          saveNote.addEventListener('click', () => sheetRun(() => api('/daily-report/note', { method: 'PATCH', body: { taskId: task.id, date: sheetDateParam(day), note: ta.value } }), 'توضیح ذخیره شد.'));
          body.appendChild(planEl('div', { class: 'pl-note-box' }, ta, saveNote));
        } else if (model.note) {
          body.appendChild(planEl('p', { class: 'pl-sheet-desc', text: `توضیح انجام: ${model.note}` }));
        }
        const bar = planEl('div', { class: 'pl-sheet-actions' });
        SHEET_ACTIONS.forEach(([k, label]) => {
          const a = model.actions[k];
          if (!a) return;
          const text = k === 'remove' && sh.confirmRemove ? 'تأیید حذف' : label;
          const b = planEl('button', { type: 'button', class: `pl-btn${k === 'done' ? ' pl-primary' : ''}${k === 'remove' ? ' pl-danger' : ''}`, text, disabled: !a.enabled || sh.busy });
          b.dataset.action = k;
          if (!a.enabled) b.setAttribute('aria-describedby', `pl-why-${k}`);
          b.addEventListener('click', () => sheetAction(k));
          bar.appendChild(b);
          if (!a.enabled && a.reason) bar.appendChild(planEl('span', { class: 'pl-why', id: `pl-why-${k}`, text: a.reason }));
        });
        body.appendChild(bar);
      }
    }
    const live = planEl('div', { class: 'pl-sheet-live' + (sh.err ? ' is-err' : ''), text: sh.msg });
    live.setAttribute('role', sh.err ? 'alert' : 'status');
    live.setAttribute('aria-live', 'polite');
    body.appendChild(live);
    const close = planEl('button', { type: 'button', class: 'sheet-cancel', id: 'pl-sheet-close', text: 'بستن' });
    close.addEventListener('click', closeTaskSheet);
    body.appendChild(close);
  }

  // لمس پس‌زمینه‌ی بیرون از شیت ⇒ بستن
  (function bindSheetBackdrop() {
    const root = sheetRoot();
    if (root && typeof root.addEventListener === 'function') root.addEventListener('click', (ev) => { if (ev.target === root) closeTaskSheet(); });
  }());

  // ---------- D1 (فاز ۱۵): «امروزِ من» — صفحه‌ی تیک‌محور با دو لیست ----------
  // داده از GET /daily-tasks (Planner.myDayModel). تیک = POST /daily-report با فقط همان تسک؛ برداشتن تیک = POST /daily-report/undo؛
  // توضیح انجام = PATCH /daily-report/note (بدون مسدودکردن). هیچ سؤال/بنر/۴۰۹ الزامی در کار نیست؛ همه‌چیز داوطلبانه است.
  // در حالت دورکاری این نما عمداً در REMOTE_VIEWS نیست (تصمیم در docs/DOCUMENTATION.md).
  const myDay = {
    model: null, seg: 'pending', otherOpen: false, lateOpen: false, backfill: [], hours: '', msg: '', err: false,
    busy: new Set(), noteBusy: new Set(), noteOpen: new Set(), drafts: new Map(), checkEls: new Map(), noteEls: new Map(),
    focusKey: null, focusNote: null, liveEl: null, rendering: false, extraOpen: false, extraBusy: false,
  };

  function applyMyDay(d) {
    myDay.model = PL.myDayModel(d);
    const doneIds = new Set(myDay.model.done.map((t) => t.id));
    [...myDay.noteOpen].forEach((id) => { if (!doneIds.has(id)) myDay.noteOpen.delete(id); });
    [...myDay.drafts.keys()].forEach((id) => { if (!doneIds.has(id)) myDay.drafts.delete(id); });
  }
  async function refreshMyDay() { applyMyDay(await api('/daily-tasks')); }
  // پاسخِ POST/PATCH/undo خودش فهرست تازه را دارد؛ نبودش ⇒ یک GET
  async function freshMyDay(r) { if (r && Array.isArray(r.tasks) && Array.isArray(r.answered)) applyMyDay(r); else await refreshMyDay(); }

  function setMyMsg(text, isErr) {
    myDay.msg = text; myDay.err = !!isErr;
    const el = myDay.liveEl;
    if (el) { el.textContent = text; el.className = 'pl-sheet-live' + (isErr ? ' is-err' : ''); el.setAttribute('role', isErr ? 'alert' : 'status'); }
  }

  // «امروزِ من» هم صفحه‌ی خودش را دارد و هم داخل نمای دورکاری جاسازی می‌شود
  const myDayBodyEl = () => (state.currentView === 'remote' ? $('#remote-tasks') : $('#myday-body'));

  async function loadMyDay() {
    const body = myDayBodyEl();
    if (!body) return;
    if (!PL || !DR) { renderEmpty(body, 'این صفحه در این نسخه در دسترس نیست.'); return; }
    myDay.msg = ''; myDay.err = false; myDay.seg = 'pending'; myDay.lateOpen = false;
    myDay.noteOpen = new Set(); myDay.drafts = new Map(); myDay.busy = new Set(); myDay.noteBusy = new Set();
    renderLoading(body, 'list');
    try { await refreshMyDay(); } catch (err) { renderError(body, err, loadMyDay, 'retry-myday'); return; }
    renderMyDay();
    loadMyDayExtras();
  }

  // چیپ ساعت مؤثر و «روزهای قبل»؛ خطایشان هرگز صفحه را نمی‌شکند
  const faText = (t) => String(t == null ? '' : t).replace(/\d/g, (c) => '۰۱۲۳۴۵۶۷۸۹'[c]); // ساعت «08:00» (faDigits فقط برای عدد است)
  async function loadMyDayExtras() {
    try { const g = await api('/report-backfill'); myDay.backfill = (g && g.days) || []; } catch (_) { myDay.backfill = []; }
    try {
      const { days } = await api('/schedule/upcoming');
      const d = days && days[0];
      myDay.hours = !d ? '' : (d.isWorkingDay ? `ساعت کاری ${faText(d.expectedStart)}–${faText(d.expectedEnd)}` : (d.special === 'off' ? 'امروز آف' : (d.holidayTitle ? `تعطیل — ${d.holidayTitle}` : 'روز غیرکاری')));
    } catch (_) { myDay.hours = ''; }
    if (!myDay.noteOpen.size && !myDay.busy.size) renderMyDay(); // وسط تایپ توضیح بازسازی نشود
  }

  // «➕ کار خارج از برنامه»: POST /daily-report با extra (همان لحظه «انجام‌شده»)؛ ساعت شروع/پایان اختیاری و با هم
  function myDayExtraBox() {
    const wrap = planEl('div', { class: 'pl-extra-wrap' });
    const open = planEl('button', { type: 'button', class: 'dr-extra-add pl-extra-open', text: myDay.extraOpen ? '✕ بستن' : '➕ افزودن کار خارج از برنامه' });
    open.setAttribute('aria-expanded', myDay.extraOpen ? 'true' : 'false');
    open.addEventListener('click', () => { myDay.extraOpen = !myDay.extraOpen; renderMyDay(); });
    wrap.appendChild(open);
    if (!myDay.extraOpen) return wrap;
    const title = planEl('input', { type: 'text', class: 'dr-extra-input', maxLength: 120, autocomplete: 'off', placeholder: 'عنوان کار، مثلاً «پیگیری مشتری»' });
    title.setAttribute('aria-label', 'عنوان کار');
    const desc = planEl('textarea', { class: 'dr-extra-input', rows: 2, maxLength: 500, placeholder: 'توضیح (اختیاری)' });
    const st = planEl('input', { type: 'time', class: 'dr-extra-input pl-extra-time' }); st.setAttribute('aria-label', 'ساعت شروع');
    const en = planEl('input', { type: 'time', class: 'dr-extra-input pl-extra-time' }); en.setAttribute('aria-label', 'ساعت پایان');
    const msg = planEl('div', { class: 'pl-sheet-live is-err', role: 'alert' });
    const save = planEl('button', { type: 'button', class: 'btn primary pl-extra-save', text: 'ثبت به‌عنوان انجام‌شده' });
    save.addEventListener('click', async () => {
      const t = title.value.trim();
      if (!t) { msg.textContent = 'عنوان کار را بنویسید.'; return; }
      if (!!st.value !== !!en.value) { msg.textContent = 'ساعت شروع و پایان را با هم وارد کنید.'; return; }
      if (st.value && en.value <= st.value) { msg.textContent = 'ساعت پایان باید بعد از شروع باشد.'; return; }
      if (myDay.extraBusy) return;
      myDay.extraBusy = true; save.disabled = true; msg.textContent = '';
      try {
        const item = { title: t, description: desc.value.trim() };
        if (st.value) { item.startTime = st.value; item.endTime = en.value; }
        const r = await api('/daily-report', { method: 'POST', body: { answers: [], extra: [item] } });
        await freshMyDay(r);
        myDay.extraOpen = false; myDay.seg = 'done';
        setMyMsg('کار خارج از برنامه ثبت شد ✓', false);
        renderMyDay();
      } catch (err) { msg.textContent = (err && err.message) || 'ثبت نشد.'; save.disabled = false; } finally { myDay.extraBusy = false; }
    });
    const head = planEl('div', { class: 'dr-extra-head' }, planEl('span', { class: 'dr-extra-num', text: '＋' }), planEl('span', { class: 'dr-extra-label', text: 'کار خارج از برنامه' }));
    wrap.appendChild(planEl('div', { class: 'dr-extra pl-extra-form is-entering' }, head, title,
      planEl('div', { class: 'pl-extra-times' }, planEl('label', { class: 'pl-extra-lbl' }, planEl('span', { text: 'از ساعت (اختیاری)' }), st), planEl('label', { class: 'pl-extra-lbl' }, planEl('span', { text: 'تا ساعت (اختیاری)' }), en)),
      desc, msg, save));
    return wrap;
  }

  async function myDayToggle(task) {
    if (myDay.busy.has(task.id)) return;
    const wasDone = task.status === 'done';
    myDay.busy.add(task.id); myDay.focusKey = task.id;
    setMyMsg('در حال ذخیره…', false);
    renderMyDay();
    let ok = false;
    try {
      let r;
      if (wasDone) r = await api('/daily-report/undo', { method: 'POST', body: { taskId: task.id } });
      else { r = await api('/daily-report', { method: 'POST', body: { answers: [{ taskId: task.id, status: 'done' }] } }); cheer(r); }
      await freshMyDay(r);
      if (!wasDone) { myDay.noteOpen.add(task.id); myDay.focusNote = task.id; }
      setMyMsg(wasDone ? 'تیک برداشته شد.' : 'ثبت شد: انجام شد ✓ (اگر خواستید ساعت و توضیح انجام را هم بنویسید)', false);
      ok = true;
    } catch (err) {
      if (err.data && err.data.code === 'ALREADY_ANSWERED') {
        setMyMsg('این تسک قبلاً پاسخ داده شده بود؛ فهرست تازه شد.', true);
        try { await refreshMyDay(); } catch (_) { /* همان مدل قبلی */ }
      } else setMyMsg(err.message || 'ذخیره نشد.', true);
    } finally { myDay.busy.delete(task.id); }
    if (!ok) myDay.focusNote = null;
    renderMyDay();
  }

  // ذخیره‌ی توضیح انجام؛ بدون تغییر ⇒ هیچ درخواستی نمی‌رود (blur و دکمه‌ی «ثبت» دوبار نفرستند)
  async function myDaySaveNote(id, text, fromBlur) {
    const cur = myDay.model ? PL.findInModel(myDay.model, id) : null;
    if (!cur || cur.status !== 'done' || myDay.noteBusy.has(id)) return;
    const next = String(text == null ? '' : text).trim();
    if (next === String(cur.note || '')) {
      if (!fromBlur) { myDay.noteOpen.delete(id); myDay.drafts.delete(id); renderMyDay(); }
      return;
    }
    myDay.noteBusy.add(id);
    setMyMsg('در حال ذخیره…', false);
    let ok = false;
    try {
      const r = await api('/daily-report/note', { method: 'PATCH', body: { taskId: id, note: next } });
      await freshMyDay(r);
      myDay.noteOpen.delete(id); myDay.drafts.delete(id);
      setMyMsg(next ? 'توضیح ذخیره شد.' : 'توضیح پاک شد.', false);
      ok = true;
    } catch (err) {
      if (err.data && (err.data.code === 'ALREADY_ANSWERED' || err.data.code === 'TASK_NOT_FOUND')) { try { await refreshMyDay(); } catch (_) { /* همان مدل قبلی */ } }
      setMyMsg(err.message || 'ذخیره نشد.', true); // ویرایشگر و متن تایپ‌شده می‌ماند
    } finally { myDay.noteBusy.delete(id); }
    if (!ok) myDay.focusNote = null;
    renderMyDay();
  }

  // ساعتِ انجام (اختیاری): هر دو یا هیچ؛ خالی‌کردن هر دو ⇒ پاک‌شدن. جدا از توضیح ذخیره می‌شود.
  async function myDaySaveTimes(id, startTime, endTime) {
    const cur = myDay.model ? PL.findInModel(myDay.model, id) : null;
    if (!cur || cur.status !== 'done' || myDay.noteBusy.has(id)) return;
    if (!!startTime !== !!endTime) { setMyMsg('ساعت شروع و پایان را با هم وارد کنید (یا هر دو را خالی بگذارید).', true); return; }
    if (startTime && endTime <= startTime) { setMyMsg('ساعت پایان باید بعد از شروع باشد.', true); return; }
    if ((startTime || '') === (cur.startTime || '') && (endTime || '') === (cur.endTime || '')) { setMyMsg('تغییری برای ذخیره نبود.', false); return; }
    myDay.noteBusy.add(id);
    setMyMsg('در حال ذخیره…', false);
    try {
      const r = await api('/daily-report/time', { method: 'PATCH', body: { taskId: id, startTime: startTime || '', endTime: endTime || '' } });
      await freshMyDay(r);
      setMyMsg(startTime ? 'ساعت انجام ثبت شد.' : 'ساعت پاک شد.', false);
    } catch (err) {
      if (err.data && (err.data.code === 'ALREADY_ANSWERED' || err.data.code === 'TASK_NOT_FOUND')) { try { await refreshMyDay(); } catch (_) { /* همان مدل قبلی */ } }
      setMyMsg(err.message || 'ذخیره نشد.', true);
    } finally { myDay.noteBusy.delete(id); }
    renderMyDay();
  }

  function myDayNoteBox(task) {
    const draft = myDay.drafts.has(task.id) ? myDay.drafts.get(task.id) : (task.note || '');
    const ta = planEl('textarea', { class: 'pl-field', dir: 'auto', rows: 2, maxLength: 500, id: `pl-dnote-${task.id}`, value: draft, placeholder: 'توضیح انجام (اختیاری)' });
    ta.setAttribute('aria-label', `توضیح انجام «${task.title}»`);
    ta.addEventListener('input', () => { myDay.drafts.set(task.id, ta.value); });
    ta.addEventListener('blur', () => { if (!myDay.rendering) myDaySaveNote(task.id, ta.value, true); });
    myDay.noteEls.set(task.id, ta);
    const save = planEl('button', { type: 'button', class: 'pl-btn', text: 'ثبت', disabled: myDay.noteBusy.has(task.id) });
    save.addEventListener('click', () => myDaySaveNote(task.id, ta.value, false));
    const close = planEl('button', { type: 'button', class: 'pl-btn', text: 'بستن' });
    close.addEventListener('click', () => { myDay.noteOpen.delete(task.id); myDay.drafts.delete(task.id); renderMyDay(); });
    const mkTime = (val, text) => { const i = planEl('input', { type: 'time', class: 'pl-field pl-time-input', value: val || '' }); i.setAttribute('aria-label', `${text} «${task.title}»`); return i; };
    const tStart = mkTime(task.startTime, 'ساعت شروع'); const tEnd = mkTime(task.endTime, 'ساعت پایان');
    const tSave = planEl('button', { type: 'button', class: 'pl-btn', text: 'ثبت ساعت', disabled: myDay.noteBusy.has(task.id) });
    tSave.addEventListener('click', () => myDaySaveTimes(task.id, tStart.value, tEnd.value));
    const timeBox = planEl('div', { class: 'pl-time-box' }, planEl('div', { class: 'pl-time-ask', text: 'چقدر زمان گرفت؟ ساعت انجامش را مشخص کنید (اختیاری)' }),
      planEl('div', { class: 'pl-time-row' }, planEl('label', { class: 'pl-time-field' }, planEl('span', { text: 'از ساعت' }), tStart), planEl('label', { class: 'pl-time-field' }, planEl('span', { text: 'تا ساعت' }), tEnd)), tSave);
    return planEl('div', { class: 'pl-note-box pl-row-extra' }, timeBox, ta, save, close);
  }

  function myDayRow(task) {
    const m = myDay.model;
    const meta = PL.statusMeta(task.status);
    const isDone = task.status === 'done';
    const review = PL.isReview(task);
    const busy = myDay.busy.has(task.id);
    let why = '';
    if (isDone) { if (task.canUndo === false) why = 'پاسخ این تسک قابل برداشتن نیست.'; }
    else if (review) why = BOARD_REVIEW_WHY;
    else if (task.status !== 'pending') why = `پاسخ ثبت‌شده: ${meta.label}`;

    const check = planEl('button', { type: 'button', class: 'pl-check', disabled: !!why || busy });
    check.setAttribute('role', 'checkbox');
    check.setAttribute('aria-checked', isDone ? 'true' : 'false');
    check.setAttribute('aria-label', `${task.title}${why ? ` — ${why}` : (isDone ? ' — انجام شده؛ برای برداشتن تیک بزنید' : ' — انجام نشده؛ برای ثبت انجام بزنید')}`);
    if (why) check.title = why;
    check.appendChild(planEl('span', { class: 'pl-tick', text: isDone ? '✓' : '' }));
    check.appendChild(planEl('span', { class: 'sr-only', text: isDone ? 'انجام شد' : 'انجام نشده' }));
    check.addEventListener('click', () => myDayToggle(task));
    myDay.checkEls.set(task.id, check);

    const chipDefs = PL.chipsFor(task, { today: m.today, fmtDate, carryMax: m.carryMax });
    const limited = chipDefs.some((c) => c.key === 'carry-limit');
    const chips = chipDefs.map((c) => planEl('span', { class: `pl-chip ${c.cls}`, text: c.label }));
    const statusText = task.status === 'pending' ? '' : (task.rescheduleTo && task.rescheduleTo !== 'drop' ? `${meta.icon} ${meta.label} به ${fmtDate(task.rescheduleTo)}` : `${meta.icon} ${meta.label}`);
    const main = planEl('button', { type: 'button', class: 'pl-row-main' },
      planEl('span', { class: 'pl-row-title', text: task.title }),
      statusText ? planEl('span', { class: `pl-row-status ${meta.cls}`, text: statusText }) : null,
      isDone && (task.startTime || task.endTime) ? planEl('span', { class: 'pl-row-note', text: `⏱ ${task.startTime || '؟'} تا ${task.endTime || '؟'}` }) : null,
      isDone && task.note ? planEl('span', { class: 'pl-row-note', text: `توضیح: ${task.note}` }) : null,
      chips.length ? planEl('span', { class: 'pl-chips' }, chips) : null);
    main.dataset.taskId = String(task.id);
    main.setAttribute('aria-haspopup', 'dialog');
    main.addEventListener('click', () => openTaskSheet(task.id, m.date, { src: 'myday' }));
    planUi.rowEls.set(`d:${task.id}`, main);

    let moveBtn = null;
    if (task.status === 'pending' && !review && !m.fullDayOff) {
      moveBtn = planEl('button', { type: 'button', class: 'pl-move', text: limited ? '⛔' : '↪', disabled: busy });
      moveBtn.setAttribute('aria-label', `انتقال «${task.title}»`);
      moveBtn.title = limited ? 'به سقف انتقال رسیده؛ باید انجام شود یا حذف شود' : 'انتقال به روز بعد یا تاریخ مشخص';
      moveBtn.addEventListener('click', () => openTaskSheet(task.id, m.date, { src: 'myday', moving: true }));
    }
    // تسکِ انجام‌شده: دکمه‌ی ⏱ برای باز کردن دوباره‌ی کادر «ساعت انجام + توضیح» (قبلاً فقط درست بعد از تیک‌زدن باز می‌شد و بعدش راهی برای افزودن/ویرایش ساعت نبود)
    let editBtn = null;
    if (isDone && !busy) {
      const opened = myDay.noteOpen.has(task.id);
      editBtn = planEl('button', { type: 'button', class: 'pl-move pl-edit-time', text: '⏱' });
      editBtn.setAttribute('aria-label', `ساعت و توضیح انجام «${task.title}»`);
      editBtn.setAttribute('aria-expanded', opened ? 'true' : 'false');
      editBtn.title = 'ثبت یا ویرایش ساعت و توضیح انجام';
      editBtn.addEventListener('click', () => { if (myDay.noteOpen.has(task.id)) { myDay.noteOpen.delete(task.id); myDay.drafts.delete(task.id); } else { myDay.noteOpen.add(task.id); myDay.focusNote = task.id; } renderMyDay(); });
    }
    const extra = isDone && myDay.noteOpen.has(task.id) ? myDayNoteBox(task) : null;
    return planEl('li', { class: `pl-row${isDone ? ' is-done' : ''}${extra ? ' has-extra' : ''}${limited ? ' is-carry-limit' : ''}` }, main, moveBtn, editBtn, check, extra);
  }

  function renderMyDay() {
    const body = myDayBodyEl();
    const m = myDay.model;
    if (!body || !m || !PL) return;
    myDay.rendering = true;
    body.removeAttribute('aria-busy');
    body.innerHTML = '';
    planUi.rowEls = new Map(); myDay.checkEls = new Map(); myDay.noteEls = new Map();
    const faN = faDigits;
    const p = m.progress || { done: 0, total: 0, percent: null };

    // بالا: روز و تاریخ شمسی، ساعت مؤثر، پیشرفت
    const summary = planEl('div', { class: 'card pl-summary' },
      planEl('div', { class: 'pl-summary-title', text: fmtPlanDay(m.date) }));
    if (myDay.hours || m.late) {
      summary.appendChild(planEl('div', { class: 'pl-chips' },
        myDay.hours ? planEl('span', { class: 'pl-chip', text: myDay.hours }) : null,
        m.late ? planEl('span', { class: 'pl-chip', text: 'پس از ثبت خروج' }) : null));
    }
    if (p.total) {
      const bar = planEl('progress', { class: 'pl-progress-bar', max: p.total, value: p.done });
      bar.setAttribute('aria-label', 'پیشرفت امروز');
      summary.appendChild(planEl('div', { class: 'pl-progress' }, bar,
        planEl('span', { class: 'pl-progress-text', text: `${PL.progressText(p)}${p.percent != null ? ` · ${faN(p.percent)}٪` : ''}` })));
    } else summary.appendChild(planEl('div', { class: 'plan-meta', text: 'تسکی برای شمارش پیشرفت امروز نیست.' }));
    body.appendChild(summary);

    const live = planEl('div', { class: 'pl-sheet-live' + (myDay.err ? ' is-err' : ''), text: myDay.msg });
    live.setAttribute('role', myDay.err ? 'alert' : 'status');
    live.setAttribute('aria-live', 'polite');
    myDay.liveEl = live;
    body.appendChild(live);

    if (m.fullDayOff) body.appendChild(planEl('p', { class: 'plan-meta', role: 'status', text: 'امروز مرخصی/ماموریتِ تمام‌روز دارید؛ برای تسک‌ها کاری لازم نیست.' }));

    if (!m.fullDayOff && !myDay.model.lateMode) body.appendChild(myDayExtraBox());

    // چیپ ساکت «روزهای قبل (N)»؛ نه بنر، نه سؤال
    if (myDay.backfill.length && !remoteUi.active) {
      const n = myDay.backfill.length;
      const chip = planEl('button', { type: 'button', class: 'pl-quiet-chip', text: `روزهای قبل (${faN(n)})` });
      if (n > 1) chip.setAttribute('aria-expanded', myDay.lateOpen ? 'true' : 'false');
      chip.addEventListener('click', () => { if (n === 1) openLateReport(myDay.backfill[0].date); else { myDay.lateOpen = !myDay.lateOpen; renderMyDay(); } });
      body.appendChild(chip);
      if (n > 1 && myDay.lateOpen) {
        body.appendChild(planEl('div', { class: 'pl-sheet-actions' }, myDay.backfill.map((d) => planEl('button', { type: 'button', class: 'pl-btn', text: `${fmtPlanDay(d.date)} — ${faN(d.pendingCount)} تسک`, on: { click: () => openLateReport(d.date) } }))));
      }
    }

    // موبایل: دو بخش با شمارنده؛ عریض: دو ستون
    const seg = planEl('div', { class: 'pl-seg pl-seg-mobile' });
    seg.setAttribute('role', 'tablist');
    seg.setAttribute('aria-label', 'بخش‌های امروز');
    [['pending', 'در انتظار', m.pending.length], ['done', 'انجام‌شده', m.done.length]].forEach(([k, label, n]) => {
      const b = planEl('button', { type: 'button' }, planEl('span', { text: label }), planEl('span', { class: 'pl-seg-count', text: `(${faN(n)})` }));
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', myDay.seg === k ? 'true' : 'false');
      b.addEventListener('click', () => { if (myDay.seg !== k) { myDay.seg = k; renderMyDay(); } });
      seg.appendChild(b);
    });
    body.appendChild(seg);

    const col = (cls, hue, id, title, list, emptyText, key) => {
      const sec = planEl('section', { class: `pl-day pl-col ${cls} ${dayHueCls(hue)}${myDay.seg === key ? '' : ' pl-col-off'}` });
      sec.setAttribute('aria-labelledby', id);
      sec.appendChild(planEl('h4', { class: 'pl-day-title', id, text: `${title} (${faN(list.length)})` }));
      if (list.length) sec.appendChild(planEl('ul', { class: 'pl-list' }, list.map(myDayRow)));
      else sec.appendChild(planEl('p', { class: 'day-empty pl-day-meta', role: 'status', text: emptyText }));
      return sec;
    };
    const anyAnswered = m.done.length + m.other.length > 0;
    body.appendChild(planEl('div', { class: 'pl-myday' },
      col('pl-col-pending', 0, 'pl-col-pending-t', 'در انتظار', m.pending, anyAnswered ? 'همه‌ی تسک‌های امروز تعیین‌وضعیت شد 🎉' : 'تسکی برای امروز ثبت نشده است.', 'pending'),
      col('pl-col-done', 2, 'pl-col-done-t', 'انجام‌شده', m.done, 'هنوز تسکی را تیک نزده‌اید.', 'done')));

    // بخش جمع‌شونده: منتقل‌شده / نیمه‌کاره / انجام‌نشده / حذف‌شده
    if (m.other.length) {
      const open = myDay.otherOpen;
      const sec = planEl('section', { class: `pl-day pl-day-4 pl-other${open ? '' : ' is-collapsed'}` });
      sec.setAttribute('aria-labelledby', 'pl-other-t');
      sec.appendChild(planEl('h4', { class: 'pl-day-title', id: 'pl-other-t', text: `منتقل‌شده / نیمه‌کاره / انجام‌نشده (${faN(m.other.length)})` }));
      const toggle = planEl('button', { type: 'button', class: 'pl-day-toggle', text: `${open ? 'پنهان‌کردن' : 'نمایش'} (${faN(m.other.length)})` });
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
      toggle.setAttribute('aria-controls', 'pl-other-list');
      toggle.addEventListener('click', () => { myDay.otherOpen = !myDay.otherOpen; renderMyDay(); });
      sec.appendChild(toggle);
      sec.appendChild(planEl('ul', { class: 'pl-list', id: 'pl-other-list' }, m.other.map(myDayRow)));
      body.appendChild(sec);
    }

    myDay.rendering = false;
    if (myDay.focusNote != null) {
      const ta = myDay.noteEls.get(myDay.focusNote);
      myDay.focusNote = null; myDay.focusKey = null;
      if (ta) setTimeout(() => { if (typeof ta.focus === 'function') ta.focus(); }, 0);
    } else if (myDay.focusKey != null) {
      const el = myDay.checkEls.get(myDay.focusKey);
      myDay.focusKey = null;
      if (el) setTimeout(() => { if (typeof el.focus === 'function') el.focus(); }, 0);
    }
  }

  const myDayBack = $('#myday-back');
  if (myDayBack && typeof myDayBack.addEventListener === 'function') myDayBack.addEventListener('click', () => switchView('today'));


  function planPayload() {
    return planUi.tasks.filter((t) => !t.isSystem && !t.isUrgent && !t.managerLocked).map((t) => ({
      id: t.id || undefined, title: String(t.title || '').trim(), description: String(t.description || '').trim(),
      plannedDate: t.plannedDate || null, priority: t.priority || 'normal', carriedFromTaskId: t.carriedFromTaskId || undefined,
    }));
  }

  async function openPlanWizard(week) {
    const body = $('#plan-body');
    if (!body) return;
    planUi.week = week || planUi.week || 'next';
    planUi.msg = '';
    planUi.drafts = {};
    planUi.focus = null;
    planUi.fresh.clear(); planUi.shown = ''; planUi.editing = null;
    planUi.board = null; planUi.boardMsg = ''; planUi.boardErr = false;
    renderLoading(body, 'plan');
    try {
      const data = await api('/plan?week=' + planUi.week);
      // C2: هفته‌ی جاری (شروع‌شده/قفل) ⇒ تخته‌ی عملکرد از /week-board؛ شکست آن مانع نمایش برنامه نیست (برمی‌گردد به نمای فقط‌خواندنی ساده)
      if (planUi.week === 'current' && (data.editMode === 'readonly' || data.status === 'submitted') && PL) {
        try { await refreshBoard(); } catch (_) { planUi.board = null; }
      }
      planUi.data = data;
      planUi.tasks = data.tasks.map((t) => ({ ...t }));
      planUi.carry = new Set();
      planUi.step = data.status === 'submitted' || data.editMode === 'readonly' ? 'done' : (data.carryOver.length && !data.tasks.some((t) => !t.isUrgent) ? 'carry' : 'tasks');
      renderPlan();
    } catch (err) {
      renderError(body, err, () => openPlanWizard(planUi.week), 'retry-plan');
    }
  }

  // C2: انتخابگر «این هفته / هفته‌ی بعد» بیرون از #plan-body (تا بازسازی بدنه، فوکوس و پیش‌نویس را به‌هم نزند)
  function renderPlanWeekTabs() {
    const box = $('#plan-weeks');
    if (!box) return;
    box.innerHTML = '';
    box.setAttribute('role', 'tablist');
    box.setAttribute('aria-label', 'انتخاب هفته');
    [['current', 'این هفته'], ['next', 'هفته‌ی بعد']].forEach(([w, text]) => {
      const b = planEl('button', { type: 'button', text });
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', planUi.week === w ? 'true' : 'false');
      b.addEventListener('click', () => { if (planUi.week !== w) openPlanWizard(w); });
      box.appendChild(b);
    });
  }

  function renderPlan() {
    const body = $('#plan-body');
    const data = planUi.data;
    if (!body || !data) return;
    body.removeAttribute('aria-busy');
    body.innerHTML = '';
    const stageKey = `${planUi.week}:${planUi.step}`; // ورود نرم محتوا فقط با تغییر مرحله/هفته (نه با هر افزودن تسک)
    body.classList.toggle('pl-step-anim', planUi.shown !== stageKey);
    planUi.shown = stageKey;
    const mine = () => planUi.tasks.filter((t) => !t.isSystem && !t.isUrgent && !t.managerLocked);
    const lockedCount = () => planUi.tasks.filter(isManagerTask).length; // در سقفِ مجموع می‌آید
    const steps = [['carry', 'انتقال'], ['tasks', 'تسک‌ها'], ['review', 'مرور']];
    const heading = $('#plan-title');
    heading.textContent = planUi.week === 'current' ? 'برنامه‌ی این هفته' : 'برنامه‌ی هفته‌ی بعد';
    renderPlanWeekTabs();
    heading.setAttribute('tabindex', '-1'); // با تغییر مرحله فوکوس به عنوان می‌رود تا خوانشگر مرحله‌ی تازه را اعلام کند
    if (planUi.focusTop) { planUi.focusTop = false; setTimeout(() => { if (typeof heading.focus === 'function') heading.focus(); }, 0); }
    body.appendChild(planEl('div', { class: 'plan-meta', text: `هفته‌ی ${fmtDate(data.weekStart)} تا ${fmtDate(data.weekEnd)}${data.planDay ? ' · روز ثبت برنامه: ' + fmtDate(data.planDay) : ''}` }));
    const navKey = planUi.step === 'task' ? 'tasks' : planUi.step; // صفحه‌ی تک‌تسک زیرمجموعه‌ی مرحله‌ی «تسک‌ها» است
    if (planUi.step !== 'done') body.appendChild(planEl('div', { class: 'plan-steps' }, steps.map(([k, l], i) => { const sp = planEl('span', { class: navKey === k ? 'on' : (i < steps.findIndex(([sk]) => sk === navKey) ? 'past' : ''), text: `${i + 1}. ${l}` }); if (navKey === k) sp.setAttribute('aria-current', 'step'); return sp; })));
    const mBanner = managerBanner(data);
    if (mBanner) body.appendChild(mBanner);
    if (data.managerConfigured && data.status !== 'submitted') {
      body.appendChild(planEl('div', { class: 'notice', role: 'status', text: 'سرپرست برنامه‌ی هفته‌ی بعدت را تنظیم کرده ✅' }));
    }
    const msg = planEl('div', { class: 'form-msg' + (planUi.msg ? ' err' : ''), role: planUi.msg ? 'alert' : 'status', text: planUi.msg }); // خطا ⇒ alert تا خوانشگر اعلام کند
    const go = (step) => { planUi.step = step; planUi.msg = ''; planUi.focusTop = true; renderPlan(); };

    if (planUi.step === 'done') {
      const readonly = data.editMode === 'readonly';
      const card = planEl('div', { class: 'card' + (readonly ? ' plan-lock' : '') });
      if (readonly) card.appendChild(planEl('div', { role: 'status', text: data.lockReason === 'access_closed' ? 'ثبت برنامه برای شما فعلاً بسته است و لازم نیست برنامه وارد کنید.' : data.lockReason === 'week_started' ? (planUi.msg || PLAN_LOCKED_MSG) : PLAN_MONTH_CLOSED_MSG }));
      else card.appendChild(planEl('div', { text: data.status === 'submitted' ? 'برنامه‌ی این هفته ثبت شده است ✅' : 'برنامه هنوز ثبت نشده است.' }));
      if (data.supervisorComment) card.appendChild(planEl('div', { class: 'plan-meta', text: 'یادداشت سرپرست: ' + data.supervisorComment }));
      body.appendChild(card);
      body.appendChild(planUi.week === 'current' && planUi.board && PL ? planBoard(planUi.board) : planReadonlyBoard(data));
      if (!readonly) body.appendChild(planEl('button', { type: 'button', class: 'btn secondary', text: 'ویرایش برنامه', on: { click: () => go('tasks') } }));
      return;
    }

    if (planUi.step === 'carry') {
      body.appendChild(planEl('div', { class: 'card' }, planEl('div', { text: 'تسک‌های ناتمام هفته‌ی قبل — هر کدام را که می‌خواهید به این هفته منتقل شود، تیک بزنید.' })));
      data.carryOver.forEach((t) => {
        const cb = planEl('input', { type: 'checkbox', checked: planUi.carry.has(t.id), on: { change: (e) => { if (e.target.checked) planUi.carry.add(t.id); else planUi.carry.delete(t.id); } } });
        body.appendChild(planEl('label', { class: 'list-item plan-carry' }, cb, planEl('span', { text: t.title })));
      });
      body.appendChild(planEl('button', {
        type: 'button', class: 'btn primary', text: 'ادامه',
        on: { click: () => {
          data.carryOver.filter((t) => planUi.carry.has(t.id) && !planUi.tasks.some((x) => x.carriedFromTaskId === t.id))
            .forEach((t) => planUi.tasks.push({ title: t.title, description: t.description, plannedDate: null, priority: t.priority, carriedFromTaskId: t.id }));
          go('tasks');
        } },
      }));
      return;
    }

    if (planUi.step === 'task' && planUi.editing) {
      const { t } = planUi.editing;
      const days = planDays(data);
      const dayText = t.plannedDate ? fmtPlanDay(t.plannedDate) : '🔁 روتین روزانه (هر روز)';
      const hueAt = t.plannedDate ? days.findIndex((d) => d.date === t.plannedDate) : -1;
      const card = planEl('div', { class: `card pl-task-focus ${dayHueCls(hueAt < 0 ? null : hueAt)}` });
      card.appendChild(planEl('div', { class: 'pl-focus-head' }, planEl('h4', { class: 'pl-focus-title', text: 'تسک جدید' }), planEl('span', { class: 'day-badge', text: dayText })));
      const field = (text, control) => planEl('label', { class: 'pl-focus-field' }, planEl('span', { class: 'pl-focus-label', text }), control);
      card.appendChild(field('عنوان تسک', planEl('input', { type: 'text', dir: 'auto', class: 'pl-focus-input pl-focus-name', maxLength: 120, value: t.title, placeholder: 'عنوان تسک', on: { input: (e) => { t.title = e.target.value; } } })));
      const help = planEl('p', { class: 'prio-help', text: PLAN_PRIORITY_HELP[planPrio(t.priority)] });
      help.setAttribute('aria-live', 'polite');
      const opts = PLAN_PRIORITY_ORDER.map((v) => {
        const input = planEl('input', { type: 'radio', name: 'plan-focus-prio', value: v, checked: planPrio(t.priority) === v });
        return { v, input, opt: planEl('label', { class: `prio-opt prio-${v}${planPrio(t.priority) === v ? ' on' : ''}` }, input, planEl('span', { text: PLAN_PRIORITY[v] })) };
      });
      opts.forEach(({ v, input }) => input.addEventListener('change', () => {
        t.priority = v;
        opts.forEach((o) => { o.opt.className = `prio-opt prio-${o.v}${o.v === v ? ' on' : ''}`; });
        help.textContent = PLAN_PRIORITY_HELP[v];
      }));
      card.appendChild(planEl('fieldset', { class: 'prio-group pl-focus-prio' }, planEl('legend', { class: 'pl-focus-label', text: 'اولویت این تسک را مشخص کنید' }), planEl('div', { class: 'prio-opts' }, opts.map((o) => o.opt)), help));
      card.appendChild(field('توضیح (اختیاری)', planEl('textarea', { dir: 'auto', rows: 2, class: 'pl-focus-input', maxLength: 500, value: t.description || '', placeholder: 'توضیح (اختیاری)', on: { input: (e) => { t.description = e.target.value; } } })));
      card.appendChild(field('روز', planEl('select', { class: 'pl-focus-input', on: { change: (e) => { t.plannedDate = e.target.value || null; renderPlan(); } } },
        [planEl('option', { value: '', text: '🔁 هر روز (روتین)', selected: !t.plannedDate }), ...days.map((d) => planEl('option', { value: d.date, text: fmtPlanDay(d.date), selected: t.plannedDate === d.date }))])));
      card.appendChild(msg);
      const leave = (keep) => {
        if (!keep) { const at = planUi.tasks.indexOf(t); if (at >= 0) planUi.tasks.splice(at, 1); } else planUi.fresh.add(t);
        planUi.editing = null; planUi.step = 'tasks'; planUi.msg = '';
        planUi.focus = t.plannedDate && days.some((d) => d.date === t.plannedDate) ? t.plannedDate : 'any';
        renderPlan();
      };
      const nav = planEl('div', { class: 'pl-focus-nav' });
      nav.appendChild(planEl('button', { type: 'button', class: 'btn secondary', text: 'انصراف', on: { click: () => leave(false) } }));
      nav.appendChild(planEl('button', { type: 'button', class: 'btn primary', text: 'ثبت تسک', on: { click: () => {
        const title = String(t.title || '').trim();
        if (!title) { planUi.msg = 'عنوان تسک را بنویسید.'; renderPlan(); return; }
        if (title.length > 120) { planUi.msg = 'عنوان تسک حداکثر ۱۲۰ نویسه است.'; renderPlan(); return; }
        t.title = title;
        leave(true);
      } } }));
      card.appendChild(nav);
      body.appendChild(card);
      return;
    }

    if (planUi.step === 'tasks') {
      const days = planDays(data);
      const dayDates = new Set(days.map((d) => d.date));
      const label = (el, text) => { el.setAttribute('aria-label', text); return el; };
      const pushFresh = (t) => { planUi.tasks.push(t); planUi.fresh.add(t); }; // تسک تازه: انیمیشن ورود + تپش کارت روز
      const addTask = (init) => { pushFresh({ title: '', description: '', plannedDate: null, priority: 'normal', ...init }); renderPlan(); };
      const tools = planEl('div', { class: 'plan-chips' });
      if (data.previousWeekTasks.length) {
        tools.appendChild(planEl('button', { type: 'button', class: 'plan-chip', text: 'کپی از هفته‌ی قبل', on: { click: () => {
          data.previousWeekTasks.forEach((t) => { if (!mine().some((x) => x.title === t.title)) pushFresh({ title: t.title, description: t.description, plannedDate: null, priority: t.priority }); });
          renderPlan();
        } } }));
      }
      (data.frequentTitles || []).forEach((title) => tools.appendChild(planEl('button', { type: 'button', class: 'plan-chip', text: '+ ' + title, on: { click: () => addTask({ title }) } })));
      body.appendChild(tools);
      if (!mine().length) body.appendChild(planEl('div', { class: 'empty plan-empty', role: 'status', text: `هنوز تسکی برای این هفته ننوشته‌اید. از کارت هر روز شروع کنید${data.minTasks ? ` (حداقل ${data.minTasks} تسک لازم است)` : ''}.` }));
      if (lockedCount()) body.appendChild(planEl('div', { class: 'plan-note', role: 'note', text: `${MANAGER_LABEL}: تسک‌های سرپرست فقط‌خواندنی‌اند (ویرایش، حذف و جابه‌جایی‌شان با سرپرست است)${data.maxTasks != null ? ` و در سقف ${data.maxTasks} تسک حساب می‌شوند` : ''}.` }));
      body.appendChild(planEl('details', { class: 'plan-note plan-note-fold' }, planEl('summary', { text: 'راهنمای اولویت تسک‌ها' }), planEl('div', { text: PLAN_PRIORITY_NOTE })));

      // افزودن از فیلد بالای هر کارت؛ متن نیمه‌نوشته‌ی کارت‌ها بین رندرها در planUi.drafts می‌ماند
      const addFromDraft = (key, plannedDate) => {
        const title = String(planUi.drafts[key] || '').trim();
        planUi.focus = key;
        if (!title) { planUi.msg = 'عنوان تسک را بنویسید.'; renderPlan(); return; }
        if (title.length > 120) { planUi.msg = 'عنوان تسک حداکثر ۱۲۰ نویسه است.'; renderPlan(); return; }
        if (data.maxTasks != null && mine().length + lockedCount() >= data.maxTasks) { planUi.msg = `حداکثر ${data.maxTasks} تسک مجاز است.`; renderPlan(); return; }
        planUi.drafts[key] = '';
        const t = { title, description: '', plannedDate, priority: 'normal' };
        planUi.tasks.push(t);
        planUi.editing = { t, key };
        go('task'); // صفحه‌ی همین تسک: عنوان جدا و واضح + انتخاب اولویت
      };

      const taskRow = (t, idx, key, pos, dayText) => {
        const where = `${pos} — ${dayText}`;
        const badge = prioBadge(t.priority);
        const title = label(planEl('input', { type: 'text', dir: 'auto', class: 'day-task-title', maxLength: 120, value: t.title, placeholder: 'عنوان تسک', on: { input: (e) => { t.title = e.target.value; } } }), `عنوان تسک ${where}`);
        const fresh = planUi.fresh.has(t);
        let leaving = false;
        const rm = label(planEl('button', { type: 'button', class: 'day-task-del', text: 'حذف', on: { click: () => removeTask(t, key, () => row, () => { leaving = true; }, () => leaving) } }), `حذف تسک ${where}`);
        const desc = label(planEl('textarea', { dir: 'auto', rows: 2, maxLength: 500, value: t.description || '', placeholder: 'توضیح (اختیاری)', on: { input: (e) => { t.description = e.target.value; } } }), `توضیح تسک ${where}`);
        // انتخاب اولویت: سه گزینه‌ی رادیویی (بالا/عادی/کم)؛ تغییر در همان‌جا اعمال می‌شود تا فوکوس کیبورد نپرد
        const help = planEl('p', { class: 'prio-help', text: PLAN_PRIORITY_HELP[planPrio(t.priority)] });
        help.setAttribute('aria-live', 'polite');
        const opts = PLAN_PRIORITY_ORDER.map((v) => {
          const input = planEl('input', { type: 'radio', name: `plan-prio-${idx}`, value: v, checked: planPrio(t.priority) === v });
          const opt = planEl('label', { class: `prio-opt prio-${v}${planPrio(t.priority) === v ? ' on' : ''}` }, input, planEl('span', { text: PLAN_PRIORITY[v] }));
          return { v, input, opt };
        });
        const choose = (v) => {
          t.priority = v;
          opts.forEach((o) => { o.opt.className = `prio-opt prio-${o.v}${o.v === v ? ' on' : ''}`; o.input.checked = o.v === v; });
          badge.className = 'prio-badge prio-' + v;
          badge.textContent = PLAN_PRIORITY[v];
          help.textContent = PLAN_PRIORITY_HELP[v];
        };
        opts.forEach(({ v, input }) => input.addEventListener('change', () => choose(v)));
        // لمس نشان اولویت آن را می‌چرخاند (بالا ← عادی ← کم)؛ رادیوها برای کیبورد/خوانشگر و جزئیات می‌مانند
        badge.setAttribute('role', 'button'); badge.setAttribute('tabindex', '0');
        badge.setAttribute('aria-label', `اولویت ${where}: برای تغییر بزنید`);
        const cycle = () => { const next = PLAN_PRIORITY_ORDER[(PLAN_PRIORITY_ORDER.indexOf(planPrio(t.priority)) + 1) % PLAN_PRIORITY_ORDER.length]; choose(next); };
        badge.addEventListener('click', cycle);
        badge.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); cycle(); } });
        const group = planEl('fieldset', { class: 'prio-group' }, planEl('legend', { class: 'prio-legend', text: 'اولویت' }), planEl('div', { class: 'prio-opts' }, opts.map((o) => o.opt)), help);
        group.setAttribute('aria-label', `اولویت تسک ${where}`);
        const day = label(planEl('select', { on: { change: (e) => { t.plannedDate = e.target.value || null; renderPlan(); } } },
          [planEl('option', { value: '', text: '🔁 هر روز (روتین)', selected: !t.plannedDate }), ...days.map((d) => planEl('option', { value: d.date, text: fmtPlanDay(d.date), selected: t.plannedDate === d.date }))]), `روز تسک ${where}`);
        const more = planEl('details', { class: 'day-task-more' }, planEl('summary', { text: 'اولویت، توضیح و روز' }), group, desc, planEl('div', { class: 'row' }, day));
        const num = planEl('span', { class: 'day-task-num', text: faDigits(pos) });
        num.setAttribute('aria-hidden', 'true');
        const row = planEl('li', { class: 'day-task day-task-edit' + (fresh ? ' is-entering' : '') }, planEl('div', { class: 'day-task-main day-task-head' }, num, title, badge, rm), more);
        return row;
      };

      // حذفِ نرم: اول انیمیشن خروج، بعد حذف از فهرست؛ بدون پشتیبانی انیمیشن یا با کاهش حرکت، همان لحظه
      const removeTask = (t, key, getRow, markLeaving, isLeaving) => {
        const finish = () => {
          const at = planUi.tasks.indexOf(t);
          if (at >= 0) { planUi.tasks.splice(at, 1); planUi.undo = { t, at, key }; clearTimeout(planUi.undoTimer); planUi.undoTimer = setTimeout(() => { planUi.undo = null; const bar = document.querySelector && document.querySelector('.plan-undo'); if (bar && bar.remove) bar.remove(); }, 7000); }
          planUi.focus = key; renderPlan();
        };
        const row = getRow();
        const still = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        if (still || !row || typeof row.getAnimations !== 'function') { finish(); return; }
        if (isLeaving()) return;
        markLeaving();
        if (row.offsetHeight) row.style.maxHeight = row.offsetHeight + 'px'; // نقطه‌ی شروعِ فروریختن ارتفاع
        row.classList.add('is-leaving');
        let done = false;
        const once = () => { if (done) return; done = true; finish(); };
        row.addEventListener('animationend', once);
        setTimeout(once, 360); // اگر animationend نیامد
      };

      const dayCard = (key, titleText, badge, plannedDate, matches, extra, hue) => {
        const items = planUi.tasks.map((t, idx) => [t, idx]).filter(([t]) => !t.isSystem && !t.isUrgent && !t.managerLocked && matches(t));
        const urgentRows = [...planUi.tasks.filter((t) => t.isUrgent && matches(t)).map(urgentRow), ...planUi.tasks.filter((t) => isManagerTask(t) && matches(t)).map(managerRow)]; // E2 + A3-۲: بالای کارت، فقط‌خواندنی
        const pulse = items.some(([t]) => planUi.fresh.has(t));
        const list = planEl('ul', { class: 'day-list day-list-edit' }, urgentRows, (extra || []), items.map(([t, idx], pos) => taskRow(t, idx, key, pos + 1, titleText)));
        const add = label(planEl('input', {
          type: 'text', dir: 'auto', class: 'day-add-input', maxLength: 120, value: planUi.drafts[key] || '', placeholder: 'تسک جدید…',
          on: { input: (e) => { planUi.drafts[key] = e.target.value; }, keydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); addFromDraft(key, plannedDate); } } },
        }), `تسک جدید برای ${titleText}`);
        if (planUi.focus === key) { planUi.focus = null; setTimeout(() => { if (typeof add.focus === 'function') add.focus(); }, 0); }
        const head = planEl('div', { class: 'day-card-head' }, planEl('h4', { class: 'day-card-title pl-day-title', id: 'plan-card-' + key, text: titleText }), badge ? planEl('span', { class: 'day-badge', text: badge }) : null);
        const section = planEl('section', { class: `day-card pl-day ${dayHueCls(hue)}${pulse ? ' is-pulse' : ''}` }, head,
          planEl('div', { class: 'day-add' }, add, label(planEl('button', { type: 'button', class: 'btn primary day-add-btn', text: '+ افزودن', on: { click: () => addFromDraft(key, plannedDate) } }), `افزودن تسک به ${titleText}`)),
          items.length || urgentRows.length || (extra || []).length ? list : planEl('p', { class: 'day-empty', text: 'هنوز تسکی ندارد.' }));
        section.setAttribute('aria-labelledby', 'plan-card-' + key);
        return section;
      };

      // H5-ب: تسک سیستمی فقط‌خواندنی است؛ تسک واجب «🔒 واجب» با پیشرفت در کارت روز خودش می‌آید، بقیه‌ی سیستمی‌ها مثل قبل در «هر روز»
      const sysRow = (t) => (isReviewSysTask(t) ? mandatoryTaskRow(t) : planEl('li', { class: 'day-task plan-sys', text: 'تسک خودکار: ' + t.title }));
      const sysOnDay = (date) => planUi.tasks.filter((t) => t.isSystem && isReviewSysTask(t) && t.plannedDate === date).map(sysRow);
      const sysRows = planUi.tasks.filter((t) => t.isSystem && !(isReviewSysTask(t) && t.plannedDate && dayDates.has(t.plannedDate))).map(sysRow);
      const cards = [dayCard('any', '🔁 روتین روزانه (هر روز)', '', null, (t) => !t.plannedDate || !dayDates.has(t.plannedDate), sysRows, null)];
      days.forEach((d, di) => {
        const has = planUi.tasks.some((t) => !t.isSystem && t.plannedDate === d.date); // شامل تسک سرپرست
        const sysHere = sysOnDay(d.date);
        if ((d.kind === 'weekend' || d.kind === 'holiday') && !has && !sysHere.length) return; // روز تعطیلِ بدون تسک کارت ندارد
        cards.push(dayCard(d.date, fmtPlanDay(d.date), PLAN_DAY_BADGE[d.kind] || '', d.date, (t) => t.plannedDate === d.date, sysHere, di));
      });
      planUi.fresh.clear(); // انیمیشن ورود فقط یک‌بار
      body.appendChild(planEl('div', { class: 'pl-board' }, cards));
      if (planUi.undo) {
        const u = planUi.undo;
        body.appendChild(planEl('div', { class: 'plan-undo', role: 'status' }, planEl('span', { text: 'تسک حذف شد.' }), planEl('button', { type: 'button', text: 'بازگردانی', on: { click: () => {
          clearTimeout(planUi.undoTimer); planUi.undo = null;
          planUi.tasks.splice(Math.min(u.at, planUi.tasks.length), 0, u.t); planUi.fresh.add(u.t); planUi.focus = u.key; renderPlan();
        } } })));
      }
      body.appendChild(msg);
      body.appendChild(planEl('button', {
        type: 'button', class: 'btn primary', text: 'مرور',
        on: { click: () => { const e = planValidate(planUi.tasks, data); if (e) { planUi.msg = e; renderPlan(); return; } if (mine().length < data.minTasks) { planUi.msg = `حداقل ${data.minTasks} تسک لازم است.`; renderPlan(); return; } go('review'); } },
      }));
      return;
    }

    // review
    body.appendChild(planEl('div', { class: 'card' }, planEl('div', { text: `${mine().length} تسک برای این هفته ثبت می‌شود:` })));
    const rvDays = planDays(data);
    mine().forEach((t, i) => {
      const at = t.plannedDate ? rvDays.findIndex((d) => d.date === t.plannedDate) : -1;
      const num = planEl('span', { class: 'day-task-num', text: faDigits(i + 1) });
      num.setAttribute('aria-hidden', 'true');
      body.appendChild(planEl('div', { class: `list-item plan-review-item ${dayHueCls(at < 0 ? null : at)}` }, planEl('div', { class: 'day-task-main' }, num, prioBadge(t.priority), planEl('span', { class: 'plan-review-title', text: t.title })), planEl('div', { class: 'plan-meta', text: t.plannedDate ? fmtDate(t.plannedDate) : 'هر روز' })));
    });
    const submitBtn = planEl('button', { type: 'button', class: 'btn primary', text: 'ثبت برنامه' });
    submitBtn.addEventListener('click', async () => {
      try {
        await withBusy(submitBtn, async () => {
          await api('/plan', { method: 'PUT', body: { week: planUi.week, tasks: planPayload() } });
          return api('/plan/submit', { method: 'POST', body: { week: planUi.week } });
        });
        showToast('برنامه‌ی هفتگی ثبت شد.');
        planUi.focusTop = true;
        await openPlanWizard(planUi.week);
        if (typeof planUi.onSubmitted === 'function') { const cb = planUi.onSubmitted; planUi.onSubmitted = null; cb(); }
      } catch (err) {
        const code = err.data && err.data.code;
        if (code === 'PLAN_LOCKED' || code === 'MONTH_CLOSED') {
          // هفته بین ویرایش و ثبت شروع شد/ماه بسته شد ⇒ وضعیت تازه را بگیر (فقط‌خواندنی) و پیام سرور را نشان بده
          await openPlanWizard(planUi.week);
          planUi.msg = err.message;
          renderPlan();
          return;
        }
        planUi.msg = err.message; renderPlan();
      }
    });
    body.appendChild(planEl('button', { type: 'button', class: 'btn secondary', text: 'بازگشت به ویرایش', on: { click: () => go('tasks') } }));
    body.appendChild(submitBtn);
    body.appendChild(msg);
  }

  const planBack = $('#plan-back');
  if (planBack && typeof planBack.addEventListener === 'function') planBack.addEventListener('click', () => switchView('today'));

  // H5-ب: پیشرفتِ «x از y گزارش مشاهده شد» زنده بماند — وقتی کاربر از صفحه‌ی گزارش‌ها/پنل برمی‌گردد و برنامه‌ی فقط‌خواندنی باز است، دوباره از سرور گرفته می‌شود
  // (برنامه‌ی قابل‌ویرایش هرگز خودکار بازنویسی نمی‌شود تا پیش‌نویس کاربر نپرد).
  if (typeof document.addEventListener === 'function') {
    document.addEventListener('visibilitychange', () => {
      try {
        const view = $('#view-plan');
        if (document.visibilityState !== 'visible' || !view || view.classList.contains('hidden')) return;
        const d = planUi.data;
        if (d && d.editMode === 'readonly' && (d.tasks || []).some(isReviewSysTask)) openPlanWizard(planUi.week);
      } catch (_) { /* نادیده */ }
    });
  }

  // ---------- گزارش روزانه‌ی تسک‌ها (D7-ب): ویزارد «یک‌سؤال‌یک‌صفحه» ----------
  // دو حالت: checkout (قبل از خروج؛ پاسخ‌ها همراه /check-out می‌روند) و late (بعد از خروج/backfill؛ /daily-report با date).
  // سرور تا رد شدن همه‌ی گیت‌ها چیزی ذخیره نمی‌کند ⇒ UI پاسخ‌ها را در حافظه نگه می‌دارد و همان بدنه را دوباره می‌فرستد.
  const DR = window.DailyReport;
  const reportUi = { mode: 'checkout', date: '', today: '', tasks: [], answers: new Map(), extras: [], step: 'q', idx: 0, allowLater: false, body: null, msg: '', busy: false, teamReview: null, team: null, reviewDraft: new Map(), reviewOnly: false, returnView: 'today' };

  // ---- ذخیره‌ی خودکار پیش‌نویس گزارش: با رفتن به صفحه‌ی دیگر، بستن برنامه یا رفرش، پاسخ‌ها نمی‌پرند ----
  const draftKey = () => `fh_dr_draft_${state.me && state.me.id != null ? state.me.id : '0'}_${reportUi.mode}_${reportUi.date}`;
  function saveDraft() {
    try {
      if (reportUi.reviewOnly || !reportUi.date || !reportUi.tasks.length && !reportUi.extras.length) return;
      const answers = [...reportUi.answers.entries()];
      const has = answers.some(([, a]) => a && (a.status || a.reasonText)) || reportUi.extras.some((x) => (x.title || x.description));
      if (!has) { localStorage.removeItem(draftKey()); return; }
      localStorage.setItem(draftKey(), JSON.stringify({ answers, extras: reportUi.extras, step: reportUi.step, idx: reportUi.idx, at: Date.now() }));
    } catch (_) { /* ذخیره‌سازی اختیاری است */ }
  }
  function loadDraft() {
    try {
      const raw = localStorage.getItem(draftKey());
      if (!raw) return null;
      const d = JSON.parse(raw);
      if (!d || Date.now() - (d.at || 0) > 36 * 3600 * 1000) { localStorage.removeItem(draftKey()); return null; }
      return d;
    } catch (_) { return null; }
  }
  function clearDraft() { try { localStorage.removeItem(draftKey()); } catch (_) { /* نادیده */ } }
  function guardClosing(on) { try { const tg = window.Telegram && window.Telegram.WebApp; if (!tg) return; if (on && tg.enableClosingConfirmation) tg.enableClosingConfirmation(); else if (!on && tg.disableClosingConfirmation) tg.disableClosingConfirmation(); } catch (_) { /* نادیده */ } }
  try {
    if (typeof document.addEventListener === 'function') {
      document.addEventListener('input', (e) => { if (e.target && e.target.closest && e.target.closest('#dreport-body')) saveDraft(); });
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') saveDraft(); });
    }
    if (typeof window.addEventListener === 'function') window.addEventListener('pagehide', saveDraft);
  } catch (_) { /* محیط بدون رویداد */ }

  // دکمه‌ی بازگشتِ تلگرام/صفحه: یک مرحله عقب می‌رود (نه خروج کامل از ویزارد)؛ پاسخ‌ها حفظ می‌شوند
  function reportBack() {
    const ui = reportUi;
    if (ui.reviewOnly || ui.step === 'team' || ui.step === 'confirm') { if (ui.step === 'team' && !ui.reviewOnly) { ui.step = 'q'; renderReport(); return; } leaveReportView(); return; }
    if (ui.step === 'review') { ui.step = 'extra'; renderReport(); return; }
    if (ui.step === 'extra' && ui.tasks.length) { ui.step = 'q'; ui.idx = ui.tasks.length - 1; renderReport(); return; }
    if (ui.step === 'q' && ui.idx > 0) { ui.idx -= 1; ui.msg = ''; renderReport(); return; }
    saveDraft(); leaveReportView();
  }

  function leaveReportView() {
    const target = reportUi.reviewOnly ? reportUi.returnView : 'today';
    reportUi.reviewOnly = false;
    reportUi.team = null;
    switchView(target);
  }

  function dEl(tag, props, ...kids) {
    const e = planEl(tag, props, ...kids);
    if (props && props.attrs) Object.entries(props.attrs).forEach(([k, v]) => e.setAttribute(k, v));
    return e;
  }

  function reportAnswer(taskId) {
    if (!reportUi.answers.has(taskId)) reportUi.answers.set(taskId, DR.emptyAnswer());
    return reportUi.answers.get(taskId);
  }

  function hasReportBody(body) { return !!body && (Array.isArray(body.answers) && body.answers.length > 0 || Array.isArray(body.extra) && body.extra.length > 0); }

  function openReportWizard({ mode, date, today, tasks, body, allowLater, teamReview }) {
    reportUi.reviewOnly = false; reportUi.returnView = 'today';
    const same = reportUi.date === date && reportUi.mode === mode;
    const kept = same ? reportUi.answers : new Map();
    reportUi.mode = mode; reportUi.date = date; reportUi.today = today || date;
    reportUi.tasks = tasks || [];
    reportUi.answers = new Map([...kept, ...DR.seedFromBody(reportUi.tasks, body)]);
    if (body && Array.isArray(body.extra) && body.extra.length) reportUi.extras = body.extra.map((e) => ({ title: e.title || '', description: e.description || '' }));
    else if (!same) reportUi.extras = [];
    reportUi.allowLater = !!allowLater;
    reportUi.body = body || null;
    reportUi.msg = '';
    reportUi.busy = false;
    reportUi.teamReview = teamReview || null; // D9: مشاهده‌نشده‌ها/گزارش‌نداده‌ها برای تسک سیستمیِ سرپرست
    reportUi.team = null;
    // اول اولین تسکِ «مانع» (الزامی بدون پاسخ معتبر)؛ اگر نبود، اولین اختیاریِ دیده‌نشده تا کاربر بتواند پاسخش بدهد یا رد کند
    const blockIdx = reportUi.tasks.findIndex((t) => DR.unanswered([t], reportUi.answers, { today: reportUi.today }).length > 0);
    const optIdx = reportUi.tasks.findIndex((t) => DR.isOptional(t) && !reportUi.answers.has(t.id));
    const firstOpen = blockIdx >= 0 ? blockIdx : optIdx;
    reportUi.idx = firstOpen < 0 ? 0 : firstOpen;
    reportUi.restored = false;
    const draft = !body ? loadDraft() : null; // پیش‌نویسِ ذخیره‌شده (فقط وقتی پاسخی در حافظه نیست)
    if (draft && !same) {
      const ids = new Set(reportUi.tasks.map((t) => t.id));
      (draft.answers || []).forEach(([id, a]) => { if (ids.has(id) && !reportUi.answers.has(id)) reportUi.answers.set(id, a); });
      if (!reportUi.extras.length && Array.isArray(draft.extras)) reportUi.extras = draft.extras;
      reportUi.restored = true;
    }
    reportUi.step = !reportUi.tasks.length ? 'extra' : (firstOpen < 0 ? (mode === 'checkout' ? 'extra' : 'review') : 'q'); // خروج: وقتی همه پاسخ داده‌اند هم مرحله‌ی «کار خارج از برنامه» نشان داده شود
    if (draft && reportUi.restored && ['q', 'extra', 'review'].includes(draft.step) && Number.isInteger(draft.idx) && draft.idx < Math.max(1, reportUi.tasks.length)) { reportUi.step = draft.step === 'q' && !reportUi.tasks.length ? 'extra' : draft.step; reportUi.idx = draft.idx; }
    switchView('dreport');
    renderReport();
  }

  function openReportConfirm(body) {
    reportUi.step = 'confirm'; reportUi.body = body; reportUi.msg = '';
    switchView('dreport');
    renderReport();
  }

  // checkout: اگر تسکِ پاسخ‌نداده هست و حالت soft است، اول ویزارد با «بعداً پر می‌کنم»؛ در enforce سرور با 409 ویزارد را باز می‌کند
  async function submitCheckout(body) {
    if (!(await confirmCheckout())) return false;
    return doAction('/check-out', body || {}, 'خروج ثبت شد.');
  }

  async function startCheckout() {
    try {
      const readiness = await api('/checkout-readiness');
      const blocked = DR.pickCheckoutBlocker(readiness);
      const confirm = (readiness || []).find((item) => item.status === 'confirm');
      if (blocked) {
        showToast(`${blocked.title}: ${blocked.hint}`, true);
        if (blocked.actionView) switchView(blocked.actionView);
        return;
      }
      if (confirm && !(await confirmDialog(`${confirm.title}: ${confirm.hint}`, 'بررسی پیش از خروج', 'ادامه'))) return;
    } catch (_) { /* پیش‌بررسی فقط برای تجربهٔ کاربر است؛ سرور در /check-out مرجع نهایی می‌ماند. */ }
    try {
      const d = await api('/daily-tasks');
      // ویزارد هر بار که گزارش فعال است باز می‌شود (حتی بدون تسک یا وقتی همه پاسخ داده‌اند) تا «کار خارج از برنامه» همیشه در دسترس باشد؛
      // «بعداً پر می‌کنم» فقط در حالت soft است (در enforce سرور خروجِ بدون پاسخ را رد می‌کند).
      if (d && d.mode && d.mode !== 'off' && !d.fullDayOff) {
        openReportWizard({ mode: 'checkout', date: d.date, today: d.today, tasks: d.tasks || [], body: null, allowLater: d.mode === 'soft', teamReview: d.teamReview });
        return;
      }
    } catch (_) { /* پیش‌بررسی اختیاری است؛ تصمیم نهایی با /check-out */ }
    submitCheckout({});
  }

  async function openLateReport(date) {
    try {
      const d = await api('/daily-tasks?date=' + encodeURIComponent(date));
      if (!d.tasks || !d.tasks.some((t) => !t.optional)) { showToast('تسک بدون پاسخی برای این روز نمانده است.'); loadReportBanner(); return; } // A2: اختیاری‌ها «بدون پاسخ» حساب نمی‌شوند
      openReportWizard({ mode: 'late', date: d.date, today: d.today, tasks: d.tasks, body: null, allowLater: false, teamReview: d.teamReview });
    } catch (err) { showToast(err.message, true); }
  }

  // بنر «گزارش‌های تکمیل‌نشده» (backfill/soft)؛ خطای آن هرگز نمای امروز را نمی‌شکند
  async function loadReportBanner() {
    const box = $('#report-banner');
    if (!box) return;
    try {
      const g = await api('/report-backfill');
      box.textContent = '';
      if (!g || !g.days || !g.days.length) { box.classList.add('hidden'); return; }
      g.days.forEach((d) => {
        const msg = d.source === 'backfill'
          ? `خروج ${fmtDate(d.date)} به‌صورت خودکار بسته شد و گزارش ${d.pendingCount.toLocaleString('en-US')} تسک ثبت نشده است. تا ${(g.backfillDays || 0).toLocaleString('en-US')} روز می‌توانید تکمیل کنید.`
          : `گزارش ${d.pendingCount.toLocaleString('en-US')} تسکِ ${fmtDate(d.date)} هنوز ثبت نشده است؛ تا ۲۴ ساعت بعد از خروج می‌توانید تکمیل کنید.`;
        box.appendChild(dEl('div', { text: msg }));
        box.appendChild(dEl('button', { type: 'button', class: 'btn primary', text: 'تکمیل گزارش', on: { click: () => openLateReport(d.date) } }));
      });
      box.classList.remove('hidden');
    } catch (_) { box.classList.add('hidden'); }
  }

  // ---- D9: بررسی گزارش تیم (تسک سیستمیِ سرپرست) ----
  const reviewDraftOf = (userId) => {
    if (!reportUi.reviewDraft.has(userId)) reportUi.reviewDraft.set(userId, { comment: '', reaction: '' });
    return reportUi.reviewDraft.get(userId);
  };

  // بعد از مشاهده‌ی همه: سرور تسک را done کرده؛ فهرست تازه می‌گیریم و ویزارد را با همان پاسخ‌های قبلی دوباره باز می‌کنیم
  async function refreshAfterReview() {
    const ui = reportUi;
    if (ui.reviewOnly) {
      showToast('گزارش همه‌ی اعضای دارای گزارش مشاهده شد.');
      leaveReportView();
      return;
    }
    const q = ui.mode === 'late' ? '?date=' + encodeURIComponent(ui.date) : '';
    const d = await api('/daily-tasks' + q);
    showToast('گزارش همه‌ی اعضای دارای گزارش مشاهده شد.');
    openReportWizard({ mode: ui.mode, date: d.date, today: d.today, tasks: d.tasks || [], body: null, allowLater: ui.allowLater, teamReview: d.teamReview });
  }

  function setTeamReview(r) {
    const members = r.members || [];
    reportUi.team = { reviewDate: r.reviewDate, unreviewed: members.filter((m) => m.status === 'unreviewed'), noReport: members.filter((m) => m.status === 'no_report') };
  }

  async function openReviewInApp(reviewDate) {
    if (!reviewDate) return;
    try {
      const r = await api('/team-review?detail=1&date=' + encodeURIComponent(reviewDate));
      setTeamReview(r);
      if (!r.reviewDate || !reportUi.team.unreviewed.length) {
        showToast('گزارش مشاهده‌نشده‌ای نمانده است.');
        switchView('myday');
        return;
      }
      reportUi.reviewOnly = true; reportUi.returnView = 'myday';
      reportUi.step = 'team'; reportUi.msg = '';
      switchView('dreport');
      renderReport();
    } catch (err) { showToast(err.message, true); }
  }

  // «الان بررسی می‌کنم»: وضعیت تازه‌ی تیم را (با خلاصه‌ی گزارش‌ها) می‌گیرد؛ چیزی برای بررسی نمانده ⇒ مستقیم ادامه‌ی ویزارد
  async function openTeamStep() {
    const ui = reportUi;
    try {
      const q = ui.teamReview && ui.teamReview.reviewDate ? '&date=' + encodeURIComponent(ui.teamReview.reviewDate) : '';
      const r = await api('/team-review?detail=1' + q);
      setTeamReview(r);
      if (!r.reviewDate || !ui.team.unreviewed.length) { await refreshAfterReview(); return; }
      ui.step = 'team'; ui.msg = '';
      renderReport();
    } catch (err) { ui.msg = err.message; renderReport(); }
  }

  function radioChip(name, value, label, checked, onChange, extraClass) {
    const input = dEl('input', { type: 'radio', name, value, checked: !!checked, on: { change: () => onChange(value) } });
    return dEl('label', { class: 'dr-opt' + (extraClass ? ' ' + extraClass : '') + (checked ? ' on' : '') }, input, dEl('span', { text: label }));
  }

  function renderReport() {
    const body = $('#dreport-body');
    if (!body) return;
    body.innerHTML = '';
    const ui = reportUi;
    const opts = { today: ui.today };
    const total = ui.tasks.length;
    const heading = (text) => dEl('h4', { class: 'dr-q', id: 'dr-heading', text, attrs: { tabindex: '-1' } });
    const msg = dEl('div', { class: 'form-msg' + (ui.msg ? ' err' : ''), text: ui.msg, attrs: { role: 'status', 'aria-live': 'polite' } });
    $('#dreport-title').textContent = ui.reviewOnly ? 'بررسی گزارش تیم' : ui.mode === 'late' ? `تکمیل گزارش ${fmtDate(ui.date)}` : 'گزارش تسک‌های امروز';
    const focusHeading = () => { const h = $('#dr-heading'); if (h && h.focus) h.focus(); };
    const fail = (m) => { ui.msg = m; renderReport(); };
    guardClosing(!ui.reviewOnly);
    saveDraft();
    if (!ui.reviewOnly && ['q', 'extra', 'review'].includes(ui.step)) {
      const steps = ui.mode === 'checkout' ? ['تسک‌ها', 'کار اضافه', 'مرور و خروج'] : ['تسک‌ها', 'کار اضافه', 'مرور و ثبت'];
      const cur = ui.step === 'q' ? 0 : ui.step === 'extra' ? 1 : 2;
      const st = dEl('ol', { class: 'dr-steps', attrs: { 'aria-label': 'مراحل' } });
      steps.forEach((label, i) => st.appendChild(dEl('li', { class: i < cur ? 'done' : i === cur ? 'now' : '', attrs: i === cur ? { 'aria-current': 'step' } : {} }, dEl('i', { text: i < cur ? '✓' : String(i + 1).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[d]) }), dEl('span', { text: label }))));
      body.appendChild(st);
      if (ui.restored) { body.appendChild(dEl('div', { class: 'dr-restored', text: '💾 پاسخ‌هایی که قبلاً وارد کرده بودید برگردانده شد.' })); ui.restored = false; }
      if (ui.step === 'q' && ui.idx === 0) body.appendChild(dEl('div', { class: 'dr-intro' },
        dEl('strong', { text: ui.mode === 'checkout' ? 'برای خروج چه کار کنم؟' : 'تکمیل گزارش' }),
        dEl('p', { text: ui.mode === 'checkout' ? 'برای هر تسکِ امروز بگویید انجام شد یا نه. اگر انجام نشده، علتش را انتخاب کنید. آخرِ کار «ثبت گزارش و خروج» را بزنید؛ تا آن موقع خروجی ثبت نمی‌شود.' : 'برای هر تسک وضعیت را مشخص کنید و در پایان ثبت بزنید.' }),
        dEl('p', { class: 'dr-intro-save', text: 'هر چه وارد می‌کنید خودکار ذخیره می‌شود؛ اگر صفحه بسته شد، دوباره که آمدید پاسخ‌ها سر جایشان است.' })));
    }
    // R1: راهنمای صریح هنگام خروج (فقط در حالت checkout؛ در مرحله‌ی تأیید نهایی تکرار نمی‌شود)
    if (ui.mode === 'checkout' && (ui.step === 'q' && ui.idx > 0 || ui.step === 'extra')) body.appendChild(dEl('div', { class: 'plan-meta', text: 'قبل از خروج، وضعیت تسک‌های امروزتان را مشخص کنید؛ اگر انجام نشده، علتش را بنویسید.' }));
    // soft: «بعداً پر می‌کنم» از هر مرحله؛ فقط پاسخ‌های معتبرِ تا اینجا همراه خروج می‌رود و بقیه تا ۲۴ ساعت قابل تکمیل است
    const laterBtn = () => {
      const b = dEl('button', { type: 'button', class: 'btn warning', text: 'بعداً پر می‌کنم' });
      b.addEventListener('click', () => withBusy(b, () => doAction('/check-out', DR.buildBody({ tasks: ui.tasks, answers: ui.answers, extras: ui.extras }, opts), 'خروج ثبت شد.')));
      return b;
    };

    if (ui.step === 'q') {
      const t = ui.tasks[ui.idx];
      const a = reportAnswer(t.id);
      const urgent = DR.isUrgent(t); // E2: تسک فوری (سرور آن‌ها را بالای فهرست می‌دهد)
      const card = dEl('div', { class: 'card dr-card' + (urgent ? ' dr-card-urgent' : '') });
      card.appendChild(dEl('div', { class: 'dr-progress', text: `سؤال ${(ui.idx + 1).toLocaleString('en-US')} از ${total.toLocaleString('en-US')}`, attrs: { role: 'status' } }));
      const isReview = DR.isReviewTask(t); // D9: تسک سیستمیِ سرپرست؛ «انجام شد» فقط با مشاهده‌ی واقعی گزارش‌ها
      const optional = DR.isOptional(t); // A2: تسک اولویت کم؛ مانع خروج نیست و جدا از الزامی‌ها (آخر فهرست) می‌آید
      if (optional && !(ui.idx > 0 && DR.isOptional(ui.tasks[ui.idx - 1]))) card.appendChild(dEl('div', { class: 'dr-sep', text: 'تسک‌های اختیاری (جدا از الزامی‌ها)' }));
      card.appendChild(heading(isReview ? 'گزارش روز قبلِ تیم را بررسی کرده‌اید؟' : (urgent ? `تسک فوری «${t.title}» انجام شد؟` : `امروز تسک «${t.title}» انجام شد؟`)));
      if (urgent) {
        card.appendChild(urgentBadge(t));
        card.appendChild(dEl('div', { class: 'urgent-meta', text: urgentMetaText(t) }));
        if (t.urgentNote) card.appendChild(dEl('div', { class: 'plan-meta', text: t.urgentNote }));
      } else if (t.priority === 'high') card.appendChild(dEl('span', { class: 'prio-badge prio-high', text: 'اولویت بالا' }));
      if (optional) {
        card.appendChild(dEl('span', { class: 'dr-tag', text: 'اختیاری' }));
        card.appendChild(dEl('div', { class: 'plan-meta', text: 'اولویتِ این تسک کم است و ثبت خروج را مسدود نمی‌کند؛ اگر نخواستید پاسخ بدهید رد کنید.' }));
      }
      if (t.description && !isReview) card.appendChild(dEl('div', { class: 'plan-meta', text: t.description }));

      if (isReview) {
        const info = ui.teamReview;
        if (info) {
          const un = info.unreviewed || [];
          const nr = info.noReport || [];
          card.appendChild(dEl('div', { class: 'plan-meta' }, dEl('span', { class: 'mandatory-badge', text: MANDATORY_LABEL }), ` گزارش‌های ${fmtDate(info.reviewDate)}`));
          if (typeof info.reportCount === 'number' && info.reportCount > 0) card.appendChild(dEl('div', { class: 'plan-meta rv-progress-text', text: `${faNum(info.reviewedCount || 0)} از ${faNum(info.reportCount)} گزارش مشاهده شد`, attrs: { role: 'status' } }));
          card.appendChild(dEl('div', { class: 'rv-group', text: `مشاهده‌نشده (${un.length.toLocaleString('en-US')}): ${un.map((m) => m.fullName).join('، ') || '—'}` }));
          if (nr.length) card.appendChild(dEl('div', { class: 'plan-meta', text: `گزارش نداده‌اند (شرط تکمیل نیست): ${nr.map((m) => m.fullName).join('، ')}` }));
        }
        const choice = dEl('div', { class: 'dr-nav' });
        choice.appendChild(dEl('button', { type: 'button', class: 'btn primary', text: 'الان بررسی می‌کنم', on: { click: () => { openTeamStep(); } } }));
        choice.appendChild(dEl('button', { type: 'button', class: 'btn secondary', text: '❌ انجام نشد + علت', attrs: { 'aria-pressed': a.status === 'not_done' ? 'true' : 'false' }, on: { click: () => { a.status = 'not_done'; ui.msg = ''; renderReport(); } } }));
        card.appendChild(choice);
      } else {
        const st = dEl('fieldset', { class: 'dr-fieldset dr-status' }, dEl('legend', { class: 'sr-only', text: 'وضعیت تسک' }));
        DR.STATUS.forEach((s) => st.appendChild(radioChip('dr-status', s.value, `${s.icon} ${s.label}`, a.status === s.value, (v) => { a.status = v; ui.msg = ''; renderReport(); }, 'dr-opt-' + s.value)));
        card.appendChild(st);
      }

      if (a.status && a.status !== 'done') {
        const rs = dEl('fieldset', { class: 'dr-fieldset' }, dEl('legend', { text: 'علت' }));
        const chips = dEl('div', { class: 'dr-chips' });
        DR.REASONS.forEach((r) => chips.appendChild(radioChip('dr-reason', r.value, r.label, a.reasonCode === r.value, (v) => { a.reasonCode = v; ui.msg = ''; renderReport(); })));
        rs.appendChild(chips);
        card.appendChild(rs);
        const otherNeeded = a.reasonCode === 'other';
        card.appendChild(dEl('label', { class: 'dr-label', htmlFor: 'dr-reason-text', text: otherNeeded ? `توضیح علت (الزامی، حداقل ${DR.LIMITS.otherMin.toLocaleString('en-US')} نویسه)` : 'توضیح بیشتر (اختیاری)' }));
        card.appendChild(dEl('textarea', {
          id: 'dr-reason-text', rows: 3, maxLength: DR.LIMITS.reasonText, value: a.reasonText,
          on: { input: (e) => { a.reasonText = e.target.value; } },
        }));
        if (!isReview) { // تسک سیستمی انتقال/حذف ندارد
          const rsch = dEl('fieldset', { class: 'dr-fieldset' }, dEl('legend', { text: 'این تسک چه شود؟' }));
          const rchips = dEl('div', { class: 'dr-chips' });
          DR.rescheduleOptionsFor(t).forEach((r) => rchips.appendChild(radioChip('dr-res', r.value, r.label, a.resType === r.value, (v) => { a.resType = v; ui.msg = ''; renderReport(); })));
          rsch.appendChild(rchips);
          if (a.resType === 'date') {
            const sel = dEl('select', { id: 'dr-res-date', on: { change: (e) => { a.resDate = e.target.value; } }, attrs: { 'aria-label': 'تاریخ انتقال' } });
            sel.appendChild(dEl('option', { value: '', text: 'انتخاب تاریخ…' }));
            DR.futureDates(ui.today, 30).forEach((d) => sel.appendChild(dEl('option', { value: d, text: fmtDate(d), selected: a.resDate === d })));
            rsch.appendChild(sel);
          }
          card.appendChild(rsch);
        }
      }
      card.appendChild(msg);
      const nav = dEl('div', { class: 'dr-nav' });
      if (ui.idx > 0) nav.appendChild(dEl('button', { type: 'button', class: 'btn secondary', text: 'قبلی', on: { click: () => { ui.idx -= 1; ui.msg = ''; renderReport(); } } }));
      const skipping = optional && !a.status; // اختیاریِ دست‌نخورده: «رد کردن» بدون اعتبارسنجی؛ اگر وضعیتی زده شده، اعتبارسنجیِ معمول
      const lastOne = ui.idx === total - 1;
      nav.appendChild(dEl('button', {
        type: 'button', class: 'btn primary', text: skipping ? (lastOne ? 'رد کردن و ادامه' : 'رد کردن') : (lastOne ? 'ادامه' : 'بعدی'),
        on: { click: () => { if (!skipping) { const e = DR.validateAnswer(a, DR.taskOpts(t, opts)); if (e) { fail(e); return; } } ui.msg = ''; if (lastOne) ui.step = 'extra'; else ui.idx += 1; renderReport(); } },
      }));
      if (ui.allowLater) nav.appendChild(laterBtn());
      card.appendChild(nav);
      body.appendChild(card);
      focusHeading();
      return;
    }

    if (ui.step === 'team') { // D9: «الان بررسی می‌کنم» — هر گزارش جدا «مشاهده شد» می‌خورد (کامنت/واکنش اختیاری)
      const team = ui.team || { reviewDate: '', unreviewed: [], noReport: [] };
      const card = dEl('div', { class: 'card dr-card' });
      card.appendChild(heading(`گزارش‌های ${fmtDate(team.reviewDate)} تیم`));
      card.appendChild(dEl('div', { class: 'plan-meta', text: `${team.unreviewed.length.toLocaleString('en-US')} گزارش مشاهده‌نشده · کامنت و واکنش اختیاری است.` }));
      team.unreviewed.forEach((m) => {
        const draft = reviewDraftOf(m.userId);
        const row = dEl('div', { class: 'list-item rv-member' });
        row.appendChild(dEl('strong', { text: m.fullName }));
        const line = DR.reportLine(m.report);
        if (line) row.appendChild(dEl('div', { class: 'plan-meta', text: line }));
        const items = (m.report && m.report.items) || [];
        if (items.length) {
          const det = dEl('details', { class: 'rv-items' }, dEl('summary', { text: 'جزئیات گزارش' }));
          items.forEach((it) => {
            const s = DR.STATUS.find((x) => x.value === it.status);
            const reason = DR.REASONS.find((x) => x.value === it.reasonCode);
            det.appendChild(dEl('div', { class: 'plan-meta', text: [`${s ? s.icon : '⚪'} ${it.title}${it.outOfPlan ? ' (خارج از برنامه)' : ''}`, reason && it.status !== 'done' ? reason.label : '', it.reasonText || ''].filter(Boolean).join(' — ') }));
          });
          row.appendChild(det);
        }
        const chips = dEl('div', { class: 'dr-chips', attrs: { role: 'radiogroup', 'aria-label': `واکنش به گزارش ${m.fullName}` } });
        [{ value: '', label: 'بدون واکنش', icon: '' }, ...DR.REVIEW_REACTIONS].forEach((r) => chips.appendChild(radioChip(`rv-react-${m.userId}`, r.value, `${r.icon} ${r.label}`.trim(), draft.reaction === r.value, (v) => {
          draft.reaction = v; // بدون رندر مجدد تا فوکوس/متنِ تایپ‌شده نپرد
          chips.querySelectorAll('.dr-opt').forEach((el) => { const inp = el.querySelector('input'); el.classList.toggle('on', !!inp && inp.value === v); });
        })));
        row.appendChild(chips);
        row.appendChild(dEl('textarea', { rows: 2, maxLength: DR.LIMITS.reviewComment, value: draft.comment, placeholder: 'کامنت برای همکار (اختیاری؛ برایش ارسال می‌شود)', on: { input: (e) => { draft.comment = e.target.value; } }, attrs: { 'aria-label': `کامنت برای ${m.fullName}` } }));
        const seen = dEl('button', { type: 'button', class: 'btn primary', text: '✔ مشاهده شد' });
        seen.addEventListener('click', () => withBusy(seen, async () => {
          const bad = DR.validateReview(draft);
          if (bad) { fail(bad); return; }
          try {
            const hadComment = !!String(draft.comment || '').trim();
            const res = await api('/report-reviews', { method: 'POST', body: DR.buildReviewBody({ subjectUserId: m.userId, reportDate: team.reviewDate, comment: draft.comment, reaction: draft.reaction }) });
            team.unreviewed = team.unreviewed.filter((x) => x.userId !== m.userId);
            ui.reviewDraft.delete(m.userId);
            if (res && res.state && res.state.complete || !team.unreviewed.length) { await refreshAfterReview(); return; }
            showToast(hadComment ? 'مشاهده شد؛ کامنت برای همکار ارسال می‌شود.' : 'مشاهده شد.');
            ui.msg = '';
            renderReport();
          } catch (err) { ui.msg = err.message; renderReport(); }
        }));
        row.appendChild(seen);
        card.appendChild(row);
      });
      if (team.noReport.length) card.appendChild(dEl('div', { class: 'plan-meta', text: `گزارش نداده‌اند (شرط تکمیل نیست): ${team.noReport.map((m) => m.fullName).join('، ')}` }));
      card.appendChild(msg);
      const nav = dEl('div', { class: 'dr-nav' });
      nav.appendChild(dEl('button', { type: 'button', class: 'btn secondary', text: 'بازگشت', on: { click: () => { if (ui.reviewOnly) { leaveReportView(); return; } ui.step = 'q'; ui.msg = ''; renderReport(); } } }));
      card.appendChild(nav);
      body.appendChild(card);
      focusHeading();
      return;
    }

    if (ui.step === 'extra') {
      const card = dEl('div', { class: 'card dr-card' });
      card.classList.add('dr-extra-card');
      card.appendChild(heading('کار خارج از برنامه'));
      card.appendChild(dEl('div', { class: 'plan-meta dr-extra-intro', text: 'کاری انجام دادید که در برنامه نبود؟ (اختیاری)' }));
      let freshInput = null; // ردیفی که همین حالا اضافه شد: انیمیشن ورود + فوکوس
      ui.extras.forEach((x, i) => {
        const fresh = i === ui.extraFresh;
        const row = dEl('div', { class: 'dr-extra' + (fresh ? ' is-entering' : '') });
        const head = dEl('div', { class: 'dr-extra-head' });
        head.appendChild(dEl('span', { class: 'dr-extra-num', text: (i + 1).toLocaleString('en-US') }));
        head.appendChild(dEl('span', { class: 'dr-extra-label', text: 'کار خارج از برنامه' }));
        head.appendChild(dEl('button', { type: 'button', class: 'dr-extra-del', text: '✕', on: { click: () => { if (row.classList.contains('is-leaving')) return; row.classList.add('is-leaving'); const wait = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 220; setTimeout(() => { ui.extras.splice(i, 1); ui.extraFresh = -1; renderReport(); }, wait); } }, attrs: { 'aria-label': `حذف کار خارج از برنامه ${i + 1}`, title: 'حذف' } }));
        row.appendChild(head);
        const titleInput = dEl('input', { type: 'text', class: 'dr-extra-input', value: x.title, maxLength: DR.LIMITS.extraTitle, placeholder: 'عنوان کار، مثلاً «پیگیری مشتری»', on: { input: (e) => { x.title = e.target.value; } }, attrs: { 'aria-label': `عنوان کار خارج از برنامه ${i + 1}` } });
        if (fresh) freshInput = titleInput;
        row.appendChild(titleInput);
        row.appendChild(dEl('textarea', { class: 'dr-extra-input', rows: 2, value: x.description, maxLength: DR.LIMITS.extraDesc, placeholder: 'توضیح (اختیاری)', on: { input: (e) => { x.description = e.target.value; } }, attrs: { 'aria-label': `توضیح کار خارج از برنامه ${i + 1}` } }));
        card.appendChild(row);
      });
      if (!ui.extras.length) card.appendChild(dEl('div', { class: 'dr-extra-empty', text: 'کار اضافه‌ای نداشتید؟ مستقیم «مرور» را بزنید.' }));
      if (ui.extras.length < DR.LIMITS.maxExtra) card.appendChild(dEl('button', { type: 'button', class: 'dr-extra-add', text: '+ افزودن کار', on: { click: () => { ui.extras.push({ title: '', description: '' }); ui.extraFresh = ui.extras.length - 1; renderReport(); } } }));
      card.appendChild(msg);
      const nav = dEl('div', { class: 'dr-nav' });
      if (total) nav.appendChild(dEl('button', { type: 'button', class: 'btn secondary', text: 'قبلی', on: { click: () => { ui.step = 'q'; ui.idx = total - 1; ui.msg = ''; renderReport(); } } }));
      nav.appendChild(dEl('button', {
        type: 'button', class: 'btn primary', text: 'مرور',
        on: { click: () => {
          ui.extras = ui.extras.filter((x) => String(x.title || '').trim() || String(x.description || '').trim());
          const bad = ui.extras.map((x) => DR.validateExtra(x)).find(Boolean);
          if (bad) { fail(bad); return; }
          ui.msg = ''; ui.step = 'review'; renderReport();
        } },
      }));
      if (ui.allowLater) nav.appendChild(laterBtn());
      card.appendChild(nav);
      body.appendChild(card);
      if (freshInput) { ui.extraFresh = -1; freshInput.focus({ preventScroll: true }); freshInput.scrollIntoView({ block: 'center', behavior: 'smooth' }); } else focusHeading();
      return;
    }

    if (ui.step === 'confirm') {
      const card = dEl('div', { class: 'card dr-card' });
      card.appendChild(heading('تأیید خروج'));
      card.appendChild(dEl('div', { text: 'گزارش امروز و برنامه‌ی هفته‌ی بعد آماده است. خروج را تأیید می‌کنید؟' }));
      card.appendChild(msg);
      const nav = dEl('div', { class: 'dr-nav' });
      nav.appendChild(dEl('button', { type: 'button', class: 'btn secondary', text: 'انصراف', on: { click: () => switchView('today') } }));
      const ok = dEl('button', { type: 'button', class: 'btn primary', text: 'تأیید خروج' });
      ok.addEventListener('click', () => withBusy(ok, async () => { await doAction('/check-out', ui.body || {}, 'خروج ثبت شد.'); }));
      nav.appendChild(ok);
      card.appendChild(nav);
      body.appendChild(card);
      focusHeading();
      return;
    }

    // review
    const sum = DR.summarize(ui.tasks, ui.answers);
    const missing = DR.unanswered(ui.tasks, ui.answers, opts);
    const card = dEl('div', { class: 'card dr-card' });
    card.appendChild(heading('مرور گزارش'));
    const skippedOpt = DR.skippedOptional(ui.tasks, ui.answers);
    card.appendChild(dEl('div', { class: 'plan-meta', text: `${sum.done.toLocaleString('en-US')} انجام شد · ${sum.partial.toLocaleString('en-US')} نیمه‌کاره · ${sum.not_done.toLocaleString('en-US')} انجام نشد${sum.missing ? ' · ' + sum.missing.toLocaleString('en-US') + ' بدون پاسخ' : ''}${skippedOpt ? ' · ' + skippedOpt.toLocaleString('en-US') + ' اختیاری رد شد' : ''}` }));
    ui.tasks.forEach((t, i) => {
      const a = ui.answers.get(t.id);
      const s = a && DR.STATUS.find((x) => x.value === a.status);
      if (DR.isOptional(t) && !(i > 0 && DR.isOptional(ui.tasks[i - 1]))) card.appendChild(dEl('div', { class: 'dr-sep', text: 'اختیاری' })); // A2: جدا از الزامی‌ها
      const row = dEl('div', { class: 'list-item dr-review-row' });
      row.appendChild(dEl('div', { text: `${s ? s.icon : '⚪'} ${DR.isUrgent(t) ? (t.systemKey === 'remote_work' ? REMOTE_LABEL : URGENT_LABEL) + ' ' : ''}${t.title}${DR.isOptional(t) ? ' (اختیاری)' : ''}` }));
      if (a && a.status && a.status !== 'done') {
        const r = DR.REASONS.find((x) => x.value === a.reasonCode);
        row.appendChild(dEl('div', { class: 'plan-meta', text: [r ? r.label : '', String(a.reasonText || '').trim()].filter(Boolean).join(' — ') }));
      }
      row.appendChild(dEl('button', { type: 'button', class: 'btn secondary', text: 'ویرایش', on: { click: () => { ui.step = 'q'; ui.idx = i; ui.msg = ''; renderReport(); } } }));
      card.appendChild(row);
    });
    if (ui.extras.length) card.appendChild(dEl('div', { class: 'plan-meta', text: `${ui.extras.length.toLocaleString('en-US')} کار خارج از برنامه` }));
    card.appendChild(msg);
    const nav = dEl('div', { class: 'dr-nav' });
    nav.appendChild(dEl('button', { type: 'button', class: 'btn secondary', text: 'قبلی', on: { click: () => { ui.step = 'extra'; ui.msg = ''; renderReport(); } } }));
    const bodyOf = () => DR.buildBody({ tasks: ui.tasks, answers: ui.answers, extras: ui.extras, date: ui.mode === 'late' ? ui.date : undefined }, opts);
    if (ui.mode === 'checkout') {
      const go = dEl('button', { type: 'button', class: 'btn primary', text: 'ثبت گزارش و خروج', disabled: missing.length > 0 });
      go.addEventListener('click', () => withBusy(go, () => submitCheckout(bodyOf())));
      nav.appendChild(go);
      if (ui.allowLater) nav.appendChild(laterBtn());
    } else {
      const b = bodyOf();
      const send = dEl('button', { type: 'button', class: 'btn primary', text: 'ثبت گزارش', disabled: !(b.answers.length || b.extra.length) });
      send.addEventListener('click', () => withBusy(send, async () => {
        try {
          const res = await api('/daily-report', { method: 'POST', body: bodyOf() });
          const cheer = DR.encouragementOf(res);
          const left = res && res.tasks ? res.tasks.filter((t) => !t.optional).length : 0; // A2: اختیاری‌ها «هنوز بدون پاسخ» حساب نمی‌شوند
          showToast([left ? `گزارش ثبت شد؛ ${left.toLocaleString('en-US')} تسک هنوز بدون پاسخ است.` : 'گزارش ثبت شد.', cheer].filter(Boolean).join(' '));
          clearDraft(); guardClosing(false); reportUi.answers = new Map(); reportUi.extras = [];
          switchView('today');
          loadReportBanner();
        } catch (err) { ui.msg = err.message; renderReport(); }
      }));
      nav.appendChild(send);
    }
    card.appendChild(nav);
    body.appendChild(card);
    focusHeading();
  }

  const dreportBack = $('#dreport-back');
  if (dreportBack && typeof dreportBack.addEventListener === 'function') dreportBack.addEventListener('click', () => { saveDraft(); leaveReportView(); }); // addEventListener('click', leaveReportView)

  // ---- فرم‌های دورکاری (خارج از بلوک اصلی: ساخت DOM با فیلدهای پویا) ----
  const asciiDigits = (v) => String(v == null ? '' : v).replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
  // «۱۸:۳۰» / «1830» / «18.30» ⇒ «18:30»؛ نامعتبر ⇒ ''
  function normClock(v) {
    const m = /^(\d{1,2})\s*[:٫.]?\s*(\d{2})$/.exec(asciiDigits(v).trim());
    if (!m) return '';
    const h = Number(m[1]); const mi = Number(m[2]);
    return h > 23 || mi > 59 ? '' : `${String(h).padStart(2, '0')}:${m[2]}`;
  }

  // گزارش تسک‌های پایان دورکاری: ردیف‌های «عنوان + مدت» ⇒ Promise<[{title, minutes}] | null>
  function remoteTasksSheet({ netMin, prefill = [], note = '' }) {
    return new Promise((resolve) => {
      const backdrop = rEl('div', 'remote-backdrop');
      const box = rEl('div', 'remote-dialog remote-report-dialog');
      box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true');
      box.appendChild(rEl('h2', 'remote-dialog-title', 'گزارش پایان دورکاری'));
      box.appendChild(rEl('p', 'remote-dialog-text', `ساعت خالص دورکاری شما ${fmtDuration(netMin)} است. کارهایی را که انجام داده‌اید با مدت هرکدام بنویسید.`));
      const rows = rEl('div', 'rr-rows');
      const sum = rEl('div', 'rr-sum');
      const msg = rEl('div', 'rr-msg', note); msg.setAttribute('role', 'alert');
      // مدت فقط به شکل کامل «ساعت:دقیقه» (۰۱:۳۰) معتبر است؛ ورودی ناقص (مثل «۱۸:۳» یا «۱۸») ⇒ ۰
      const parseMin = (v) => {
        const m = /^(\d{2}):([0-5]\d)$/.exec(asciiDigits(v).trim());
        return m ? Number(m[1]) * 60 + Number(m[2]) : 0;
      };
      const toHHMM = (min) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
      const digitsOf = (s) => asciiDigits(s).replace(/\D/g, '');
      // ماسک «ساعت:دقیقه»: کاربر فقط رقم می‌زند؛ با رسیدن به رقم سوم «:» خودکار می‌آید و رقم سوم و چهارم دقیقه‌اند
      const maskDuration = (el, ev) => {
        const prevDigits = digitsOf(el._prev || '');
        const caret = el.selectionStart == null ? el.value.length : el.selectionStart;
        let d = digitsOf(el.value);
        let before = digitsOf(el.value.slice(0, caret)).length;
        const type = ev && ev.inputType;
        if (d.length === prevDigits.length && before > 0 && type === 'deleteContentBackward') { d = d.slice(0, before - 1) + d.slice(before); before -= 1; } // پاک‌کردنِ «:» ⇒ رقم قبل از آن حذف شود
        else if (d.length === prevDigits.length && type === 'deleteContentForward') d = d.slice(0, before) + d.slice(before + 1);
        else if (type === 'insertFromPaste') { // «1:30» یا «1.30» چسبانده‌شده ⇒ ساعتِ تک‌رقمی صفر پشتش می‌گیرد
          const p = /^\s*(\d{1,2})\s*[:٫.]\s*(\d{1,2})\s*$/.exec(asciiDigits(el.value));
          if (p) { d = p[1].padStart(2, '0') + p[2].padStart(2, '0'); before = d.length; }
        } else if (ev && /^[:٫.]$/.test(ev.data || '') && d.length === 1) { d = `0${d}`; before = 2; } // «1» و بعد «:» ⇒ «01»
        d = d.slice(0, 4);
        before = Math.min(before, d.length);
        const out = d.length > 2 ? `${d.slice(0, 2)}:${d.slice(2)}` : d;
        if (out !== el.value) {
          el.value = out;
          const pos = before > 2 ? before + 1 : before;
          try { el.setSelectionRange(pos, pos); } catch (_) { /* برخی کیبوردها */ }
        }
        el._prev = out;
        el.setAttribute('aria-invalid', out.length === 5 && !parseMin(out) ? 'true' : 'false');
      };
      const refresh = () => {
        const total = [...rows.querySelectorAll('.rr-min')].reduce((n, el) => n + parseMin(el.value), 0);
        sum.textContent = `جمع مدت‌ها: ${fmtDuration(total)} از ${fmtDuration(netMin)}`;
        sum.classList.toggle('is-over', total > netMin + 10);
      };
      const addRow = (title = '', minutes = '') => {
        if (rows.children.length >= 20) return;
        const row = rEl('div', 'rr-row');
        const t = document.createElement('input'); t.type = 'text'; t.className = 'rr-title'; t.maxLength = 120; t.placeholder = 'عنوان کار'; t.value = title; t.setAttribute('aria-label', 'عنوان کار');
        const m = document.createElement('input'); m.type = 'text'; m.className = 'rr-min'; m.setAttribute('inputmode', 'numeric'); m.maxLength = 5; m.placeholder = '00:00'; m.dir = 'ltr'; m.autocomplete = 'off';
        m.setAttribute('aria-label', 'مدت (ساعت و دقیقه، مثل ۰۱:۳۰)');
        m.value = typeof minutes === 'number' ? toHHMM(minutes) : String(minutes || ''); m._prev = m.value;
        m.addEventListener('input', (ev) => { maskDuration(m, ev); refresh(); });
        const x = rEl('button', 'rr-x', '✕'); x.type = 'button'; x.setAttribute('aria-label', 'حذف ردیف');
        x.addEventListener('click', () => { if (rows.children.length > 1) { row.remove(); refresh(); } else { t.value = ''; m.value = ''; m._prev = ''; m.setAttribute('aria-invalid', 'false'); refresh(); } });
        row.append(t, m, x); rows.appendChild(row);
      };
      (prefill.length ? prefill : ['']).slice(0, 20).forEach((p) => addRow(typeof p === 'string' ? p : p.title, typeof p === 'string' ? '' : (p.minutes || '')));
      const add = rEl('button', 'btn ghost rr-add', '＋ افزودن کار'); add.type = 'button'; add.addEventListener('click', () => { addRow(); const last = rows.lastChild; if (last) last.firstChild.focus(); });
      const actions = rEl('div', 'remote-dialog-actions');
      const finish = (answer) => { document.removeEventListener('keydown', onKey); if (backdrop.parentNode) backdrop.parentNode.removeChild(backdrop); resolve(answer); };
      const yes = rEl('button', 'btn primary', 'ثبت خروج دورکاری'); yes.type = 'button';
      yes.addEventListener('click', () => {
        const tasks = [...rows.children].map((r) => ({ title: r.querySelector('.rr-title').value.trim(), minutes: asciiDigits(r.querySelector('.rr-min').value).trim() })).filter((t) => t.title || t.minutes);
        if (!tasks.length) { msg.textContent = 'دست‌کم یک کار را بنویسید.'; return; }
        const bad = tasks.find((t) => !t.title || !parseMin(t.minutes));
        if (bad) { msg.textContent = !bad.title ? 'عنوان هر کار را بنویسید.' : `مدت «${bad.title}» را کامل و به شکل ساعت:دقیقه بنویسید (مثلاً ۰۱:۳۰ یعنی یک ساعت و سی دقیقه).`; return; }
        finish(tasks);
      });
      const no = rEl('button', 'btn secondary', 'انصراف'); no.type = 'button'; no.addEventListener('click', () => finish(null));
      const onKey = (event) => { if (event.key === 'Escape') finish(null); }; document.addEventListener('keydown', onKey);
      actions.append(no, yes);
      box.append(rows, add, sum, msg, actions); backdrop.appendChild(box);
      backdrop.addEventListener('click', (event) => { if (event.target === backdrop) finish(null); });
      document.body.appendChild(backdrop); refresh();
      const first = rows.querySelector('input'); if (first) first.focus();
    });
  }

  function setRemoteRing(pct) { $('#remote-progress-bar').style.strokeDashoffset = String(100 - Math.max(0, Math.min(100, pct))); }

  // ---------- دورکاری (R4، فاز ۱۴) ----------
  // «داخل/خارج شبکه» را فقط سرور از req.ip تعیین می‌کند (GET /network-state)؛ کلاینت هیچ پرچمی نمی‌فرستد و فقط نتیجه را نشان می‌دهد.
  //  • inNetwork یا viaMission (یا هر خطا در گرفتن وضعیت) ⇒ رفتار فعلی بدون هیچ تغییر؛ ماموریت بر دورکاری اولویت دارد.
  //  • remoteAllowed ⇒ دیالوگ پیام دورکاری با «تأیید» / «خروج»؛ «تأیید» ⇒ حالت دورکاری (نمای view-remote + نوار پایین مخصوص).
  //  • اگر هنگام کار یکی از چهار مسیر تردد کد OUT_OF_NETWORK بدهد، همان دیالوگ به‌جای توست خطا نشان داده می‌شود.
  // انتخاب کاربر (remoteUi.accepted) در حافظه‌ی همین نشست می‌ماند تا هر رندر دوباره دیالوگ نیاید.
  // همه‌ی متن‌ها (از جمله یادداشت سرپرست) فقط با textContent درج می‌شوند.
  const REMOTE_MSG = 'شما در فرازهنر حضور ندارید. می‌توانید ساعت خود را به‌عنوان دورکار ثبت کنید و پس از بررسی سرپرست مربوطه، در آخر هفته ساعتتان لحاظ می‌شود.';
  const REMOTE_STATUS = { pending: 'در انتظار بررسی', approved: 'تأیید شده', rejected: 'رد شده', cancelled: 'لغو شده' };
  const REMOTE_VIEWS = ['remote', 'remote-history'];
  const OUT_OF_NETWORK_PATHS = ['/check-in', '/check-out', '/re-check-in', '/temp-check-out', '/break/start', '/break/end'];

  function rEl(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  // خطا یا پاسخ نامعتبر ⇒ remoteAllowed=false (رفتار فعلی)؛ سرور خودش تردد بیرون از شبکه را رد می‌کند
  async function fetchNetworkState() {
    try {
      const s = await api('/network-state');
      const net = { inNetwork: s.inNetwork === true, viaMission: s.viaMission === true, remoteAllowed: s.remoteAllowed === true };
      if (s.locationAvailable === true) net.locationAvailable = true;
      if (s.viaLocation === true) net.viaLocation = true;
      return net;
    } catch (_) {
      return { inNetwork: false, viaMission: false, remoteAllowed: false };
    }
  }

  function closeRemoteDialog() {
    const d = remoteUi.dialog;
    if (!d) return;
    document.removeEventListener('keydown', onRemoteDialogKey, true);
    remoteUi.onEscape = null;
    if (d.parentNode) d.parentNode.removeChild(d);
    remoteUi.dialog = null;
  }

  // Esc برابر «خروج»؛ Tab داخل دیالوگ می‌چرخد (تله‌ی فوکوس)
  function onRemoteDialogKey(ev) {
    const root = remoteUi.dialog;
    if (!root) return;
    if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); if (remoteUi.onEscape) remoteUi.onEscape(); else exitRemoteFlow(); return; }
    if (ev.key !== 'Tab') return;
    const items = Array.from(root.querySelectorAll('button:not([disabled])'));
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;
    if (!root.contains(active)) { ev.preventDefault(); first.focus(); }
    else if (ev.shiftKey && active === first) { ev.preventDefault(); last.focus(); }
    else if (!ev.shiftKey && active === last) { ev.preventDefault(); first.focus(); }
  }

  function showRemoteDialog() {
    if (remoteUi.dialog) return;
    const backdrop = rEl('div', 'remote-backdrop');
    const box = rEl('div', 'remote-dialog');
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-labelledby', 'remote-dialog-title');
    box.setAttribute('aria-describedby', 'remote-dialog-text');
    box.setAttribute('tabindex', '-1');
    const title = rEl('h2', 'remote-dialog-title', 'خارج از شبکه‌ی شرکت');
    title.id = 'remote-dialog-title';
    const text = rEl('p', 'remote-dialog-text', REMOTE_MSG);
    text.id = 'remote-dialog-text';
    const actions = rEl('div', 'remote-dialog-actions');
    const confirmBtn = rEl('button', 'btn primary', 'تأیید');
    confirmBtn.type = 'button';
    confirmBtn.addEventListener('click', acceptRemote);
    const exitBtn = rEl('button', 'btn secondary', 'خروج');
    exitBtn.type = 'button';
    exitBtn.addEventListener('click', exitRemoteFlow);
    actions.appendChild(confirmBtn);
    actions.appendChild(exitBtn);
    box.appendChild(title);
    box.appendChild(text);
    box.appendChild(actions);
    backdrop.appendChild(box);
    document.body.appendChild(backdrop);
    remoteUi.dialog = backdrop;
    document.addEventListener('keydown', onRemoteDialogKey, true);
    confirmBtn.focus();
  }

  function acceptRemote() {
    closeRemoteDialog();
    remoteUi.accepted = true;
    enterRemoteMode();
  }

  // «خروج»: داخل تلگرام برنامه بسته می‌شود؛ جایی که tg.close() نیست (مرورگر معمولی) صفحه‌ی ساده‌ی «باید داخل شبکه باشید» می‌ماند
  function exitRemoteFlow() {
    closeRemoteDialog();
    remoteUi.active = false;
    stopTimer();
    $('#app').classList.add('hidden');
    $('#out-of-network').classList.remove('hidden');
    try { if (tg && typeof tg.close === 'function') tg.close(); } catch (_) { /* نسخه‌های قدیمی تلگرام */ }
  }

  function enterRemoteMode() {
    remoteUi.active = true;
    stopTimer();
    state.breakNoteTick = null;
    $('#app').classList.remove('hidden');
    $('#app').classList.add('remote-mode');
    switchView('remote');
    const t = $('#remote-title');
    if (t && typeof t.focus === 'function') { try { t.focus(); } catch (_) { /* ignore */ } }
  }

  // سرور دیگر دورکاری را مجاز نمی‌داند (وارد شبکه شده، ماموریت گرفته یا تنظیم خاموش شده) ⇒ برگشت به رفتار عادی
  async function leaveRemoteMode(message) {
    remoteUi.active = false;
    remoteUi.accepted = false;
    remoteUi.today = null;
    stopTimer();
    $('#app').classList.remove('remote-mode');
    if (message) showToast(message, true);
    showTodaySkeleton(true);
    try { await loadToday(); } catch (err) { showToast(err.message, true); } finally { showTodaySkeleton(false); }
    switchView('today');
  }

  // خطای OUT_OF_NETWORK یکی از چهار مسیر تردد: اگر سرور دورکاری را مجاز می‌داند دیالوگ/حالت دورکاری، وگرنه همان پیام خطای قبلی
  async function handleOutOfNetwork(fallbackMsg) {
    const net = await fetchNetworkState();
    const failure = locationUi.failure;
    locationUi.failure = null;
    if (net.locationAvailable) {
      state.network = net;
      if (failure) showLocationFailed(failure, net);
      else showLocationAsk(net);
      return;
    }
    if (!net.remoteAllowed) { showToast(fallbackMsg, true); return; }
    if (remoteUi.accepted) enterRemoteMode();
    else showRemoteDialog();
  }

  // ---------- ثبت با لوکیشن ----------
  // وقتی سرور IP را در شبکه‌ی شرکت تشخیص نداد و ثبت با لوکیشن روشن است: اول می‌پرسیم، بعد موقعیت را برای سرور می‌فرستیم.
  // داخل محدوده ⇒ پنل اصلی؛ خارج/نادقیق/بدون دسترسی ⇒ پیام و بعد پنل دورکاری.
  const LOCATION_FAIL_MSG = 'شما در محدوده‌ی موردنظر نیستید یا لوکیشن شما موقعیت درستی نمی‌دهد.';

  function showChoiceDialog(titleText, message, buttons, onEscape) {
    closeRemoteDialog();
    const backdrop = rEl('div', 'remote-backdrop');
    const box = rEl('div', 'remote-dialog');
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-labelledby', 'remote-dialog-title');
    box.setAttribute('aria-describedby', 'remote-dialog-text');
    box.setAttribute('tabindex', '-1');
    const title = rEl('h2', 'remote-dialog-title', titleText);
    title.id = 'remote-dialog-title';
    const text = rEl('p', 'remote-dialog-text', message);
    text.id = 'remote-dialog-text';
    text.setAttribute('aria-live', 'polite');
    const actions = rEl('div', 'remote-dialog-actions');
    const nodes = buttons.map((b) => {
      const el = rEl('button', 'btn ' + b.cls, b.label);
      el.type = 'button';
      el.addEventListener('click', b.handler);
      actions.appendChild(el);
      return el;
    });
    box.appendChild(title);
    box.appendChild(text);
    box.appendChild(actions);
    backdrop.appendChild(box);
    document.body.appendChild(backdrop);
    remoteUi.dialog = backdrop;
    remoteUi.onEscape = onEscape;
    document.addEventListener('keydown', onRemoteDialogKey, true);
    if (nodes[0]) nodes[0].focus(); else box.focus();
  }

  // پنل اصلی، یا (اگر سرور دورکاری را مجاز بداند) دیالوگ/حالت دورکاری
  async function openForNetwork(net) {
    if (net.remoteAllowed) {
      if (remoteUi.accepted) enterRemoteMode();
      else showRemoteDialog();
      return;
    }
    await openMainPanel();
  }

  async function openMainPanel() {
    remoteUi.active = false;
    $('#app').classList.remove('remote-mode');
    $('#app').classList.remove('hidden');
    if (REMOTE_VIEWS.includes(state.currentView)) switchView('today');
    showTodaySkeleton(true);
    try { await loadToday(); } finally { showTodaySkeleton(false); }
    openDeepLink();
  }

  const openSafely = (promise) => promise.catch((err) => showToast(err.message, true));

  function showLocationAsk(net) {
    const decline = () => { closeRemoteDialog(); locationUi.accepted = false; openSafely(openForNetwork(net)); };
    showChoiceDialog(
      'حضور شما از روی شبکه تشخیص داده نشد',
      'می‌خواهید از طریق لوکیشن اقدام کنید؟',
      [{ label: 'بله، با لوکیشن', cls: 'primary', handler: () => openSafely(runLocationFlow(net)) }, { label: 'نه', cls: 'secondary', handler: decline }],
      decline,
    );
  }

  function showLocationFailed(failure, net) {
    const proceed = () => {
      closeRemoteDialog();
      locationUi.accepted = false;
      if (net.remoteAllowed) { remoteUi.accepted = true; enterRemoteMode(); } else openSafely(openMainPanel());
    };
    const buttons = [
      { label: 'تلاش دوباره', cls: 'secondary', handler: () => openSafely(runLocationFlow(net)) },
      { label: net.remoteAllowed ? 'ورود به پنل دورکاری' : 'ادامه', cls: 'primary', handler: proceed },
    ];
    const lm = tg && tg.LocationManager;
    if (failure.denied && failure.viaTelegram && lm && typeof lm.openSettings === 'function') {
      buttons.push({ label: 'تنظیمات دسترسی لوکیشن', cls: 'secondary wide', handler: () => { try { lm.openSettings(); } catch (_) { /* ignore */ } } });
    }
    showChoiceDialog('لوکیشن تأیید نشد', failure.message, buttons, proceed);
  }

  async function runLocationFlow(net) {
    if (locationUi.busy) return;
    locationUi.busy = true;
    showChoiceDialog('در حال دریافت موقعیت…', 'اگر گوشی اجازه‌ی دسترسی به لوکیشن خواست، تأیید کنید. بهتر است GPS روشن باشد.', [], () => {});
    let result;
    try { result = await verifyLocation(); } finally { locationUi.busy = false; }
    closeRemoteDialog();
    if (!result.ok) { showLocationFailed(result, net); return; }
    locationUi.accepted = true;
    remoteUi.accepted = false;
    state.network = { ...net, viaLocation: true, remoteAllowed: false };
    showToast(result.locationName ? `موقعیت تأیید شد: ${result.locationName}` : 'موقعیت تأیید شد.');
    await openMainPanel();
  }

  // { ok: true, locationName } | { ok: false, message, denied?, viaTelegram? } — هرگز throw نمی‌کند
  async function verifyLocation() {
    const position = await readPosition();
    if (!position.coords) {
      const why = position.denied ? 'دسترسی لوکیشن داده نشده است.' : 'موقعیت دریافت نشد؛ GPS و دسترسی لوکیشن را بررسی کنید.';
      return { ok: false, message: `${LOCATION_FAIL_MSG} ${why}`, denied: position.denied, viaTelegram: position.viaTelegram };
    }
    try {
      const res = await api('/location/verify', { method: 'POST', body: position.coords });
      return { ok: true, locationName: res.locationName };
    } catch (err) {
      return { ok: false, message: err.message || LOCATION_FAIL_MSG };
    }
  }

  // اول LocationManager تلگرام (Bot API 8.0)؛ اگر نبود یا دقت نداد، geolocation خود مرورگر
  async function readPosition() {
    const fromTelegram = await telegramPosition();
    if (fromTelegram.coords && fromTelegram.coords.accuracy != null) return fromTelegram;
    const fromBrowser = await browserPosition();
    if (fromBrowser.coords) return fromBrowser;
    if (fromTelegram.coords) return fromTelegram;
    return fromTelegram.denied ? fromTelegram : fromBrowser;
  }

  function telegramPosition() {
    return new Promise((resolve) => {
      const lm = tg && tg.LocationManager;
      if (!lm || typeof tg.isVersionAtLeast !== 'function' || !tg.isVersionAtLeast('8.0')) { resolve({}); return; }
      let done = false;
      const finish = (value) => { if (!done) { done = true; clearTimeout(timer); resolve(value); } };
      const timer = setTimeout(() => finish({}), 30000);
      const ask = () => {
        try {
          if (!lm.isLocationAvailable) { finish({}); return; }
          lm.getLocation((data) => {
            if (data) finish({ coords: { latitude: data.latitude, longitude: data.longitude, accuracy: data.horizontal_accuracy }, viaTelegram: true });
            else finish({ denied: Boolean(lm.isAccessRequested && !lm.isAccessGranted), viaTelegram: true });
          });
        } catch (_) { finish({}); }
      };
      // init بعد از مقداردهیِ قبلی callback را صدا نمی‌زند
      try { if (lm.isInited) ask(); else lm.init(ask); } catch (_) { finish({}); }
    });
  }

  function browserPosition() {
    return new Promise((resolve) => {
      const geo = typeof navigator !== 'undefined' ? navigator.geolocation : null;
      if (!geo) { resolve({}); return; }
      let done = false;
      const finish = (value) => { if (!done) { done = true; clearTimeout(timer); resolve(value); } };
      const timer = setTimeout(() => finish({}), 30000);
      geo.getCurrentPosition(
        (p) => finish({ coords: { latitude: p.coords.latitude, longitude: p.coords.longitude, accuracy: p.coords.accuracy } }),
        (e) => finish({ denied: Boolean(e && e.code === 1) }),
        { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 },
      );
    });
  }

  const minutesBetween = (a, b) => (Date.parse(b) - Date.parse(a)) / 60000;
  function remoteBreakMinutes(s) {
    return (s.breaks || []).reduce((sum, b) => (b.end_at ? sum + Math.max(0, minutesBetween(b.start_at, b.end_at)) : sum), 0);
  }
  // ساعت دورکاری = (پایان − شروع) منهای کل استراحت‌ها؛ برای جلسه‌ی تأییدشده با ساعت اصلاح‌شده، همان بازه‌ی لحاظ‌شده و فقط استراحت‌های داخل آن (مثل محاسبه‌ی سرور)
  function remoteEffectiveMinutes(s) {
    if (!s.end_at) return null;
    let a = Date.parse(s.start_at); let b = Date.parse(s.end_at);
    if (s.status === 'approved' && s.approved_start_at && s.approved_end_at) { a = Date.parse(s.approved_start_at); b = Date.parse(s.approved_end_at); }
    const inside = (s.breaks || []).reduce((sum, x) => (x.end_at ? sum + Math.max(0, Math.min(b, Date.parse(x.end_at)) - Math.max(a, Date.parse(x.start_at))) / 60000 : sum), 0);
    return Math.max(0, (b - a) / 60000 - inside);
  }

  function setRemoteStatus(label, cls) {
    $('#remote-status-label').textContent = label;
    $('#remote-status-pill').className = 'status-pill ' + cls;
    const card = $('#remote-status-card');
    if (card) card.dataset.state = cls === 'is-active' ? 'remote' : (cls === 'is-break' ? 'break' : (cls === 'is-done' ? 'done' : 'outside'));
  }

  function remoteTile(box, { title, sub, color, icon, wide, handler }) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'action-tile t-' + color + (wide ? ' wide' : '');
    const iconEl = document.createElement('span');
    iconEl.className = 'tile-icon'; iconEl.textContent = ICONS[icon] || '';
    const text = document.createElement('span'); text.className = 'tile-text';
    const titleEl = document.createElement('span'); titleEl.className = 'tile-title'; titleEl.textContent = title;
    const subEl = document.createElement('span'); subEl.className = 'tile-sub'; subEl.textContent = sub;
    text.append(titleEl, subEl); b.append(iconEl, text);
    b.addEventListener('click', handler);
    box.appendChild(b);
  }

  // سه عمل: ثبت ورود، ثبت استراحت (شروع/پایان)، ثبت خروج؛ مثل نمای عادی با استراحت باز فقط «پایان استراحت» دیده می‌شود
  // خروج دورکاری با گزارش تسک‌ها (سرور وقتی remoteEndTasksRequired روشن است بدون گزارش نمی‌پذیرد)
  function remoteNetMinutes() {
    const open = remoteUi.today && remoteUi.today.openSession;
    if (!open) return 0;
    const now = Date.now();
    const gross = Math.max(0, (now - Date.parse(open.start_at)) / 60000);
    const brk = (open.breaks || []).reduce((n, b) => n + Math.max(0, ((b.end_at ? Date.parse(b.end_at) : now) - Date.parse(b.start_at)) / 60000), 0);
    return Math.max(1, Math.round(gross - Math.min(brk, gross)));
  }

  async function remoteEndFlow() {
    if (remoteUi.busy) return;
    const done = (myDay.model && myDay.model.done ? myDay.model.done : []).map((t) => t.title).filter(Boolean);
    let prefill = done.length ? done : [];
    let note = '';
    for (;;) {
      const tasks = await remoteTasksSheet({ netMin: remoteNetMinutes(), prefill, note });
      if (!tasks) return;
      prefill = tasks; // اگر سرور رد کرد، همان‌ها برای اصلاح دوباره نشان داده می‌شود
      remoteUi.busy = true;
      $all('#remote-actions button').forEach((b) => { b.disabled = true; });
      try {
        await api('/remote/end', { method: 'POST', body: { tasks } });
        showToast('خروج دورکاری ثبت شد؛ پس از بررسی سرپرست لحاظ می‌شود.');
        break;
      } catch (err) {
        if (isRemoteRefused(err)) { remoteUi.busy = false; await leaveRemoteMode(err.message); return; }
        const code = err && err.data && err.data.code;
        if (code === 'REMOTE_NOT_STARTED') { showToast(err.message, true); break; }
        note = err.message; // خطای اعتبارسنجی ⇒ فرم با پیام دوباره باز می‌شود
      } finally {
        remoteUi.busy = false;
        $all('#remote-actions button').forEach((b) => { b.disabled = false; });
      }
    }
    await loadRemoteToday();
    loadMyDay();
  }

  // درخواست اصلاح ساعت خروج (فقط درخواست؛ سرپرست تصمیم می‌گیرد)
  async function remoteCorrection(s) {
    const cur = s.req_end_at || s.end_at;
    const r = await formSheet({
      title: 'اصلاح ساعت خروج',
      message: 'ساعت خروج واقعی و دلیل را بنویسید. این فقط یک درخواست است و سرپرست درباره‌ی آن تصمیم می‌گیرد.',
      fields: [{ name: 'time', label: 'ساعت خروج (مثلاً ۱۸:۳۰)', value: normClock(fmtClock(cur)), ltr: true, inputmode: 'numeric' }, { name: 'note', label: 'دلیل' }],
      confirmLabel: 'ارسال درخواست',
    });
    if (!r) return;
    const time = normClock(r.time);
    if (!time) { showToast('ساعت را به شکل ۱۸:۳۰ بنویسید.', true); return; }
    try {
      await api('/remote/correction', { method: 'POST', body: { sessionId: s.id, time, note: r.note } });
      showToast('درخواست اصلاح برای سرپرست ارسال شد.');
    } catch (err) {
      if (isRemoteRefused(err)) { await leaveRemoteMode(err.message); return; }
      showToast(err.message, true);
    }
    if (state.currentView === 'remote') await loadRemoteToday(); else await loadRemoteHistory();
  }

  function renderRemoteActions(open, openBreak) {
    const box = $('#remote-actions');
    box.innerHTML = '';
    box.className = 'actions';
    const noteBox = $('#remote-note-box');
    if (noteBox) noteBox.classList.toggle('hidden', !!open);
    if (!open) {
      box.classList.add('single');
      remoteTile(box, {
        title: 'ثبت ورود دورکاری', sub: 'شروع ساعت دورکاری (تأییدنشده)', color: 'green', icon: 'in', wide: true,
        handler: async () => {
          const noteEl = $('#remote-start-note');
          const note = noteEl ? noteEl.value.trim() : '';
          await remoteAction('/remote/start', 'ورود دورکاری ثبت شد؛ پس از بررسی سرپرست لحاظ می‌شود.', note ? { note } : {});
          if (noteEl) noteEl.value = '';
        },
      });
      return;
    }
    if (openBreak) {
      remoteTile(box, {
        title: 'پایان استراحت', sub: 'بازگشت به کار', color: 'orange', icon: 'resume', wide: true,
        handler: () => remoteAction('/remote/break/end', 'استراحت پایان یافت.'),
      });
      remoteTile(box, {
        title: 'لغو دورکاری', sub: 'این نشست اصلاً ثبت نمی‌شود', color: 'blue', icon: 'out',
        handler: () => remoteCancelFlow(),
      });
      return;
    }
    remoteTile(box, {
      title: 'ثبت استراحت', sub: 'شروع وقفه', color: 'orange', icon: 'lunch',
      handler: () => remoteAction('/remote/break/start', 'استراحت شروع شد.'),
    });
    remoteTile(box, {
      title: 'ثبت خروج دورکاری', sub: 'پایان ساعت دورکاری', color: 'red', icon: 'out',
      handler: () => remoteEndFlow(),
    });
    remoteTile(box, {
      title: 'لغو دورکاری', sub: 'این نشست اصلاً ثبت نمی‌شود', color: 'blue', icon: 'out',
      handler: () => remoteCancelFlow(),
    });
  }

  // لغوِ نشستِ باز (مثلاً ورودِ اشتباه/فراموش‌شده): برخلاف خروج، گزارش تسک لازم نیست و نشست در تاریخچه «لغو شده» می‌ماند.
  async function remoteCancelFlow() {
    if (remoteUi.busy) return;
    const ok = await confirmSheet({
      title: 'لغو دورکاری',
      message: 'این نشست اصلاً ثبت نمی‌شود، نیازی به گزارش تسک نیست و در حضور و غیاب لحاظ نخواهد شد. مطمئنی؟',
      confirmLabel: 'بله، لغو کن',
      tone: 'danger',
    });
    if (!ok) return;
    await remoteAction('/remote/cancel', 'دورکاری لغو شد.');
    loadMyDay();
  }

  // کارت جمع تاریخچه: مجموع ساعت دورکاری به تفکیک وضعیت (بدون ثبت‌های باز)
  function remoteSummaryCard(items) {
    const sums = { approved: 0, pending: 0, rejected: 0 };
    items.forEach((s) => { const m = remoteEffectiveMinutes(s); if (m != null && sums[s.status] != null) sums[s.status] += m; });
    const card = rEl('div', 'card remote-summary');
    card.appendChild(rEl('div', 'remote-summary-title', 'جمع ۳۰ روز اخیر'));
    const grid = rEl('div', 'remote-summary-grid');
    [['approved', 'تأییدشده'], ['pending', 'در انتظار'], ['rejected', 'ردشده']].forEach(([k, label]) => {
      const cell = rEl('div', `remote-sum-cell is-${k}`);
      cell.appendChild(rEl('b', null, fmtDuration(Math.round(sums[k]))));
      cell.appendChild(rEl('span', null, label));
      grid.appendChild(cell);
    });
    card.appendChild(grid);
    return card;
  }

  // یک ثبت دورکاری با نشان وضعیت؛ withDate در تاریخچه (تاریخ روز کاری بالای ردیف)
  function remoteSessionItem(s, withDate) {
    const el = rEl('div', 'list-item');
    const range = s.end_at ? `${fmtClock(s.start_at)} — ${fmtClock(s.end_at)}` : `از ${fmtClock(s.start_at)} — در حال انجام`;
    const top = rEl('div', 'li-top');
    top.appendChild(rEl('span', null, withDate ? fmtDate(s.work_date) : range));
    const st = REMOTE_STATUS[s.status] ? s.status : 'pending';
    top.appendChild(rEl('span', `badge ${st}`, REMOTE_STATUS[st]));
    el.appendChild(top);

    const bottom = rEl('div', 'li-bottom');
    const brk = (s.breaks || []).length;
    const brkMin = remoteBreakMinutes(s);
    bottom.appendChild(rEl('span', null, withDate ? range : (brk ? `استراحت: ${faDigits(brk)} بار — ${fmtDuration(brkMin)}` : 'بدون استراحت')));
    const eff = remoteEffectiveMinutes(s);
    bottom.appendChild(rEl('span', null, eff == null ? 'در حال انجام' : fmtDuration(eff)));
    el.appendChild(bottom);

    if (s.auto_closed) {
      const n = rEl('div', 'remote-note');
      n.appendChild(rEl('span', 'badge remote-system', 'بسته‌شده توسط سیستم'));
      n.appendChild(document.createTextNode(' سرپرست این ثبت را دقیق‌تر بررسی می‌کند.'));
      el.appendChild(n);
    }
    if (s.status === 'approved' && s.approved_start_at && s.approved_end_at) {
      el.appendChild(rEl('div', 'remote-note', `ساعت لحاظ‌شده: ${fmtClock(s.approved_start_at)} — ${fmtClock(s.approved_end_at)}`));
    }
    if (s.status === 'rejected' && s.review_note) el.appendChild(rEl('div', 'remote-note', `دلیل رد: ${s.review_note}`));
    if (s.status === 'cancelled' && s.review_note) el.appendChild(rEl('div', 'remote-note', `یادداشت لغو: ${s.review_note}`));
    if (s.start_note) el.appendChild(rEl('div', 'remote-note', `📝 ${s.start_note}`));
    if (s.status === 'pending' && s.end_at) {
      if (s.req_end_at) el.appendChild(rEl('div', 'remote-note', `⏰ درخواست اصلاح خروج (${fmtClock(s.req_end_at)}) برای سرپرست ارسال شده است.`));
      const fix = rEl('button', 'btn ghost small remote-fix', s.req_end_at ? 'ویرایش درخواست' : 'اصلاح ساعت خروج'); fix.type = 'button';
      fix.addEventListener('click', () => remoteCorrection(s));
      el.appendChild(fix);
    }
    return el;
  }

  function renderRemote() {
    const data = remoteUi.today;
    if (!data) return;
    const sessions = data.sessions || [];
    const open = data.openSession || null;
    const openBreak = data.openBreak || null;
    const timerEl = $('#remote-timer');

    if (!open) {
      stopTimer();
      if (sessions.length) {
        const total = sessions.filter((s) => s.status !== 'rejected' && s.status !== 'cancelled').reduce((sum, s) => sum + (remoteEffectiveMinutes(s) || 0), 0);
        setRemoteStatus('خروج دورکاری ثبت شد', 'is-done');
        timerEl.textContent = fmtDuration(total);
        timerEl.classList.add('is-text');
        $('#remote-summary').textContent = 'مجموع ساعت دورکاری امروز (تأییدنشده)';
      } else {
        setRemoteStatus('هنوز ورود دورکاری ثبت نشده', '');
        timerEl.textContent = '--:--:--';
        timerEl.classList.remove('is-text');
        $('#remote-summary').textContent = 'برای شروع، ورود دورکاری را ثبت کنید';
      }
    } else if (openBreak) {
      setRemoteStatus('در حال استراحت (دورکاری)', 'is-break');
      timerEl.classList.remove('is-text');
      startTimer(openBreak.start_at, '#remote-timer');
      $('#remote-summary').textContent = 'مدت استراحت جاری';
    } else {
      setRemoteStatus('دورکار — در حال کار', 'is-active');
      timerEl.classList.remove('is-text');
      startTimer(open.start_at, '#remote-timer');
      $('#remote-summary').textContent = 'مدت دورکاری از لحظه ورود';
    }

    // حلقه‌ی پیشرفت (هدف ۸ ساعت) و چیپ‌های ورود/استراحت
    const doneMin = sessions.filter((s) => s.status !== 'rejected' && s.status !== 'cancelled').reduce((sum, s) => sum + (remoteEffectiveMinutes(s) || 0), 0);
    const liveMin = open ? Math.max(0, Math.round((Date.now() - new Date(open.start_at).getTime()) / 60000)) : 0;
    setRemoteRing(((doneMin + liveMin) / 480) * 100);
    const chips = $('#remote-chips');
    chips.replaceChildren();
    if (sessions.length) {
      const first = sessions.map((s) => s.start_at).filter(Boolean).sort()[0];
      const brkCount = sessions.reduce((n, s) => n + (s.breaks || []).length, 0);
      if (first) chips.appendChild(rEl('span', 'remote-chip', `ورود ${fmtClock(first)}`));
      chips.appendChild(rEl('span', 'remote-chip', brkCount ? `استراحت ${faDigits(brkCount)} بار` : 'بدون استراحت'));
      chips.appendChild(rEl('span', 'remote-chip is-soft', 'تأییدنشده تا بررسی سرپرست'));
    }
    renderRemoteActions(open, openBreak);
    const list = $('#remote-list');
    list.removeAttribute('aria-busy');
    list.innerHTML = '';
    if (!sessions.length) { renderEmpty(list, 'امروز هنوز ثبتی ندارید.'); return; }
    sessions.forEach((s) => list.appendChild(remoteSessionItem(s, false)));
  }

  // سرور دورکاری را نمی‌پذیرد ⇒ از حالت دورکاری بیرون می‌آییم (کد خطا از گیت مشترک /remote/*)
  const isRemoteRefused = (err) => !!(err && err.data && (err.data.code === 'REMOTE_NOT_ALLOWED' || err.data.code === 'OUT_OF_NETWORK'));

  async function loadRemoteToday() {
    const list = $('#remote-list');
    if (!remoteUi.today) renderLoading(list, 'list');
    try {
      remoteUi.today = await api('/remote/today');
      renderRemote();
    } catch (err) {
      if (isRemoteRefused(err)) { await leaveRemoteMode(err.message); return; }
      renderError(list, err, loadRemoteToday, 'retry-remote');
    }
  }

  async function loadRemoteHistory() {
    const list = $('#remote-history-list');
    renderLoading(list, 'list');
    try {
      const data = await api('/remote/history?days=30');
      const items = (data && data.sessions) || [];
      if (!items.length) { renderEmpty(list, 'ثبت دورکاری‌ای در ۳۰ روز اخیر نیست.'); return; }
      list.removeAttribute('aria-busy');
      list.innerHTML = '';
      list.appendChild(remoteSummaryCard(items));
      items.forEach((s) => list.appendChild(remoteSessionItem(s, true)));
    } catch (err) {
      if (isRemoteRefused(err)) { await leaveRemoteMode(err.message); return; }
      renderError(list, err, loadRemoteHistory, 'retry-remote-history');
    }
  }

  // خطای وضعیتی (ورود تکراری، خروج بی‌ورود و …) هم بعد از پیام، نما را با سرور هم‌گام می‌کند
  async function remoteAction(path, okMsg, body = {}) {
    if (remoteUi.busy) return;
    remoteUi.busy = true;
    $all('#remote-actions button').forEach((b) => { b.disabled = true; });
    try {
      await api(path, { method: 'POST', body });
      showToast(okMsg);
    } catch (err) {
      if (isRemoteRefused(err)) { remoteUi.busy = false; await leaveRemoteMode(err.message); return; }
      showToast(err.message, true);
    } finally {
      remoteUi.busy = false;
    }
    await loadRemoteToday();
    $all('#remote-actions button').forEach((b) => { b.disabled = false; });
  }

  // ---------- پروفایل و اعتراض ----------

  async function loadProfile() {
    if (!state.me) return;
    $('#pf-name').textContent = state.me.fullName || '—';
    $('#pf-name-big').textContent = state.me.fullName || '—';
    $('#pf-avatar').textContent = (state.me.fullName || '؟').trim().charAt(0);
    $('#pf-code').textContent = state.me.personnelCode || '—';
    $('#pf-dept').textContent = state.me.department || '—';
    const roleLabels = { employee: 'کارمند', manager: 'سرپرست', admin: 'ادمین کل', owner: 'مالک سیستم' };
    $('#pf-role').textContent = roleLabels[state.me.role] || state.me.role;
    $('#pf-role-chip').textContent = $('#pf-role').textContent;
    $('#pf-dept-chip').textContent = state.me.department || 'بدون دپارتمان';
    loadAvatar();
  }

  // <avatar-block>
  // ---------- عکس پروفایل ----------
  // انتخاب فایل ⇒ ویرایشگر برش (کشیدن + بزرگ‌نمایی) ⇒ JPEG ۲۵۶×۲۵۶ (~۲۰ کیلوبایت)؛ سرور مستقل حجم و امضای فایل را می‌سنجد.
  // نمایش با data URL است چون CSP تصویر blob را نمی‌پذیرد.
  // ویرایشگر برش: کشیدن = جابه‌جایی، اسلایدر/چرخ ماوس = بزرگ‌نمایی. خروجی Blob (JPEG ۲۵۶×۲۵۶) یا null (انصراف).
  function openCropper(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('خواندن فایل ممکن نشد.'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('فایل انتخاب‌شده تصویر معتبری نیست.'));
        img.onload = () => buildCropper(img, resolve);
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }
  function buildCropper(img, done) {
    const S = 256;
    const mk = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
    const back = mk('div', 'av-crop-back');
    const box = mk('div', 'av-crop');
    box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', 'تنظیم عکس پروفایل');
    const stage = mk('div', 'av-crop-stage');
    const canvas = mk('canvas', 'av-crop-canvas'); canvas.width = S; canvas.height = S;
    stage.append(canvas, mk('div', 'av-crop-grid'), mk('div', 'av-crop-ring'));
    const zoom = mk('input', 'av-crop-zoom'); zoom.type = 'range'; zoom.min = '1'; zoom.max = '3'; zoom.step = '0.01'; zoom.value = '1'; zoom.setAttribute('aria-label', 'بزرگ‌نمایی');
    const tool = (txt, label) => { const t = mk('button', 'av-tool', txt); t.type = 'button'; t.setAttribute('aria-label', label); t.title = label; return t; };
    const minus = tool('−', 'کوچک‌نمایی'); const plus = tool('+', 'بزرگ‌نمایی'); const rotL = tool('⟲', 'چرخش به چپ'); const rotR = tool('⟳', 'چرخش به راست');
    const zoomRow = mk('div', 'av-crop-zoomrow'); zoomRow.append(rotL, minus, zoom, plus, rotR);
    const ok = mk('button', 'av-btn av-btn-primary', 'ذخیره'); ok.type = 'button';
    const no = mk('button', 'av-btn', 'انصراف'); no.type = 'button';
    box.append(mk('div', 'av-crop-title', 'تنظیم عکس پروفایل'), stage, zoomRow, mk('div', 'av-crop-hint', 'عکس را بکشید تا جایش تنظیم شود؛ با نوار بزرگ‌نمایی و با دکمه‌های کناری بچرخانید.'), (() => { const a = mk('div', 'av-crop-actions'); a.append(ok, no); return a; })());
    back.appendChild(box);
    const base = S / Math.min(img.width, img.height);
    let z = 1; let ox = 0; let oy = 0; let rot = 0;
    function draw() {
      const w = img.width * base * z; const h = img.height * base * z;
      const odd = rot % 2 !== 0;
      const mx = Math.max(0, ((odd ? h : w) - S) / 2); const my = Math.max(0, ((odd ? w : h) - S) / 2);
      ox = Math.min(mx, Math.max(-mx, ox)); oy = Math.min(my, Math.max(-my, oy));
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = 'white'; ctx.fillRect(0, 0, S, S);
      ctx.save(); ctx.translate(S / 2 + ox, S / 2 + oy); ctx.rotate((rot * Math.PI) / 2);
      ctx.drawImage(img, -w / 2, -h / 2, w, h); ctx.restore();
    }
    let drag = null;
    stage.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY }; try { stage.setPointerCapture(e.pointerId); } catch (_) { /* قدیمی */ } });
    stage.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const k = S / stage.getBoundingClientRect().width;
      ox += (e.clientX - drag.x) * k; oy += (e.clientY - drag.y) * k;
      drag = { x: e.clientX, y: e.clientY }; draw();
    });
    const endDrag = () => { drag = null; };
    stage.addEventListener('pointerup', endDrag); stage.addEventListener('pointercancel', endDrag);
    const setZoom = (v) => { z = Math.min(3, Math.max(1, v)); zoom.value = String(z); draw(); };
    zoom.addEventListener('input', () => setZoom(Number(zoom.value) || 1));
    minus.addEventListener('click', () => setZoom(z - 0.2)); plus.addEventListener('click', () => setZoom(z + 0.2));
    rotL.addEventListener('click', () => { rot = (rot + 3) % 4; ox = 0; oy = 0; draw(); }); rotR.addEventListener('click', () => { rot = (rot + 1) % 4; ox = 0; oy = 0; draw(); });
    stage.addEventListener('wheel', (e) => { e.preventDefault(); setZoom(z - e.deltaY * 0.002); }, { passive: false });
    function close(result) { document.removeEventListener('keydown', onKey); back.remove(); done(result); }
    function onKey(e) { if (e.key === 'Escape') close(null); }
    document.addEventListener('keydown', onKey);
    back.addEventListener('click', (e) => { if (e.target === back) close(null); });
    no.addEventListener('click', () => close(null));
    ok.addEventListener('click', () => canvas.toBlob((b) => close(b), 'image/jpeg', 0.88));
    document.body.appendChild(back);
    draw();
    ok.focus();
  }

  function paintAvatar(dataUrl) {
    const box = $('#pf-avatar');
    if (!box) return;
    let face = box.querySelector('.pf-avatar-face');
    if (!face) { face = document.createElement('span'); face.className = 'pf-avatar-face'; box.insertBefore(face, box.firstChild); }
    Array.from(box.childNodes).forEach((n) => { if (n.nodeType === 3) n.remove(); }); // حرف اولِ ثبت‌شده توسط loadProfile
    face.textContent = '';
    if (dataUrl) {
      const img = document.createElement('img');
      img.className = 'pf-avatar-img'; img.alt = ''; img.src = dataUrl;
      face.appendChild(img);
      box.className = box.className.replace(/\bpf-av-\d\b/g, '').trim();
    } else {
      const nm = ((state.me && state.me.fullName) || '؟').trim();
      face.appendChild(document.createTextNode(nm.charAt(0)));
      box.className = box.className.replace(/\bpf-av-\d\b/g, '').trim() + ' pf-av-' + ((nm.charCodeAt(0) || 0) % 6);
    }
    box.classList.toggle('has-photo', !!dataUrl);
    const del = $('#pf-avatar-del');
    if (del) del.classList.toggle('hidden', !dataUrl);
  }

  function ensureAvatarUi() {
    const box = $('#pf-avatar');
    if (!box) return;
    const input = (() => { let i = $('#pf-avatar-input'); if (!i) { i = document.createElement('input'); i.id = 'pf-avatar-input'; i.type = 'file'; i.accept = 'image/*'; i.className = 'hidden'; document.body.appendChild(i); i.addEventListener('change', onAvatarFile); } return i; })();
    if (!box.querySelector('.pf-avatar-badge')) {
      const badge = document.createElement('button');
      badge.type = 'button'; badge.className = 'pf-avatar-badge'; badge.setAttribute('aria-label', 'تغییر عکس پروفایل'); badge.textContent = '📷';
      box.appendChild(badge);
      badge.addEventListener('click', (e) => { e.stopPropagation(); input.click(); });
    }
    if (!box.dataset.avReady) { box.dataset.avReady = '1'; box.addEventListener('click', () => input.click()); }
  }

  async function onAvatarFile(e) {
    const input = e.target;
    const file = input.files && input.files[0];
    input.value = '';
    if (!file) return;
    if (!/^image\//.test(file.type)) { showToast('فقط فایل تصویری انتخاب کنید.', true); return; }
    const box = $('#pf-avatar');
    try {
      const blob = await openCropper(file);
      if (!blob) return;
      box.classList.add('is-busy');
      const res = await fetch('/api/miniapp/avatar', { method: 'POST', headers: { 'Content-Type': 'image/jpeg', ...authHeaders() }, body: blob });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'ذخیره‌ی عکس ناموفق بود.');
      paintAvatar(data.dataUrl);
      box.classList.add('pf-avatar-pop');
      setTimeout(() => box.classList.remove('pf-avatar-pop'), 600);
      showToast('عکس پروفایل ذخیره شد.');
      if (window.celebrate) window.celebrate('confetti');
    } catch (err) { showToast(err.message || 'خطا', true); } finally { box.classList.remove('is-busy'); }
  }

  async function loadAvatar() {
    ensureAvatarUi();
    try { const d = await api('/avatar'); paintAvatar(d.dataUrl); } catch (_) { /* بدون عکس: حرف اول نام */ }
  }
  // </avatar-block>

  $('#dispute-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.target;
    const msg = $('#dispute-msg');
    msg.textContent = '';
    msg.className = 'form-msg';
    try {
      await withBusy(form.querySelector('[type="submit"]'), () => api('/dispute', {
        method: 'POST',
        body: { message: form.message.value },
      }));
      msg.textContent = 'اعتراض شما برای ادمین ارسال شد.';
      msg.classList.add('ok');
      form.reset();
      loadDisputeList();
    } catch (err) {
      msg.textContent = err.message;
      msg.classList.add('err');
    }
  });

  // ---------- «اعتراض‌های من» و گفت‌وگو (D5) ----------
  // قواعد (چه کسی می‌تواند پیام بدهد/ادامه دهد/ببندد، سقف ادامه، ماه بسته) فقط سمت سرور است (GET/POST /miniapp/dispute*)؛
  // این بخش فقط flagهای can_reply / can_reopen / can_close پاسخ را نشان می‌دهد و پیام خطای سرور را بی‌تغییر نمایش می‌دهد.
  // «پیام خوانده‌نشده» سمت کلاینت است (سرور وضعیت خواندن ندارد): اثرانگشتِ آخرین وضعیتِ دیده‌شده‌ی هر اعتراض در localStorage.
  const DISPUTE_SEEN_PREFIX = 'attendance_dispute_seen:';
  const DISPUTE_MSG_MAX = 500; // همان سقف سرور (disputeService.MESSAGE_MAX)
  const DISPUTE_PHASES = {
    open: ['باز', 'dsp-open'],
    answered: ['پاسخ داده شده', 'dsp-answered'],
    resolved: ['حل‌شده', 'dsp-resolved'],
    closed_by_user: ['خاتمه‌یافته', 'dsp-closed'],
  };
  // بعد از این خطاها وضعیت اعتراض سمت سرور فرق کرده؛ thread را تازه می‌گیریم و پیام سرور می‌ماند
  const DISPUTE_STALE_CODES = ['DISPUTE_CLOSED', 'DISPUTE_NOT_CLOSED', 'DISPUTE_ALREADY_CLOSED'];
  const disputeUi = { id: null, data: null, mode: 'idle', draft: '', msg: '', listSeq: 0, threadSeq: 0 }; // mode: idle | confirmClose | reopen

  function dspEl(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function dBtn(text, cls, onClick) {
    const b = dspEl('button', cls, text);
    b.type = 'button';
    b.addEventListener('click', onClick);
    return b;
  }
  const faNum = (n) => faDigits(Number(n || 0));

  // «YYYY-MM-DD HH:MM:SS» (UTC دیتابیس) ⇒ «۱۵ مهر ۱۴۰۵ ۱۴:۳۰» به وقت دستگاه
  function fmtDateTime(s) {
    const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/.exec(String(s == null ? '' : s));
    if (!m) return s ? String(s) : '—';
    const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)));
    if (Number.isNaN(d.getTime())) return String(s);
    const iso = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
    return `${fmtDate(iso)} ${fmtClock(d.toISOString())}`;
  }

  // اثرانگشت آخرین وضعیت؛ با هر پیام/بستن/بازشدن عوض می‌شود
  const disputeFingerprint = (d) => [d.message_count, d.last_message_at, d.status, d.closed_by || '', d.closed_at || ''].join('|');
  // آخرین رویداد از طرف ادمین بوده؟ باز: آخرین پیام ادمین؛ بسته: closed_by === 'admin' (NULL/user ⇒ نه)
  const disputeFromAdmin = (d) => (d.status === 'open' ? d.last_sender_role === 'admin' : d.closed_by === 'admin');
  const disputeIsUnread = (d, seen) => disputeFromAdmin(d) && seen[d.id] !== disputeFingerprint(d);

  function disputeSeenKey() { return DISPUTE_SEEN_PREFIX + (state.me && state.me.id != null ? state.me.id : '0'); }
  // ⇒ { map, fresh }؛ fresh = هنوز هیچ‌چیز ذخیره نشده. حافظه‌ی در دسترس نبود ⇒ { map: {}, fresh: false } (بدون نوشتن)
  function readDisputeSeen() {
    try {
      const raw = window.localStorage.getItem(disputeSeenKey());
      if (raw === null || raw === undefined) return { map: {}, fresh: true };
      const parsed = JSON.parse(raw);
      return { map: parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}, fresh: false };
    } catch (_) { return { map: {}, fresh: false }; }
  }
  function writeDisputeSeen(map) {
    try { window.localStorage.setItem(disputeSeenKey(), JSON.stringify(map)); } catch (_) { /* حالت خصوصی/محدود */ }
  }
  function markDisputeSeen(d) {
    if (!d || d.id == null) return;
    const { map } = readDisputeSeen();
    map[d.id] = disputeFingerprint(d);
    writeDisputeSeen(map);
  }

  function disputeBadge(phase) {
    const [label, cls] = DISPUTE_PHASES[phase] || DISPUTE_PHASES.open;
    return dspEl('span', `badge ${cls}`, label);
  }

  function disputeListItem(d, unread) {
    const b = dspEl('button', 'list-item dispute-item');
    b.type = 'button';
    const top = dspEl('div', 'li-top');
    top.appendChild(dspEl('span', 'dsp-title', d.record_date ? `اعتراض به رکورد ${fmtDate(d.record_date)}` : 'اعتراض'));
    const tags = dspEl('span', 'dsp-tags');
    if (unread) tags.appendChild(dspEl('span', 'dsp-unread', 'پیام جدید'));
    tags.appendChild(disputeBadge(d.phase));
    top.appendChild(tags);
    b.appendChild(top);
    const preview = dspEl('p', 'dsp-preview', d.message);
    preview.setAttribute('dir', 'auto');
    b.appendChild(preview);
    const bottom = dspEl('div', 'li-bottom');
    bottom.appendChild(dspEl('span', null, `${faNum(d.message_count)} پیام`));
    bottom.appendChild(dspEl('span', null, fmtDateTime(d.last_message_at)));
    b.appendChild(bottom);
    b.addEventListener('click', () => openDispute(d.id));
    return b;
  }

  async function loadDisputeList() {
    const list = $('#dispute-list');
    if (!list) return;
    const seq = ++disputeUi.listSeq;
    renderLoading(list, 'list');
    try {
      const items = await api('/dispute');
      if (seq !== disputeUi.listSeq) return; // پاسخ کهنه (درخواست تازه‌تری در راه است)
      if (!Array.isArray(items) || !items.length) { renderEmpty(list, 'هنوز اعتراضی ثبت نکرده‌اید.'); return; }
      const seen = readDisputeSeen();
      if (seen.fresh) { // اولین بار روی این دستگاه: اعتراض‌های از قبل بسته‌شده «جدید» حساب نشوند
        items.forEach((d) => { if (d.status !== 'open') seen.map[d.id] = disputeFingerprint(d); });
        writeDisputeSeen(seen.map);
      }
      list.removeAttribute('aria-busy');
      list.innerHTML = '';
      items.forEach((d) => list.appendChild(disputeListItem(d, disputeIsUnread(d, seen.map))));
    } catch (err) {
      if (seq !== disputeUi.listSeq) return;
      renderError(list, err, loadDisputeList, 'retry-dispute-list');
    }
  }

  function openDispute(id) {
    disputeUi.id = id; disputeUi.data = null; disputeUi.mode = 'idle'; disputeUi.draft = ''; disputeUi.msg = '';
    switchView('dispute');
  }

  async function loadDisputeThread() {
    const box = $('#dispute-thread');
    const id = disputeUi.id;
    if (!box || id == null) return;
    const seq = ++disputeUi.threadSeq;
    renderLoading(box, 'list');
    try {
      const data = await api('/dispute/' + encodeURIComponent(String(id)));
      if (seq !== disputeUi.threadSeq) return;
      disputeUi.data = data;
      markDisputeSeen(data.dispute);
      renderDisputeThread({ focus: 'title' });
    } catch (err) {
      if (seq !== disputeUi.threadSeq) return;
      renderError(box, err, loadDisputeThread, 'retry-dispute-thread');
    }
  }

  function disputeBubble(m) {
    const wrap = dspEl('div', `dsp-msg ${m.is_mine ? 'mine' : 'theirs'}`);
    const who = m.is_mine ? ((state.me && state.me.fullName) || 'شما') : 'ادمین';
    const meta = dspEl('div', 'dsp-meta');
    meta.appendChild(dspEl('span', 'dsp-who', who));
    meta.appendChild(dspEl('span', 'dsp-time', fmtDateTime(m.created_at)));
    wrap.appendChild(meta);
    const text = dspEl('div', 'dsp-text', m.message);
    text.setAttribute('dir', 'auto');
    wrap.appendChild(text);
    return wrap;
  }

  // فیلد نوشتن با label، شمارنده‌ی نویسه و دکمه‌ی ارسال؛ پیش‌نویس در disputeUi.draft می‌ماند تا با خطا از دست نرود
  function disputeComposer({ sendText, onSend, onCancel }) {
    const wrap = dspEl('div', 'dsp-composer form');
    const label = dspEl('label', null, 'پیام شما');
    label.setAttribute('for', 'dispute-msg-input');
    const ta = dspEl('textarea');
    ta.id = 'dispute-msg-input';
    ta.rows = 3;
    ta.maxLength = DISPUTE_MSG_MAX;
    ta.value = disputeUi.draft;
    ta.setAttribute('dir', 'auto');
    ta.setAttribute('placeholder', 'پیام خود را بنویسید…');
    const count = dspEl('span', 'dsp-count', `${faNum(ta.value.length)} / ${faNum(DISPUTE_MSG_MAX)}`);
    ta.addEventListener('input', () => { disputeUi.draft = ta.value; count.textContent = `${faNum(ta.value.length)} / ${faNum(DISPUTE_MSG_MAX)}`; });
    label.appendChild(ta);
    wrap.appendChild(label);
    const row = dspEl('div', 'dsp-actions');
    row.appendChild(count);
    if (onCancel) row.appendChild(dBtn('انصراف', 'btn ghost', onCancel));
    const send = dBtn(sendText, 'btn primary', () => onSend(send, ta));
    row.appendChild(send);
    wrap.appendChild(row);
    return { node: wrap, input: ta };
  }

  async function sendDisputeMessage(btn, ta) {
    const d = disputeUi.data && disputeUi.data.dispute;
    if (!d) return;
    const reopening = disputeUi.mode === 'reopen';
    disputeUi.draft = ta.value;
    try {
      const res = await withBusy(btn, () => api(`/dispute/${encodeURIComponent(String(d.id))}/${reopening ? 'reopen' : 'messages'}`, { method: 'POST', body: { message: ta.value } }));
      disputeUi.data = { dispute: res.dispute, messages: res.messages };
      disputeUi.draft = ''; disputeUi.msg = ''; disputeUi.mode = 'idle';
      markDisputeSeen(res.dispute);
      renderDisputeThread({ focus: reopening ? 'title' : 'composer' });
      showToast(reopening ? 'اعتراض دوباره باز شد.' : 'پیام ارسال شد.');
    } catch (err) { handleDisputeError(err); }
  }

  async function closeDisputeByUser(btn) {
    const d = disputeUi.data && disputeUi.data.dispute;
    if (!d) return;
    try {
      const res = await withBusy(btn, () => api(`/dispute/${encodeURIComponent(String(d.id))}/close`, { method: 'POST', body: {} }));
      disputeUi.data = { dispute: res.dispute, messages: res.messages };
      disputeUi.draft = ''; disputeUi.msg = ''; disputeUi.mode = 'idle';
      markDisputeSeen(res.dispute);
      renderDisputeThread({ focus: 'title' });
      showToast('اعتراض خاتمه یافت.');
    } catch (err) { handleDisputeError(err); }
  }

  async function handleDisputeError(err) {
    disputeUi.msg = err.message;
    const code = err.data && err.data.code;
    if (err.status === 404) { showToast(err.message, true); switchView('profile'); return; }
    if (DISPUTE_STALE_CODES.includes(code)) { // وضعیت عوض شده: thread تازه، پیام سرور می‌ماند، حالت به idle
      disputeUi.mode = 'idle';
      try {
        const data = await api('/dispute/' + encodeURIComponent(String(disputeUi.id)));
        disputeUi.data = data; markDisputeSeen(data.dispute);
      } catch (_) { /* همان نمای قبلی با پیام خطا */ }
    }
    renderDisputeThread({ focus: 'msg' });
  }

  function disputeNote(text) { return dspEl('p', 'plan-note dsp-note', text); }

  function renderDisputeThread(opts) {
    const o = opts || {};
    const box = $('#dispute-thread');
    const data = disputeUi.data;
    if (!box || !data) return;
    const d = data.dispute;
    if (d.can_reply && disputeUi.mode === 'reopen') disputeUi.mode = 'idle'; // وضعیت سمت سرور عوض شده (مثلاً ادمین بازگشایی کرده)
    if (!d.can_reply && disputeUi.mode === 'confirmClose') disputeUi.mode = 'idle';
    box.removeAttribute('aria-busy');
    box.innerHTML = '';

    // سرآیند: رکورد، وضعیت، شمارنده‌ی ادامه
    const head = dspEl('div', 'card dsp-head');
    const line = dspEl('div', 'li-top');
    line.appendChild(dspEl('span', 'dsp-title', d.record_date ? `اعتراض به رکورد ${fmtDate(d.record_date)}` : 'اعتراض'));
    line.appendChild(disputeBadge(d.phase));
    head.appendChild(line);
    if (d.max_reopens > 0) head.appendChild(dspEl('div', 'plan-meta', `ادامه‌ی اعتراض: ${faNum(d.reopen_count)} از ${faNum(d.max_reopens)} بار`));
    box.appendChild(head);

    // پیام‌ها (حباب)
    const log = dspEl('div', 'dsp-messages');
    log.setAttribute('role', 'log');
    log.setAttribute('aria-live', 'polite');
    log.setAttribute('aria-label', 'پیام‌های گفت‌وگو');
    (data.messages || []).forEach((m) => log.appendChild(disputeBubble(m)));
    box.appendChild(log);

    // پیام خطا/وضعیت عملیات
    const msg = dspEl('div', `form-msg${disputeUi.msg ? ' err' : ''}`, disputeUi.msg || '');
    msg.id = 'dispute-thread-msg';
    msg.setAttribute('role', 'alert');
    msg.tabIndex = -1;
    box.appendChild(msg);

    let composerInput = null;
    if (d.can_reply) {
      // باز: نوشتن + «مشکلم حل شد، خاتمه» (با تأیید)
      const c = disputeComposer({ sendText: 'ارسال', onSend: sendDisputeMessage });
      composerInput = c.input;
      box.appendChild(c.node);
      if (disputeUi.mode === 'confirmClose') {
        const confirm = dspEl('div', 'card dsp-confirm');
        confirm.setAttribute('role', 'group');
        confirm.setAttribute('aria-label', 'تأیید خاتمه‌ی اعتراض');
        confirm.appendChild(dspEl('p', null, 'با خاتمه دادن، این اعتراض بسته می‌شود.' + (d.max_reopens > 0 && d.reopen_count < d.max_reopens
          ? ' اگر لازم شد، بعداً می‌توانید آن را ادامه دهید.' : ' بعد از خاتمه امکان ادامه‌ی این اعتراض نیست.')));
        const row = dspEl('div', 'dsp-actions');
        row.appendChild(dBtn('انصراف', 'btn ghost', () => { disputeUi.mode = 'idle'; disputeUi.msg = ''; renderDisputeThread({ focus: 'composer' }); }));
        const yes = dBtn('بله، خاتمه بده', 'btn danger', () => closeDisputeByUser(yes));
        row.appendChild(yes);
        confirm.appendChild(row);
        box.appendChild(confirm);
      } else if (d.can_close) {
        box.appendChild(dBtn('مشکلم حل شد، خاتمه', 'btn secondary dsp-close', () => { disputeUi.mode = 'confirmClose'; disputeUi.msg = ''; renderDisputeThread({ focus: 'confirm' }); }));
      }
    } else {
      // بسته: توضیح وضعیت + «ادامه‌ی اعتراض» (اگر سقف پر نشده)
      box.appendChild(disputeNote(d.closed_by === 'user' ? 'شما این اعتراض را خاتمه داده‌اید.' : 'این اعتراض توسط ادمین بسته شده است.'));
      if (d.can_reopen && disputeUi.mode === 'reopen') {
        const c = disputeComposer({
          sendText: 'ارسال و ادامه‌ی اعتراض',
          onSend: sendDisputeMessage,
          onCancel: () => { disputeUi.mode = 'idle'; disputeUi.msg = ''; disputeUi.draft = ''; renderDisputeThread({ focus: 'title' }); },
        });
        composerInput = c.input;
        box.appendChild(c.node);
      } else if (d.can_reopen) {
        const left = d.max_reopens - d.reopen_count;
        box.appendChild(dBtn('ادامه‌ی اعتراض', 'btn primary dsp-reopen', () => { disputeUi.mode = 'reopen'; disputeUi.msg = ''; renderDisputeThread({ focus: 'composer' }); }));
        box.appendChild(dspEl('div', 'plan-meta', `${faNum(left)} بار دیگر می‌توانید این اعتراض را ادامه دهید.`));
      } else {
        box.appendChild(disputeNote(d.max_reopens > 0 ? `سقف دفعات ادامه‌ی اعتراض (${faNum(d.max_reopens)} بار) پر شده است.` : 'ادامه‌ی اعتراضِ بسته‌شده فعال نیست.'));
      }
    }

    // فوکوس و اسکرول
    if (o.focus === 'composer' && composerInput) composerInput.focus();
    else if (o.focus === 'msg' && disputeUi.msg) msg.focus();
    else if (o.focus === 'confirm') { const y = box.querySelector && box.querySelector('.dsp-confirm .btn.danger'); if (y) y.focus(); }
    else if (o.focus === 'title') { const t = $('#dispute-title'); if (t && typeof t.focus === 'function') t.focus(); }
    const last = log.lastChild;
    if (last && typeof last.scrollIntoView === 'function' && o.focus !== 'title') last.scrollIntoView({ block: 'end' });
  }

  const disputeBack = $('#dispute-back');
  if (disputeBack && typeof disputeBack.addEventListener === 'function') disputeBack.addEventListener('click', () => switchView('profile'));

  // ---------- بوت‌استرپ ----------

  // دسترسی مستقیم (D4): ?view=plan یا start_param=plan (دکمه‌ی بات)
  function openDeepLink() {
    try {
      const params = new URLSearchParams(window.location.search);
      const q = params.get('view');
      const sp = initDataUnsafe && initDataUnsafe.start_param;
      const target = q || sp;
      if (target === 'plan') switchView('plan');
      else if (target === 'dispute') { // ?view=dispute&id=N (دکمه‌ی پیام تلگرام پاسخ ادمین) ⇒ مستقیم باز شدن همان گفت‌وگو
        const id = parseInt(params.get('id'), 10);
        if (Number.isInteger(id) && id > 0) openDispute(id);
      }
    } catch (_) { /* نادیده */ }
  }

  async function boot() {
    arrangeToday();
    initStickyStatus();
    applyAccessibility();
    initAppearance();
    initSeasonalBanner();
    initBreakSheet();
    getDeviceId(); // S2-3: از همین ابتدا آماده شود تا لمس «ثبت ورود» معطل نماند
    const errBox = $('#app-error');
    errBox.classList.add('hidden');
    try {
      if (baleLinkToken && !baleSession) await authenticateBaleMiniApp();
    } catch (err) {
      errBox.innerHTML = '<div class="card center-card"><h2>ورود به مینی‌اپ ناموفق بود</h2><p id="app-error-msg"></p></div>';
      $('#app-error-msg').textContent = err.message;
      errBox.classList.remove('hidden');
      return;
    }
    if (!initData && !baleSession) {
      // اجرای خارج از تلگرام (مثلاً باز کردن مستقیم در مرورگر) - initData وجود ندارد
      $('#not-registered').classList.remove('hidden');
      $('#not-registered .card').innerHTML =
        '<h2>این صفحه باید داخل تلگرام باز شود</h2><p>برای ورود، از دکمه‌ی 📂 منو در بات باز کنید.</p>';
      return;
    }

    try {
      state.me = await api('/me');
      syncResetEpoch(state.me.reset_epoch);
      $('#user-name').textContent = state.me.fullName;
      try {
        $('#header-date').textContent = fmtTodayShort();
      } catch (_) { /* ignore */ }
      // R4: اول وضعیت شبکه (قبل از رندر کارت ثبت تردد). بیرون از شبکه و بدون ماموریت ⇒ دیالوگ دورکاری؛ در غیر این صورت رفتار فعلی
      const net = await fetchNetworkState();
      state.network = net;
      // IP تشخیص داده نشد و لوکیشن روشن است ⇒ اول بپرس (اگر مجوز معتبر دارد مستقیم پنل اصلی)
      if (net.locationAvailable && !net.viaLocation) { showLocationAsk(net); return; }
      if (net.viaLocation) locationUi.accepted = true;
      if (net.remoteAllowed) {
        if (remoteUi.accepted) enterRemoteMode();
        else showRemoteDialog();
        return;
      }
      $('#app').classList.remove('hidden');
      showTodaySkeleton(true);
      try { await loadToday(); } finally { showTodaySkeleton(false); }
      openDeepLink();
    } catch (err) {
      if (err.status === 403) {
        const id = (err.data && err.data.telegramUserId) || (initDataUnsafe.user && initDataUnsafe.user.id) || '-';
        $('#tg-id-box').textContent = id;
        $('#not-registered').classList.remove('hidden');
      } else {
        // بدون این، برنامه خالی می‌ماند و فقط یک توست زودگذر دیده می‌شد
        showToast(err.message, true);
        errBox.innerHTML = '<div class="card center-card"><h2>بارگذاری ناموفق بود</h2><p id="app-error-msg"></p><button type="button" class="btn primary" id="retry-boot">تلاش دوباره</button></div>';
        $('#app-error-msg').textContent = err.message;
        $('#retry-boot').addEventListener('click', boot);
        errBox.classList.remove('hidden');
      }
    }
  }

  boot();
})();
