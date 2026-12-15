// صفحه‌ی «شیفت‌ها» (S3-9e): لیست، افزودن/ویرایش/حذف شیفت با API موجود S3-6a (همه با دلیل اجباری و audit سمت سرور).
// انتساب شیفت به کارمند در «پرونده‌ی کارمند ← اطلاعات و ویرایش» است (AP.shiftAssignCard در views-main.js).

(function () {
  'use strict';
  const AP = window.AP;
  const { $, $$, esc, fmt } = AP;
  const icon = (n) => AP.icon(n);

  // ۰=یکشنبه … ۶=شنبه (همان قرارداد API)؛ ترتیب نمایش از شنبه تا جمعه
  const DAY_ORDER = [6, 0, 1, 2, 3, 4, 5];
  const DAY_NAME = { 6: 'شنبه', 0: 'یکشنبه', 1: 'دوشنبه', 2: 'سه‌شنبه', 3: 'چهارشنبه', 4: 'پنجشنبه', 5: 'جمعه' };
  const DEFAULT_SHIFT = { name: '', startTime: '08:00', endTime: '16:30', overnight: false, isUntimed: false, graceLateMinutes: 0, graceEarlyMinutes: 0, maxLunchMinutes: 0, fixedLunchDeductMinutes: 0, paidBreakCount: null, paidBreakMinutes: null, workDays: [6, 0, 1, 2, 3], weekdayHours: {} };

  // «امروز» محلی مرورگر به‌صورت YYYY-MM-DD (پیش‌فرض «از تاریخ»؛ اعتبار نهایی با سرور است)
  const localIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

  // خلاصه‌ی «استراحت با حقوق» برای جدول (C1): مقدار اختصاصی شیفت، یا «سراسری» اگر خالی
  const paidText = (s) => (s.paidBreakCount == null && s.paidBreakMinutes == null
    ? ''
    : `<div class="muted small">استراحت با حقوق: حداکثر ${s.paidBreakCount == null ? 'تعداد سراسری' : fmt.num(s.paidBreakCount)} نوبت، استخر ${s.paidBreakMinutes == null ? 'سراسری' : `${fmt.num(s.paidBreakMinutes)} دقیقه`} در روز</div>`);

  // خلاصه‌ی «ساعت ثابتِ روزها» در شیفت چرخشی برای جدول
  const fixedHoursText = (s) => {
    const wh = s.weekdayHours || {};
    const list = DAY_ORDER.filter((d) => wh[d]);
    return list.length ? `<div class=\"muted small\">ساعت ثابت: ${list.map((d) => `${DAY_NAME[d]} <span class=\"ltr\">${esc(wh[d].startTime)} – ${esc(wh[d].endTime)}</span>`).join('، ')}</div>` : '';
  };

  const daysText = (days) => {
    const list = DAY_ORDER.filter((d) => (days || []).includes(d));
    return list.length ? list.map((d) => DAY_NAME[d]).join('، ') : '—';
  };

  // ورودی فرم ⇒ بدنه‌ی API (عددها Number، روزها آرایه)
  function formToBody(form) {
    const f = AP.formData(form);
    const num = (v) => (v === '' || v == null ? 0 : Number(v));
    const nullableNum = (v) => (v === '' || v == null ? null : Number(v));
    return {
      name: f.name,
      startTime: f.startTime,
      endTime: f.endTime,
      overnight: !!f.overnight,
      isUntimed: !!f.isUntimed,
      graceLateMinutes: num(f.graceLateMinutes),
      graceEarlyMinutes: num(f.graceEarlyMinutes),
      maxLunchMinutes: num(f.maxLunchMinutes),
      fixedLunchDeductMinutes: num(f.fixedLunchDeductMinutes),
      paidBreakCount: nullableNum(f.paidBreakCount), // C1: خالی = از تنظیمات سراسری
      paidBreakMinutes: nullableNum(f.paidBreakMinutes),
      workDays: $$('input[name="workDays"]', form).filter((el) => el.checked).map((el) => Number(el.value)),
      // ساعت ثابتِ روزهای مشخص (فقط شیفت چرخشی): ردیف‌های تیک‌خورده؛ بدون تیک/شیفت عادی ⇒ {}
      weekdayHours: f.isUntimed ? Object.fromEntries($$('input[name="whDay"]', form).filter((el) => el.checked).map((el) => [el.value, { startTime: $(`input[name="whStart${el.value}"]`, form).value, endTime: $(`input[name="whEnd${el.value}"]`, form).value }])) : {},
    };
  }

  function formHtml(cur, isEdit) {
    const numField = (name, label, max) => `<label class="field"><span>${esc(label)}</span><input type="number" name="${name}" min="0" max="${max}" step="1" value="${esc(cur[name])}" /></label>`;
    const optField = (name, label, max) => `<label class="field"><span>${esc(label)}</span><input type="number" name="${name}" min="0" max="${max}" step="1" value="${cur[name] == null ? '' : esc(cur[name])}" placeholder="از تنظیمات سراسری" /></label>`;
    return `<form class="form" id="shift-form">
      <div class="form-grid">
        <label class="field"><span>نام شیفت</span><input name="name" required maxlength="60" value="${esc(cur.name)}" placeholder="مثلاً: صبح" /></label>
        <label class="check-row full u-full"><input type="checkbox" name="isUntimed"${cur.isUntimed ? ' checked' : ''} /> شیفت چرخشی بدون ساعت (ثبت ورود/خروج و محاسبه‌ی تأخیر و کسری ندارد)</label>
        <div data-timed-field><label class="field"><span>ساعت شروع</span><input type="time" name="startTime" required value="${esc(cur.startTime)}" dir="ltr" class="ltr-in" /></label></div>
        <div data-timed-field><label class="field"><span>ساعت پایان</span><input type="time" name="endTime" required value="${esc(cur.endTime)}" dir="ltr" class="ltr-in" /></label></div>
        <label class="check-row full u-full" data-timed-field><input type="checkbox" name="overnight"${cur.overnight ? ' checked' : ''} /> شیفت شب است (پایان بعد از نیمه‌شب، مثلاً ۲۲:۰۰ تا ۰۶:۰۰)</label>
        <div data-timed-field>${numField('graceLateMinutes', 'مهلت تأخیر (دقیقه)', 720)}</div>
        <div data-timed-field>${numField('graceEarlyMinutes', 'مهلت زودتر رفتن (دقیقه)', 720)}</div>
        <div data-timed-field>${numField('maxLunchMinutes', 'حداکثر ناهار مجاز (دقیقه؛ ۰ = بدون سقف)', 480)}</div>
        <div data-timed-field>${numField('fixedLunchDeductMinutes', 'کسر ثابت ناهار (دقیقه؛ ۰ = خاموش)', 480)}</div>
        <div data-timed-field>${optField('paidBreakCount', 'تعداد استراحت کوتاهِ با حقوق در روز (۰ تا ۱۰؛ خالی = تنظیمات سراسری)', 10)}</div>
        <div data-timed-field>${optField('paidBreakMinutes', 'استخر مجموع روزانه‌ی استراحت با حقوق (دقیقه، ۰ تا ۱۲۰؛ خالی = تنظیمات سراسری)', 120)}</div>
        <p class="muted small full u-full u-m0" data-timed-field>استراحت‌های کوتاهِ با حقوق از یک استخر مشترک روزانه استفاده می‌کنند؛ مازاد استخر، استراحت‌های بعد از تعداد مجاز و ناهار از ساعت کاری کم می‌شود. هر دو ۰ = خاموش.</p>
        <div class="field full u-full"><span>روزهای کاری این شیفت</span>
          <div class="chk-row">${DAY_ORDER.map((d) => `<label class="check-row"><input type="checkbox" name="workDays" value="${d}"${(cur.workDays || []).includes(d) ? ' checked' : ''} /> ${DAY_NAME[d]}</label>`).join('')}</div></div>
        <div class="field full u-full" data-untimed-field><span>ساعت ثابت برای روزهای مشخص (اختیاری)</span>
          <p class="muted small u-m0">روزی که اینجا تیک بخورد، با وجودِ چرخشی‌بودن شیفت، ساعت شروع/پایان ثابت دارد (تأخیر، زودرفتن و کسری حساب می‌شود) و نیم‌روزِ هفتگیِ سراسری رویش اعمال نمی‌شود. فقط روزهای کاریِ شیفت.</p>
          ${DAY_ORDER.map((d) => { const e = (cur.weekdayHours || {})[d]; return `<div class="chk-row"><label class="check-row"><input type="checkbox" name="whDay" value="${d}"${e ? ' checked' : ''} /> ${DAY_NAME[d]}</label><input type="time" name="whStart${d}" aria-label="ساعت شروع ثابت ${DAY_NAME[d]}" value="${esc(e ? e.startTime : '08:30')}" dir="ltr" class="ltr-in" /><input type="time" name="whEnd${d}" aria-label="ساعت پایان ثابت ${DAY_NAME[d]}" value="${esc(e ? e.endTime : '16:00')}" dir="ltr" class="ltr-in" /></div>`; }).join('')}</div>
      </div>
      <div class="form-msg err"></div>
      <div class="modal-actions"><button class="btn primary" type="submit">${isEdit ? 'ذخیره‌ی تغییرات' : 'افزودن شیفت'}</button><button class="btn ghost" type="button" data-cancel>انصراف</button></div>
    </form>`;
  }

  AP.view('shifts', {
    skeleton: 'table', // شکل skeleton هنگام بارگذاری (S5-9c)
    perm: 'shifts.edit',
    nav: { icon: 'clock', label: 'شیفت‌ها', group: 'مدیریت' },
    async render() {
      const shifts = await AP.api('/admin/shifts');
      const html = `
        ${AP.glance({
          hero: {
            title: 'شیفت‌ها', icon: 'clock',
            metaHtml: `کارمندِ بدون شیفت با ساعات پیش‌فرض «تنظیمات» محاسبه می‌شود · ${fmt.num(shifts.length)} شیفت تعریف‌شده`,
            actionsHtml: `<button class="btn primary small" id="shift-add">${icon('plus')} افزودن شیفت</button>`,
          },
        })}
        <div class="card flush">${shifts.length ? `<div class="table-wrap"><table><thead><tr>
          <th>نام</th><th>ساعت کار</th><th>روزهای کاری</th><th>مهلت تأخیر / زودتر رفتن</th><th>ناهار</th><th>کارمندان</th><th></th></tr></thead><tbody>
          ${shifts.map((s) => `<tr data-id="${s.id}">
            <td><b>${esc(s.name)}</b></td>
            <td>${s.isUntimed ? `${AP.badge('blue', 'چرخشی بدون ساعت')}${fixedHoursText(s)}` : `<span class="ltr">${esc(s.startTime)} – ${esc(s.endTime)}</span>${s.overnight ? ` ${AP.badge('purple', 'شب')}` : ''}`}</td>
            <td>${esc(daysText(s.workDays))}</td>
            <td>${fmt.num(s.graceLateMinutes)} / ${fmt.num(s.graceEarlyMinutes)} دقیقه</td>
            <td>${s.maxLunchMinutes ? `حداکثر ${fmt.num(s.maxLunchMinutes)}` : 'بدون سقف'}${s.fixedLunchDeductMinutes ? ` · کسر ثابت ${fmt.num(s.fixedLunchDeductMinutes)}` : ''}${paidText(s)}</td>
            <td>${s.userCount ? `<button class="btn ghost small" data-users="${s.id}">${fmt.num(s.userCount)} نفر</button>` : '<span class="muted">—</span>'}</td>
            <td><div class="row-actions"><button class="btn ghost small" data-assign="${s.id}">انتساب گروهی</button><button class="btn ghost small" data-edit="${s.id}" aria-label="ویرایش">${icon('edit')}</button>
              <button class="btn danger small" data-del="${s.id}" aria-label="حذف">${icon('trash')}</button></div></td></tr>`).join('')}
          </tbody></table></div>`
          : `<div class="empty">${AP.icon('inbox')}<p>هنوز شیفتی تعریف نشده است؛ همه‌ی کارمندان با ساعات پیش‌فرض تنظیمات محاسبه می‌شوند.</p><button type="button" class="btn primary" data-empty-add>${icon('plus')} افزودن اولین شیفت</button></div>`}</div>`;

      function openForm(s) {
        const cur = s || DEFAULT_SHIFT;
        AP.modal({
          title: s ? `ویرایش شیفت «${s.name}»` : 'افزودن شیفت',
          wide: true,
          body: formHtml(cur, !!s),
          onMount(body, m) {
            AP.dates.mount(body); // H4: ساعت شروع/پایان شیفت قابل‌تایپ (کیبورد عددی)
            const form = $('#shift-form', body);
            const untimed = $('input[name="isUntimed"]', form);
            const syncTimedFields = () => {
              $$('[data-timed-field]', form).forEach((el) => { el.hidden = untimed.checked; });
              $$('[data-untimed-field]', form).forEach((el) => { el.hidden = !untimed.checked; });
              $$('input[name="startTime"], input[name="endTime"]', form).forEach((el) => { el.required = !untimed.checked; });
            };
            untimed.addEventListener('change', syncTimedFields);
            syncTimedFields();
            $('[data-cancel]', form).addEventListener('click', () => m.close());
            form.addEventListener('submit', async (e) => {
              e.preventDefault();
              const msg = $('.form-msg', form);
              msg.textContent = '';
              const reason = await AP.askReason({
                title: s ? 'دلیل ویرایش شیفت' : 'دلیل افزودن شیفت', confirmText: 'ثبت',
                message: s ? 'تغییر شیفت روی محاسبه‌ی روزهای بعد و گزارش‌هایی که دوباره محاسبه شوند اثر دارد.' : '',
              });
              if (reason === null) return;
              try {
                const r = await AP.api(s ? `/admin/shifts/${s.id}` : '/admin/shifts', { method: s ? 'PATCH' : 'POST', body: { ...formToBody(form), reason } });
                AP.toast(s ? (r.changed === false ? 'تغییری وجود نداشت.' : 'شیفت ذخیره شد.') : 'شیفت اضافه شد.');
                m.close();
                AP.refresh();
              } catch (err) { msg.textContent = err.message; }
            });
          },
        });
      }

      async function openUsers(s) {
        const d = await AP.api(`/admin/shifts/${s.id}`);
        AP.modal({
          title: `کارمندان شیفت «${s.name}»`,
          body: d.users.length
            ? `<div class="list">${d.users.map((u) => `<a class="item u-link-inherit" href="#/profile/${u.id}">${AP.avatar(u.fullName, 'sm', u.id)}
                <div class="grow"><div class="title">${esc(u.fullName)}</div><div class="meta">${esc(u.department || '—')}</div></div></a>`).join('')}</div>
              <p class="muted small shift-help">برای تغییر یا برداشتن شیفت، پرونده‌ی کارمند ← «اطلاعات و ویرایش».</p>`
            : '<div class="empty">کارمندی در محدوده‌ی دسترسی شما به این شیفت منتسب نیست.</div>',
        });
      }

      // انتساب گروهی (B1): انتخاب چندتایی کارمند + «از تاریخ»؛ شیفت از آن روز به بعد مؤثر می‌شود و روزهای قبل دست نمی‌خورند.
      async function openAssign(s) {
        const users = (await AP.loadUsers(true)).filter((u) => u.isActive);
        AP.modal({
          title: `انتساب گروهی به شیفت «${s.name}» (${s.startTime}–${s.endTime})`,
          wide: true,
          body: `<form class="form" id="shift-bulk-form">
            <label class="field"><span>از تاریخ (شیفت از این روز به بعد مؤثر است)</span><input type="date" name="effectiveFrom" required value="${esc(localIso())}" /></label>
            <label class="field"><span>جستجوی کارمند</span><input type="search" id="bulk-q" placeholder="نام یا کد پرسنلی…" /></label>
            <div class="check-row bulk-check"><label><input type="checkbox" id="bulk-all" /> انتخاب همه‌ی نتایج</label> <span class="muted small" id="bulk-count"></span></div>
            <div class="list bulk-list" id="bulk-list">${users.map((u) => `<label class="item u-pointer" data-q="${esc((u.fullName + ' ' + (u.personnelCode || '')).toLowerCase())}">
                <input type="checkbox" name="userIds" value="${u.id}"${u.shiftId === s.id ? ' checked' : ''} />
                <div class="grow"><div class="title">${esc(u.fullName)}</div><div class="meta">${esc(u.department || '—')} · شیفت فعلی: ${esc(u.shiftName || 'پیش‌فرض')}</div></div></label>`).join('')}</div>
            <div class="form-msg err"></div>
            <div class="modal-actions"><button class="btn primary" type="submit">اعمال شیفت</button><button class="btn ghost" type="button" data-cancel>انصراف</button></div>
          </form>`,
          onMount(body, m) {
            AP.dates.mount(body);
            const form = $('#shift-bulk-form', body);
            const rows = $$('#bulk-list label', body);
            const boxes = () => $$('input[name="userIds"]', form);
            const visible = () => rows.filter((r) => !r.hidden).map((r) => $('input', r));
            const refreshCount = () => { $('#bulk-count', body).textContent = `${fmt.num(boxes().filter((b) => b.checked).length)} نفر انتخاب شده`; };
            refreshCount();
            $('#bulk-q', body).addEventListener('input', (e) => { const q = e.target.value.trim().toLowerCase(); rows.forEach((r) => { r.hidden = !!q && !r.dataset.q.includes(q); }); });
            $('#bulk-all', body).addEventListener('change', (e) => { visible().forEach((b) => { b.checked = e.target.checked; }); refreshCount(); });
            form.addEventListener('change', refreshCount);
            $('[data-cancel]', form).addEventListener('click', () => m.close());
            form.addEventListener('submit', async (e) => {
              e.preventDefault();
              const msg = $('.form-msg', form);
              msg.textContent = '';
              const userIds = boxes().filter((b) => b.checked).map((b) => Number(b.value));
              if (!userIds.length) { msg.textContent = 'حداقل یک کارمند را انتخاب کنید.'; return; }
              const effectiveFrom = AP.formData(form).effectiveFrom;
              const reason = await AP.askReason({ title: `انتساب ${fmt.num(userIds.length)} کارمند به «${s.name}»`, confirmText: 'ثبت', message: 'روزهای قبل از تاریخ اعمال و ماه‌های بسته تغییر نمی‌کنند.' });
              if (reason === null) return;
              try {
                const r = await AP.api('/admin/shifts/assign', { method: 'POST', body: { shiftId: s.id, userIds, effectiveFrom, reason } });
                AP.toast(`شیفت برای ${fmt.num(r.changedCount)} نفر اعمال شد.`);
                m.close();
                AP.refresh();
              } catch (err) { msg.textContent = err.message; }
            });
          },
        });
      }

      return {
        html,
        mount(page) {
          const byId = new Map(shifts.map((s) => [s.id, s]));
          $$('[data-assign]', page).forEach((b) => b.addEventListener('click', () => AP.attempt(() => openAssign(byId.get(Number(b.dataset.assign))))));
          $('#shift-add', page).addEventListener('click', () => openForm(null));
          const emptyAdd = $('[data-empty-add]', page); if (emptyAdd) emptyAdd.addEventListener('click', () => openForm(null));
          $$('[data-edit]', page).forEach((b) => b.addEventListener('click', () => openForm(byId.get(Number(b.dataset.edit)))));
          $$('[data-users]', page).forEach((b) => b.addEventListener('click', () => AP.attempt(() => openUsers(byId.get(Number(b.dataset.users))))));
          $$('[data-del]', page).forEach((b) => b.addEventListener('click', async () => {
            const s = byId.get(Number(b.dataset.del));
            const reason = await AP.askReason({
              title: `حذف شیفت «${s.name}»`, danger: true, confirmText: 'حذف شیفت',
              message: s.userCount ? `این شیفت به ${fmt.num(s.userCount)} کارمند منتسب است؛ با حذف، آن‌ها «بدون شیفت» می‌شوند (ساعات پیش‌فرض تنظیمات).` : 'شیفت برای همیشه حذف می‌شود (در گزارش رویدادها ثبت می‌شود).',
            });
            if (reason === null) return;
            const ok = await AP.attempt(() => AP.api(`/admin/shifts/${s.id}`, { method: 'DELETE', body: { reason } }), 'شیفت حذف شد.');
            if (ok) AP.refresh();
          }));
        },
      };
    },
  });

  // کارت «شیفت کاری» برای پرونده‌ی کارمند (فقط با مجوز shifts.edit؛ گیت در پروفایل). ورودی: کارمند (با shiftId) و فهرست شیفت‌ها.
  AP.shiftAssignCard = function shiftAssignCard(u, shifts) {
    const cur = u.shiftId == null ? '' : String(u.shiftId);
    return `<div class="card shift-card" id="shift-card"><form class="form" id="shift-assign-form">
      <label class="field"><span>شیفت کاری</span><select name="shiftId">
        <option value=""${cur === '' ? ' selected' : ''}>— بدون شیفت (ساعات پیش‌فرض تنظیمات) —</option>
        ${shifts.map((s) => `<option value="${s.id}"${String(s.id) === cur ? ' selected' : ''}>${esc(s.name)} (${esc(s.startTime)}–${esc(s.endTime)}${s.overnight ? '، شب' : ''})</option>`).join('')}
      </select></label>
      <label class="field"><span>از تاریخ (روزهای قبل از آن تغییر نمی‌کنند)</span><input type="date" name="effectiveFrom" value="${esc(localIso())}" /></label>
      <div class="check-row" id="shift-back-chips"><span class="muted small">اصلاح گذشته (شیفت از قبل باید اعمال می‌شد):</span>
        <button class="btn ghost sm" type="button" data-back="7">۷ روز قبل</button>
        <button class="btn ghost sm" type="button" data-back="30">۳۰ روز قبل</button></div>
      <div id="shift-impact" class="muted small" aria-live="polite"></div>
      ${shifts.length ? '' : '<p class="muted small u-m0">هنوز شیفتی تعریف نشده است (منوی «شیفت‌ها»).</p>'}
      <div class="form-msg"></div>
      <div class="modal-actions"><button class="btn ghost" type="button" id="shift-impact-btn"${shifts.length ? '' : ' disabled'}>پیش‌نمایش اثر روی روزهای گذشته</button><button class="btn primary" type="submit"${shifts.length ? '' : ' disabled'}>ذخیره‌ی شیفت</button></div>
    </form></div>`;
  };

  AP.bindShiftAssign = function bindShiftAssign(root, u) {
    const form = $('#shift-assign-form', root);
    if (!form) return;
    const dps = AP.dates ? AP.dates.mount(form) : null; // datepicker شمسی «از تاریخ»
    const impact = $('#shift-impact', root);
    const setFrom = (iso) => {
      const dp = Array.isArray(dps) ? dps.find((x) => x && x.setValue) : null;
      if (dp) dp.setValue(iso); else form.effectiveFrom.value = iso;
    };
    $$('[data-back]', form).forEach((b) => b.addEventListener('click', () => {
      const d = new Date(); d.setDate(d.getDate() - Number(b.dataset.back));
      setFrom(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);
      if (impact) impact.textContent = '';
    }));
    // پیش‌نمایش: برای رکوردهای ثبت‌شده از «از تاریخ» تا امروز، تأخیر/زودرفتن قبل و بعد از اعمال شیفت (چیزی ذخیره نمی‌شود)
    $('#shift-impact-btn', form).addEventListener('click', async () => {
      const from = form.effectiveFrom && form.effectiveFrom.value ? form.effectiveFrom.value : localIso();
      const q = `shiftId=${encodeURIComponent(form.shiftId.value)}&effectiveFrom=${encodeURIComponent(from)}`;
      const r = await AP.attempt(() => AP.api(`/admin/users/${u.id}/shift/impact?${q}`));
      if (!r || !impact) return;
      const t = r.totals;
      if (!t.records) { impact.textContent = 'در این بازه رکورد حضوری ثبت نشده است؛ فقط از این تاریخ به بعد اعمال می‌شود.'; return; }
      impact.innerHTML = `<b>${fmt.num(t.records)}</b> روز دارای حضور؛ <b>${fmt.num(t.changedDays)}</b> روز تغییر می‌کند.<br>
        تأخیر: ${fmt.num(t.lateBefore)} ← <b>${fmt.num(t.lateAfter)}</b> دقیقه (روزهای تأخیر: ${fmt.num(t.lateDaysBefore)} ← <b>${fmt.num(t.lateDaysAfter)}</b>)
        ${t.earlyLeaveBefore !== t.earlyLeaveAfter ? `<br>زودرفتن: ${fmt.num(t.earlyLeaveBefore)} ← <b>${fmt.num(t.earlyLeaveAfter)}</b> دقیقه` : ''}
        ${t.overtimeBefore !== t.overtimeAfter ? `<br>اضافه‌کاری: ${fmt.num(t.overtimeBefore)} ← <b>${fmt.num(t.overtimeAfter)}</b> دقیقه` : ''}
        ${t.truncated ? '<br>(فقط ۴۰۰ رکورد اخیر بررسی شد)' : ''}`;
    });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const raw = form.shiftId.value;
      const before = u.shiftId == null ? '' : String(u.shiftId);
      // همان شیفت ولی «از تاریخ» دیگر (اصلاح گذشته) هم مجاز است؛ فقط وقتی شیفت و تاریخ هر دو بی‌تغییرند پیام «تغییری نکرده» می‌آید
      const fromVal = form.effectiveFrom && form.effectiveFrom.value ? form.effectiveFrom.value : localIso();
      if (raw === before && fromVal >= localIso()) { AP.toast('شیفت تغییری نکرده است.'); return; }
      const reason = await AP.askReason({ title: `تغییر شیفت «${u.fullName}»`, confirmText: 'ثبت' });
      if (reason === null) return;
      const ok = await AP.attempt(() => AP.api(`/admin/users/${u.id}/shift`, { method: 'PUT', body: { shiftId: raw === '' ? null : Number(raw), ...(form.effectiveFrom && form.effectiveFrom.value ? { effectiveFrom: form.effectiveFrom.value } : {}), reason } }), 'شیفت کارمند ذخیره شد.');
      if (ok) { AP.state.users = null; AP.refresh(); } // کش فهرست کارمندان (شیفتِ فعلی در صفحه‌ی «شیفت‌ها») باطل شود
    });
  };
})();
