// «دسترسی برنامه»: تنظیمِ داخل بخش برنامه‌ی هفتگی؛ بستن یا باز کردن ثبت برنامه برای شخص، دپارتمان یا تیم (فقط ادمین/مالک).
(function () {
  'use strict';
  const AP = window.AP;
  const { $, $$, esc, fmt, icon } = AP;
  const SCOPES = { department: 'دپارتمان', team: 'تیم سرپرست', user: 'یک شخص' };
  const addDays = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

  const chips = (name, items, checked) => items.map(([v, label]) => `<label class="pa-chip"><input type="radio" name="${name}" value="${esc(v)}"${v === checked ? ' checked' : ''} /><span>${esc(label)}</span></label>`).join('');

  function openForm(kind, data) {
    const isOpen = kind === 'open';
    const first = Object.keys(SCOPES).find((k) => data.options[k].length) || 'user';
    AP.modal({
      title: isOpen ? 'باز کردن ثبت برنامه' : 'بستن ثبت برنامه',
      body: `<form class="form pa-form pa-${kind}" id="pa-form">
        <p class="pa-note">${isOpen ? 'حتی اگر هفته شروع شده باشد، تا پایان تاریخ انتخابی می‌توانند برنامه بنویسند.' : 'تا وقتی دوباره باز کنید، برنامه از آن‌ها خواسته نمی‌شود و خروج قفل نمی‌شود.'}</p>
        <fieldset class="pa-field"><legend>برای</legend><div class="pa-seg">${chips('scope', Object.entries(SCOPES), first)}</div></fieldset>
        <fieldset class="pa-field"><legend>انتخاب</legend>
          <input type="search" class="pa-search" placeholder="جستجو…" aria-label="جستجو" />
          <div class="pa-targets"></div></fieldset>
        ${isOpen ? `<fieldset class="pa-field"><legend>برنامه‌ی کدام هفته</legend><div class="pa-seg">${chips('week', [['current', 'این هفته'], ['next', 'هفته‌ی بعد']], 'current')}</div></fieldset>
        <label class="field"><span>باز بماند تا پایان</span><input type="date" name="untilDate" required value="${esc(data.today)}" min="${esc(data.today)}" max="${esc(addDays(data.today, 14))}" /></label>` : ''}
        <div class="form-msg err"></div>
        <button class="btn primary pa-submit" type="submit">${isOpen ? 'باز کن' : 'ببند'}</button>
      </form>`,
      onMount(body, m) {
        AP.dates.mount(body);
        const form = $('#pa-form', body);
        const search = $('.pa-search', form);
        const box = $('.pa-targets', form);
        const fill = () => {
          const list = data.options[AP.formData(form).scope] || [];
          search.value = '';
          box.innerHTML = list.length ? chips('target', list.map((o) => [o.value, o.label])) : '<span class="muted">موردی نیست</span>';
        };
        $$('input[name="scope"]', form).forEach((r) => r.addEventListener('change', fill));
        search.addEventListener('input', () => {
          const q = search.value.trim();
          $$('.pa-chip', box).forEach((c) => { c.hidden = !!q && !c.textContent.includes(q); });
        });
        fill();
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          const msg = $('.form-msg', form);
          const picked = $('input[name="target"]:checked', form);
          if (!picked) { msg.textContent = 'یک مورد را انتخاب کنید.'; return; }
          try {
            await AP.api('/admin/plan-access', { method: 'POST', body: { ...AP.formData(form), target: picked.value, kind } });
            m.close();
            AP.toast('ذخیره شد.');
            AP.refresh();
          } catch (err) { msg.textContent = err.message; }
        });
      },
    });
  }

  const ruleCard = (r) => {
    const closed = r.kind === 'closed';
    return `<article class="pa-rule pa-${r.kind}">
      <span class="pa-ic" aria-hidden="true">${icon(r.scope === 'user' ? 'user' : 'employees')}</span>
      <div class="pa-rule-text"><b>${esc(r.targetLabel)}</b>
        <span>${closed ? `بسته از ${esc(fmt.date(r.createdDate))}` : `برنامه‌ی هفته‌ی ${esc(fmt.date(r.weekStart))} · تا پایان ${esc(fmt.date(r.untilDate))}`}</span></div>
      ${closed ? AP.badge('red', 'بسته') : AP.badge('green', 'باز موقت')}
      <button type="button" class="btn ghost small" data-remove="${r.id}">${closed ? 'برگشت به حالت عادی' : 'لغو'}</button>
    </article>`;
  };

  const actionCard = (id, kind, ic, title, text) => `<button type="button" class="pa-action pa-${kind}" id="${id}">
    <span class="pa-ic" aria-hidden="true">${icon(ic)}</span><span class="pa-action-text"><b>${title}</b><span>${text}</span></span></button>`;

  AP.view('planaccess', {
    skeleton: 'table',
    perm: 'plans.access',
    navId: 'nextplan', // منوی جدا ندارد؛ از صفحه‌ی «برنامه هفته بعد» باز می‌شود
    async render() {
      const data = await AP.api('/admin/plan-access');
      const count = (k) => fmt.num(data.rules.filter((r) => r.kind === k).length);
      const html = `
        <div class="pa-page">
        ${AP.glance({
          hero: {
            title: 'دسترسی برنامه‌ی هفتگی', icon: 'attendance',
            metaHtml: `${count('closed')} مورد بسته · ${count('open')} مورد باز موقت`,
            actionsHtml: '<button type="button" class="btn ghost small" id="pa-back">بازگشت به برنامه‌ی هفته</button>',
          },
        })}
        <div class="pa-actions">
          ${actionCard('pa-open', 'open', 'check', 'باز کردن برنامه', 'برای کسی که جا مانده، حتی وسط هفته')}
          ${actionCard('pa-close', 'closed', 'alert', 'بستن برنامه', 'وقتی شخص یا تیمی لازم نیست برنامه بدهد')}
        </div>
        <p class="pa-note">سرپرست‌ها همیشه می‌توانند برنامه‌ی خودشان را در طول هفته بنویسند و ویرایش کنند.</p>
        <section class="pa-rules" aria-label="تنظیم‌های فعال">
          ${data.rules.length ? data.rules.map(ruleCard).join('') : '<div class="card"><div class="empty">همه در حالت عادی هستند.</div></div>'}
        </section>
        </div>`;
      return {
        html,
        mount(page) {
          $('#pa-back', page).addEventListener('click', () => AP.go('nextplan'));
          $('#pa-close', page).addEventListener('click', () => openForm('closed', data));
          $('#pa-open', page).addEventListener('click', () => openForm('open', data));
          $$('[data-remove]', page).forEach((b) => b.addEventListener('click', async () => {
            const ok = await AP.confirmBox({ title: 'برگشت به حالت عادی', message: 'این تنظیم برداشته شود؟' });
            if (!ok) return;
            try {
              await AP.api(`/admin/plan-access/${b.dataset.remove}`, { method: 'DELETE' });
              AP.refresh();
            } catch (err) { AP.toast(err.message, true); }
          }));
        },
      };
    },
  });
})();
