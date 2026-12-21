// «محدوده‌های مجاز» داخل تنظیمات ← ثبت تردد با لوکیشن. views-admin.js فقط html()/mount() را صدا می‌زند.
// همه‌ی داده‌ها با esc() وارد HTML می‌شوند. ذخیره‌ی هر محدوده مستقل از دکمه‌ی «ذخیره»ی تنظیمات است.

(function () {
  'use strict';
  const AP = window.AP;
  const { $, $$, esc, fmt } = AP;

  // «35.6997, 51.3380» (کپی از نقشه؛ رقم فارسی و «،» هم) ⇒ { latitude, longitude } یا null
  function parseCoords(text) {
    const latin = String(text || '')
      .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
      .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
      .replace(/٫/g, '.');
    const m = /^\s*\(?\s*(-?\d+(?:\.\d+)?)\s*[,،\s]\s*(-?\d+(?:\.\d+)?)\s*\)?\s*$/.exec(latin);
    if (!m) return null;
    const latitude = Number(m[1]);
    const longitude = Number(m[2]);
    return Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180 ? { latitude, longitude } : null;
  }

  function formHtml(l) {
    const id = l ? l.id : '';
    return `<form class="loc-form" data-loc="${esc(id)}" novalidate>
      <label class="field"><span>نام محل</span><input type="text" name="name" maxlength="80" value="${esc(l ? l.name : '')}" placeholder="مثلاً دفتر مرکزی" /></label>
      <label class="field"><span>مختصات (عرض، طول)</span><input type="text" name="coords" class="ltr" dir="ltr" value="${esc(l ? `${l.latitude}, ${l.longitude}` : '')}" placeholder="35.699700, 51.338000" /></label>
      <label class="field"><span>شعاع مجاز (متر)</span><input type="number" name="radiusM" min="20" max="50000" step="10" value="${esc(l ? l.radiusM : 100)}" /></label>
      <label class="loc-active"><input type="checkbox" name="isActive"${!l || l.isActive ? ' checked' : ''} /><span>فعال</span></label>
      <div class="loc-actions">
        <button type="submit" class="btn primary small">${l ? 'ذخیره‌ی محدوده' : 'افزودن محدوده'}</button>
        <button type="button" class="btn ghost small" data-here>موقعیت فعلی من</button>
        ${l ? `<a class="btn ghost small" target="_blank" rel="noopener noreferrer" href="https://www.google.com/maps?q=${esc(l.latitude)},${esc(l.longitude)}">نمایش روی نقشه</a>
        <button type="button" class="btn danger small" data-remove>حذف</button>` : ''}
      </div>
      <div class="form-msg" data-loc-msg role="status"></div>
    </form>`;
  }

  const html = () => `<section class="st-group st-group-plain loc-panel" data-loc-panel>
    <header class="st-group-head"><h4 class="st-section">محدوده‌های مجاز</h4>
      <p class="st-group-what">می‌توانید چند محل تعریف کنید. برای گرفتن مختصات، در Google Maps روی محل نگه دارید (یا کلیک راست کنید) و عددها را کپی کنید، یا وقتی همان‌جا هستید «موقعیت فعلی من» را بزنید.</p></header>
    <div data-loc-list><p class="muted small">در حال بارگذاری…</p></div>
  </section>`;

  async function mount(page) {
    const root = $('[data-loc-panel]', page);
    if (!root) return;
    const box = $('[data-loc-list]', root);
    let rows;
    try { rows = await AP.api('/admin/work-locations'); } catch (err) { box.innerHTML = `<p class="form-msg err">${esc(err.message)}</p>`; return; }
    const count = rows.filter((r) => r.isActive).length;
    box.innerHTML = `${rows.length ? `<p class="muted small">${esc(fmt.num(count))} محدوده‌ی فعال از ${esc(fmt.num(rows.length))}</p>` : '<p class="muted small">هنوز محدوده‌ای ثبت نشده است؛ تا وقتی محدوده‌ای نباشد ثبت با لوکیشن کار نمی‌کند.</p>'}
      ${rows.map(formHtml).join('')}
      <h5 class="loc-new-title">محدوده‌ی جدید</h5>${formHtml(null)}`;

    $$('form[data-loc]', box).forEach((form) => {
      const id = form.dataset.loc;
      const msg = $('[data-loc-msg]', form);
      const fail = (text) => { msg.className = 'form-msg err'; msg.textContent = text; };
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const coords = parseCoords(form.elements.coords.value);
        if (!coords) { fail('مختصات را به شکل «35.699700, 51.338000» وارد کنید.'); return; }
        const body = { name: form.elements.name.value, radiusM: Number(form.elements.radiusM.value), isActive: form.elements.isActive.checked, ...coords };
        const ok = await AP.attempt(() => AP.api(id ? `/admin/work-locations/${encodeURIComponent(id)}` : '/admin/work-locations', { method: id ? 'PUT' : 'POST', body }), id ? 'محدوده ذخیره شد.' : 'محدوده اضافه شد.', e.submitter);
        if (ok) await mount(page);
      });
      $('[data-here]', form).addEventListener('click', () => {
        if (!navigator.geolocation) { fail('این مرورگر موقعیت مکانی ندارد.'); return; }
        msg.className = 'form-msg'; msg.textContent = 'در حال دریافت موقعیت…';
        navigator.geolocation.getCurrentPosition(
          (p) => {
            form.elements.coords.value = `${p.coords.latitude.toFixed(6)}, ${p.coords.longitude.toFixed(6)}`;
            msg.textContent = `موقعیت گرفته شد (دقت حدود ${fmt.num(Math.round(p.coords.accuracy))} متر). روی نقشه بررسی و ذخیره کنید.`;
          },
          () => fail('موقعیت دریافت نشد؛ دسترسی لوکیشن مرورگر را بررسی کنید.'),
          { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 },
        );
      });
      const remove = $('[data-remove]', form);
      if (remove) remove.addEventListener('click', async () => {
        if (!(await AP.confirmBox({ title: 'حذف محدوده', message: `محدوده‌ی «${form.elements.name.value}» حذف شود؟`, confirmText: 'حذف', danger: true }))) return;
        const ok = await AP.attempt(() => AP.api(`/admin/work-locations/${encodeURIComponent(id)}`, { method: 'DELETE' }), 'محدوده حذف شد.', remove);
        if (ok) await mount(page);
      });
    });
  }

  AP.workLocations = { html, mount, parseCoords };
})();
