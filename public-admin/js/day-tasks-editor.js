// ویرایش تسک‌های یک روز از «برنامه‌ی هفتگیِ کارمند» (دکمه‌ی «✏️ ویرایش برنامه‌ی روز» روی کارت هر روز).
// از همان APIهای A2 برنامه‌ی هفتگی استفاده می‌کند (GET /admin/users/:id/plan، POST /plan/tasks، PATCH/DELETE /admin/plan-tasks/:id)،
// پس مجوز (plan.edit_team)، اسکوپ، قفل هفته/ماه بسته، اعتبارسنجی، audit و همزمانی (expectedVersion) همه سمت سرور است؛ UI فقط راهنماست.
// امکانات: افزودن تسک به همین روز، ویرایش عنوان/توضیح/اولویت، انتقال به روز دیگر (یا «هر روز»)، حذف؛ + میان‌بُر «ساعت کاری روز» (schedule.manage).
(function () {
  'use strict';
  const AP = (window.AP = window.AP || {});
  const PRIORITIES = [['low', 'کم'], ['normal', 'معمولی'], ['high', 'بالا']];
  const PRI_LABEL = Object.fromEntries(PRIORITIES);

  function open({ userId, userName, date, onClose }) {
    const { $, $$, esc, fmt } = AP;
    let st = null; let editing = null; let changed = false; let busy = false; let root = null; let handle = null;

    const dayOf = () => (st && st.days ? st.days.find((d) => d.date === date) : null);
    const priOpts = (cur) => PRIORITIES.map(([v, l]) => `<option value="${v}"${v === cur ? ' selected' : ''}>${l}</option>`).join('');
    const dayOpts = (cur) => `<option value="">هر روز (روتین)</option>${(st.days || []).map((d) => `<option value="${esc(d.date)}"${d.date === cur ? ' selected' : ''}>${esc(fmt.date(d.date))}</option>`).join('')}`;

    function row(t, canAct) {
      if (editing === t.id) {
        return `<li class="dte-row is-editing" data-id="${esc(t.id)}">
          <label class="field"><span>عنوان</span><input data-f="title" maxlength="120" value="${esc(t.title)}" /></label>
          <label class="field"><span>توضیح (اختیاری)</span><textarea data-f="description" rows="2" maxlength="500">${esc(t.description || '')}</textarea></label>
          <div class="dte-pair">
            <label class="field"><span>اولویت</span><select data-f="priority">${priOpts(t.priority)}</select></label>
            <label class="field"><span>روز</span><select data-f="plannedDate">${dayOpts(t.plannedDate || '')}</select></label>
          </div>
          <div class="dte-acts"><button type="button" class="btn primary small" data-dte="save" data-id="${esc(t.id)}">ذخیره</button><button type="button" class="btn ghost small" data-dte="cancel">انصراف</button></div>
        </li>`;
      }
      const tags = [t.isUrgent ? '<span class="dte-tag is-urgent">⚡ فوری</span>' : '', t.isSystem ? '<span class="dte-tag">🔒 سیستمی</span>' : '', t.priority === 'high' ? '<span class="dte-tag is-high">🔺 اولویت بالا</span>' : '', !t.plannedDate && !t.isSystem && !t.isUrgent ? '<span class="dte-tag">🔁 روتین</span>' : ''].join('');
      return `<li class="dte-row" data-id="${esc(t.id)}">
        <div class="dte-main"><div class="dte-title">${esc(t.title)} ${tags}</div>${t.description ? `<div class="dte-desc">${esc(t.description)}</div>` : ''}</div>
        ${canAct && t.canEdit ? `<div class="dte-acts"><button type="button" class="btn ghost small" data-dte="edit" data-id="${esc(t.id)}">✎ ویرایش</button><button type="button" class="btn ghost small is-danger" data-dte="del" data-id="${esc(t.id)}" data-title="${esc(t.title)}">🗑 حذف</button></div>` : ''}
      </li>`;
    }

    function render() {
      if (!st) return;
      const p = st.plan; const d = dayOf();
      const tasks = (d && d.tasks) || []; const routine = st.anyDay || [];
      const canAct = !!p.editable;
      root.innerHTML = `
        ${canAct ? '' : `<div class="dte-lock" role="status">🔒 ${esc(p.lockReason || 'ویرایش این هفته برای شما بسته است.')}</div>`}
        <section class="dte-sec"><h4>تسک‌های ${esc(fmt.date(date))} <span class="dte-n">${fmt.num(tasks.length)}</span></h4>
          ${tasks.length ? `<ul class="dte-list">${tasks.map((t) => row(t, canAct)).join('')}</ul>` : '<div class="dte-empty">برای این روز تسکی ثبت نشده است.</div>'}
        </section>
        ${canAct ? `<section class="dte-sec dte-add"><h4>＋ افزودن تسک به این روز</h4>
          <label class="field"><span>عنوان</span><input data-add="title" maxlength="120" placeholder="مثلاً: تماس با مشتریان" /></label>
          <label class="field"><span>توضیح (اختیاری)</span><textarea data-add="description" rows="2" maxlength="500"></textarea></label>
          <div class="dte-pair"><label class="field"><span>اولویت</span><select data-add="priority">${priOpts('normal')}</select></label>
          <div class="dte-acts is-end"><button type="button" class="btn primary" data-dte="add">افزودن</button></div></div>
        </section>` : ''}
        ${routine.length ? `<details class="dte-sec dte-routine"><summary>🔁 تسک‌های روتین (هر روز کاری) · ${fmt.num(routine.length)}</summary>
          <p class="muted dte-note">تغییر یا حذفِ روتین روی همه‌ی روزهای هفته اثر می‌گذارد.</p>
          <ul class="dte-list">${routine.map((t) => row(t, canAct)).join('')}</ul></details>` : ''}
        <div class="modal-actions">${AP.can('schedule.manage') && AP.scheduleTab && AP.scheduleTab.editModal ? '<button type="button" class="btn ghost" data-dte="hours">🕒 ساعت کاری این روز</button>' : ''}<button type="button" class="btn ghost" data-dte="close">بستن</button></div>`;
    }

    async function load(quiet) {
      try { st = await AP.api(`/admin/users/${userId}/plan?start=${encodeURIComponent(date)}`); render(); }
      catch (err) { if (!quiet || !st) root.innerHTML = `<div class="form-msg" role="alert">${esc(err.message || 'دریافت برنامه ناموفق بود.')}</div>`; else AP.toast(err.message, true); }
    }
    async function act(fn, okMsg) {
      if (busy) return false;
      busy = true;
      try {
        const r = await AP.attempt(fn, okMsg);
        if (r) { st = r; changed = true; editing = null; render(); return true; }
        await load(true); // شکست (مثلاً PLAN_CONFLICT): وضعیت تازه از سرور
        return false;
      } finally { busy = false; }
    }
    const ver = () => (st && st.plan ? st.plan.version : null);
    const val = (scope, name) => { const el = $(`[data-${scope}="${name}"]`, root); return el ? el.value : ''; };

    async function onClick(e) {
      const b = e.target.closest('[data-dte]'); if (!b || !root.contains(b)) return;
      const a = b.dataset.dte; const id = b.dataset.id;
      if (a === 'edit') { editing = Number(id); render(); const el = $('[data-f="title"]', root); if (el) el.focus(); }
      else if (a === 'cancel') { editing = null; render(); }
      else if (a === 'close') handle.close();
      else if (a === 'hours') {
        try {
          const sr = await AP.api(`/admin/users/${userId}/schedule?from=${encodeURIComponent(date)}&to=${encodeURIComponent(date)}`);
          const day = (sr.days || [])[0];
          if (!day) { AP.toast('اطلاعات این روز یافت نشد.', true); return; }
          AP.scheduleTab.editModal({ id: userId, fullName: userName }, day, () => { changed = true; load(true); });
        } catch (err) { AP.toast(err.message, true); }
      } else if (a === 'save') {
        const title = val('f', 'title').trim();
        if (!title) { AP.toast('عنوان تسک را وارد کنید.', true); return; }
        await act(() => AP.api(`/admin/plan-tasks/${id}`, { method: 'PATCH', body: { title, description: val('f', 'description').trim(), priority: val('f', 'priority'), plannedDate: val('f', 'plannedDate') || null, expectedVersion: ver() } }), 'ذخیره شد.');
      } else if (a === 'del') {
        const ok = await AP.confirmBox({ title: 'حذف تسک', message: `تسک «${b.dataset.title}» حذف شود؟`, confirmText: 'حذف', danger: true });
        if (ok) await act(() => AP.api(`/admin/plan-tasks/${id}`, { method: 'DELETE', body: { expectedVersion: ver() } }), 'حذف شد.');
      } else if (a === 'add') {
        const title = val('add', 'title').trim();
        if (!title) { AP.toast('عنوان تسک را وارد کنید.', true); const el = $('[data-add="title"]', root); if (el) el.focus(); return; }
        await act(() => AP.api(`/admin/users/${userId}/plan/tasks`, { method: 'POST', body: { weekStart: st.weekStart, title, description: val('add', 'description').trim(), plannedDate: date, priority: val('add', 'priority'), expectedVersion: ver() } }), 'تسک اضافه شد.');
      }
    }

    handle = AP.modal({
      title: `ویرایش تسک‌های روز · ${userName}`, wide: true,
      body: '<div class="dte"><p class="muted">در حال بارگذاری…</p></div>',
      onMount(body) { root = $('.dte', body); root.addEventListener('click', onClick); load(); },
    });
    handle.onClose = () => { if (changed && typeof onClose === 'function') onClose(); };
    return handle;
  }

  AP.dayTasksEditor = { open, PRI_LABEL };
})();
