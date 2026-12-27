// «دسترسی برنامه»: بستن یا باز کردن ثبت برنامه‌ی هفتگی برای شخص، دپارتمان یا تیم (فقط ادمین/مالک).
(function () {
  'use strict';
  const AP = window.AP;
  const { $, $$, esc, fmt } = AP;
  const SCOPES = { user: 'یک شخص', department: 'یک دپارتمان', team: 'تیم یک سرپرست' };
  const addDays = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

  function openForm(kind, data) {
    const isOpen = kind === 'open';
    AP.modal({
      title: isOpen ? 'باز کردن ثبت برنامه' : 'بستن ثبت برنامه',
      body: `<form class="form" id="pa-form">
        <p class="muted">${isOpen ? 'حتی اگر هفته شروع شده باشد، تا پایان تاریخ انتخابی می‌توانند برنامه بنویسند.' : 'تا وقتی دوباره باز کنید، برنامه از آن‌ها خواسته نمی‌شود و خروج قفل نمی‌شود.'}</p>
        <label class="field"><span>برای</span><select name="scope">${Object.entries(SCOPES).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
        <label class="field"><span>انتخاب</span><select name="target" required></select></label>
        ${isOpen ? `<label class="field"><span>برنامه‌ی کدام هفته</span><select name="week"><option value="current">این هفته</option><option value="next">هفته‌ی بعد</option></select></label>
        <label class="field"><span>باز بماند تا پایان</span><input type="date" name="untilDate" required value="${esc(data.today)}" min="${esc(data.today)}" max="${esc(addDays(data.today, 14))}" /></label>` : ''}
        <div class="form-msg err"></div>
        <div class="modal-actions"><button class="btn primary" type="submit">${isOpen ? 'باز کن' : 'ببند'}</button></div>
      </form>`,
      onMount(body, m) {
        AP.dates.mount(body);
        const form = $('#pa-form', body);
        const scope = $('select[name="scope"]', form);
        const fill = () => {
          const list = data.options[scope.value];
          $('select[name="target"]', form).innerHTML = list.length ? list.map((o) => `<option value="${esc(o.value)}">${esc(o.label)}</option>`).join('') : '<option value="">موردی نیست</option>';
        };
        scope.addEventListener('change', fill);
        fill();
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          try {
            await AP.api('/admin/plan-access', { method: 'POST', body: { ...AP.formData(form), kind } });
            m.close();
            AP.toast('ذخیره شد.');
            AP.refresh();
          } catch (err) { $('.form-msg', form).textContent = err.message; }
        });
      },
    });
  }

  AP.view('planaccess', {
    skeleton: 'table',
    perm: 'plans.access',
    nav: { icon: 'attendance', label: 'دسترسی برنامه', group: 'مدیریت' },
    async render() {
      const data = await AP.api('/admin/plan-access');
      const html = `
        ${AP.glance({
          hero: {
            title: 'دسترسی برنامه‌ی هفتگی', icon: 'attendance',
            metaHtml: 'بستن یا باز کردن ثبت برنامه برای شخص، دپارتمان یا تیم',
            actionsHtml: '<button class="btn ghost small" id="pa-close">بستن برنامه</button><button class="btn primary small" id="pa-open">باز کردن برنامه</button>',
          },
        })}
        <div class="card flush">${data.rules.length ? `<div class="table-wrap"><table>
          <thead><tr><th>برای</th><th>وضعیت</th><th>جزئیات</th><th></th></tr></thead><tbody>
          ${data.rules.map((r) => `<tr>
            <td><b>${esc(r.targetLabel)}</b></td>
            <td>${r.kind === 'closed' ? AP.badge('red', 'بسته') : AP.badge('green', 'باز موقت')}</td>
            <td>${r.kind === 'closed' ? `از ${esc(fmt.date(r.createdDate))}` : `هفته‌ی ${esc(fmt.date(r.weekStart))} · تا ${esc(fmt.date(r.untilDate))}`}</td>
            <td><button class="btn ghost small" data-remove="${r.id}">${r.kind === 'closed' ? 'برگشت به حالت عادی' : 'لغو'}</button></td></tr>`).join('')}
          </tbody></table></div>` : '<div class="empty">همه در حالت عادی هستند.</div>'}</div>`;
      return {
        html,
        mount(page) {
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
