// «برنامه‌ی هفته» در پنل: کارت هیرو (خلاصه‌ی وضعیت برنامه‌ی همه + خلاصه‌ی کارمند انتخاب‌شده) ← انتخاب کارمند از لیست کشویی ← همان تابلوی «روزهای هفته»ی
// پروفایل کارمند (AP.weekUi.mountBoard از views-weekly.js) با همه‌ی اکشن‌ها؛ «✏️ ویرایش برنامه‌ی روز» (plan.edit_team) برنامه‌ی همان روز را ویرایش می‌کند.
// داده: GET /admin/plan-overview (فهرست کارمندان با وضعیت برنامه؛ اسکوپ سمت سرور)، GET /admin/users/:id/week (تابلو) و GET /admin/users/:id/plan (وضعیت برنامه/قفل/اطلاع‌رسانی).
// E1: نوار «N تغییر هنوز به کارمند اطلاع داده نشده» + «📣 اطلاع به کارمند» (POST /admin/users/:id/plan/notify).
// نمایش منو/دکمه با AP.can فقط راهنمای UI است؛ کنترل واقعی (مجوز/اسکوپ/قفل/اعتبارسنجی/همزمانی) سمت سرور است.
(function () {
  'use strict';
  const AP = window.AP;
  const { $, $$, esc, icon } = AP;

  // وضعیت صفحه بین رفرش‌ها حفظ می‌شود: کارمند انتخاب‌شده و هفته.
  const ui = { userId: null, start: '' };

  const PLAN_STATUS = { submitted: ['approved', 'ثبت‌شده'], draft: ['pending', 'پیش‌نویس'], none: ['rejected', 'ثبت نشده'] };
  const LOCK_LABEL = { week_started: 'فقط‌خواندنی (هفته شروع شده)', month_closed: 'فقط‌خواندنی (ماه بسته)' };
  const GROUP_ORDER = ['none', 'draft', 'submitted']; // ثبت‌نشده‌ها اول؛ چون بیشترین نیاز به اقدام را دارند

  const fa = (n) => String(n == null ? 0 : n).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[d]);

  // ---------- توابع خالص ----------
  function addDaysIso(iso, n) {
    const d = new Date(`${iso}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  }

  function editBadge(plan, isSelf) {
    if (isSelf) return AP.badge('', 'فقط‌خواندنی (برنامه‌ی خودتان؛ از Mini App ویرایش کنید)', true);
    if (plan.editable) return AP.badge('approved', '✎ قابل ویرایش', true);
    const label = LOCK_LABEL[plan.lockReason] || 'فقط‌خواندنی (بدون مجوز ویرایش)';
    return AP.badge('', label, true);
  }

  /** شیفت مؤثر هفته: نام شیفت + ساعت اولین روز کاری؛ بدون شیفت ⇒ «بدون شیفت اختصاصی». */
  function shiftText(days) {
    const withShift = (days || []).find((d) => d.schedule && d.schedule.shift);
    if (!withShift) return 'بدون شیفت اختصاصی';
    const work = days.find((d) => d.schedule && d.schedule.shift && d.schedule.start && d.schedule.end);
    const hours = work ? ` (${work.schedule.start}–${work.schedule.end})` : '';
    return `${withShift.schedule.shift.name}${hours}`;
  }

  // ---------- کارت هیرو ----------
  function glanceGroups(ov, p) {
    const list = ov.employees || [];
    const cnt = (k) => list.filter((e) => e.planStatus === k).length;
    const low = ov.minTasks > 0 ? list.filter((e) => e.planStatus !== 'none' && e.taskCount < ov.minTasks).length : 0;
    const attention = list.filter((e) => e.needsAttention).length;
    const val = (n) => `<span class="prk-v">${fa(n)}</span>`;
    const groups = [{
      label: 'وضعیت برنامه‌ها', tone: 'blue',
      tiles: [
        { tone: 'blue', icon: 'employees', label: 'کارمند فعال', valueHtml: val(list.length) },
        { tone: 'green', icon: 'check', label: 'ثبت‌شده', valueHtml: val(cnt('submitted')), zero: !cnt('submitted') },
        { tone: 'orange', icon: 'clock', label: 'پیش‌نویس', valueHtml: val(cnt('draft')), zero: !cnt('draft') },
        { tone: 'red', icon: 'alert', label: 'ثبت نشده', valueHtml: val(cnt('none')), zero: !cnt('none') },
      ],
    }, {
      label: 'توجه', tone: 'orange', count: attention || undefined,
      tiles: [
        { tone: 'red', icon: 'alert', label: 'نیازمند توجه', valueHtml: val(attention), zero: !attention },
        { tone: 'orange', icon: 'alert', label: 'کمتر از حداقل تسک', valueHtml: val(low), hint: ov.minTasks > 0 ? `حداقل ${fa(ov.minTasks)} تسک` : '', zero: !low },
      ],
    }];
    if (p && p.summary) {
      const s = p.summary; const t = s.tasks || {};
      groups.push({
        label: `برنامه‌ی ${p.employee.fullName}`, tone: 'green',
        tiles: [
          { tone: 'blue', icon: 'check', label: 'تسک‌های برنامه', valueHtml: val(t.total || 0), zero: !t.total },
          { tone: 'green', icon: 'attendance', label: 'روز کاری', valueHtml: val(s.workingDays || 0), zero: !s.workingDays },
          { tone: 'purple', icon: 'clock', label: 'ساعت برنامه', valueHtml: val(s.plannedHours || 0), zero: !s.plannedHours },
          { tone: 'red', icon: 'alert', label: 'تسک فوری', valueHtml: val(t.urgent || 0), zero: !t.urgent },
        ],
      });
    }
    return groups;
  }

  function weekNavHtml(ov) {
    return `<div class="week-nav" role="group" aria-label="ناوبری هفته">
      <button type="button" class="btn ghost small" data-week-nav="${esc(addDaysIso(ov.weekStart, -7))}">◀ هفته‌ی قبل</button>
      <button type="button" class="btn ghost small" data-week-nav="" ${ov.isNextWeek ? 'disabled' : ''}>هفته‌ی بعد</button>
      <button type="button" class="btn ghost small" data-week-nav="${esc(addDaysIso(ov.weekStart, 7))}">هفته‌ی بعدتر ▶</button>
    </div>`;
  }

  // ---------- انتخاب کارمند (لیست کشویی) ----------
  function optionHtml(e, selectedId) {
    const mark = `${e.needsAttention ? ' ⚠' : ''}${e.isSelf ? ' (شما)' : ''}`;
    return `<option value="${esc(e.id)}"${e.id === selectedId ? ' selected' : ''}>${esc(e.fullName)} — ${esc(e.department || 'بدون دپارتمان')}${mark}</option>`;
  }

  function selectHtml(ov, selectedId) {
    const list = ov.employees || [];
    const groups = GROUP_ORDER.map((k) => {
      const items = list.filter((e) => e.planStatus === k);
      if (!items.length) return '';
      return `<optgroup label="${esc(PLAN_STATUS[k][1])} (${fa(items.length)})">${items.map((e) => optionHtml(e, selectedId)).join('')}</optgroup>`;
    }).join('');
    return `<select id="np-select" aria-label="انتخاب کارمند (${fa(list.length)} نفر)">${selectedId ? '' : '<option value="" selected disabled>یک کارمند را انتخاب کنید…</option>'}${groups}</select>`;
  }

  const emptyBox = (msg) => `<div class="card np-placeholder"><div class="empty" role="status">${icon('employees')}<strong>برنامه‌ای انتخاب نشده</strong><span>${esc(msg)}</span></div></div>`;

  function pickHtml(ov, userId, w, p) {
    const me = (ov.employees || []).find((e) => e.id === userId) || {};
    let tags = '';
    let shift = '';
    if (p && w) {
      const plan = p.plan;
      const [cls, label] = PLAN_STATUS[plan.id ? (plan.status === 'submitted' ? 'submitted' : 'draft') : 'none'];
      // نشان «قابل ویرایش» و «تنظیم‌شده توسط سرپرست» نمایش داده نمی‌شود؛ فقط وقتی برنامه قفل/فقط‌خواندنی است دلیلش دیده می‌شود (وگرنه کاربر نمی‌داند چرا نمی‌تواند ویرایش کند)
      const locked = !plan.editable || me.isSelf ? editBadge(plan, !!me.isSelf) : '';
      tags = `${me.role ? AP.badge(['admin', 'owner'].includes(me.role) ? 'purple' : me.role === 'manager' ? 'blue' : '', AP.ROLE[me.role] || me.role) : ''}
        ${AP.badge('', me.department || 'بدون دپارتمان')}
        ${AP.badge(cls, label, true)}${locked}`;
      shift = `<span class="np-shift"><span aria-hidden="true">🕒</span> شیفت مؤثر: <b>${esc(shiftText(p.days)).replace(/\((\d{1,2}:\d{2})–(\d{1,2}:\d{2})\)/, '(<bdi dir="ltr">$1–$2</bdi>)')}</b></span>`;
    }
    const avatar = userId && AP.avatar ? AP.avatar(me.fullName || '', 'lg', userId) : '';
    return `<section class="card np-pick" aria-label="انتخاب کارمند">
      <div class="np-pick-who">${avatar}<label class="np-pick-field"><span class="np-pick-cap">کارمند</span>${selectHtml(ov, userId)}</label></div>
      ${userId && p ? `<div class="np-pick-info"><div class="tags">${tags}</div>${shift}</div>
      <button type="button" class="btn ghost small np-pick-go" data-go-weekly="${esc(userId)}">وضعیت تسک‌های انجام‌شده ◀</button>` : ''}
    </section>`;
  }

  function errorHtml(e) {
    if (e.status === 403) return `<div class="card"><div class="empty" role="alert">${icon('alert')}دسترسی غیرمجاز: ${esc(e.message)}</div></div>`;
    return `<div class="card"><div class="empty" role="alert">${icon('alert')}${esc(e.message)}<div class="mt"><button type="button" class="btn ghost" id="np-retry">تلاش دوباره</button></div></div></div>`;
  }

  AP.view('nextplan', {
    skeleton: 'plan',
    perm: 'team.week_view',
    nav: { icon: 'attendance', label: 'برنامه هفته بعد', group: 'کارمندان و تردد' },
    async render(param) {
      const q = ui.start ? `?start=${encodeURIComponent(ui.start)}` : '';
      const ov = await AP.api(`/admin/plan-overview${q}`); // خطا ⇒ صفحه‌ی خطای روتر (با «تلاش دوباره»)

      const picked = param ? Number(param) : ui.userId;
      let userId = Number.isInteger(picked) && picked > 0 ? picked : null;
      // اولین ورود (کارمندی انتخاب نشده): اولین کارمندِ نیازمند توجه (وگرنه اولین نفر فهرست) باز می‌شود.
      if (!userId && !param) {
        const first = ov.employees.find((e) => e.needsAttention) || ov.employees[0];
        if (first) userId = first.id;
      }
      ui.userId = userId;

      let w = null; let p = null; let err = null;
      if (userId) {
        const wk = encodeURIComponent(ov.weekStart);
        try {
          [w, p] = await Promise.all([AP.api(`/admin/users/${userId}/week?start=${wk}`), AP.api(`/admin/users/${userId}/plan?start=${wk}`)]);
        } catch (e) { err = e; w = null; p = null; }
      }

      const canNotify = AP.can('plan.edit_team') && p && p.plan && p.plan.editable;
      const unnotified = canNotify ? p.plan.unnotifiedChanges || 0 : 0;
      const emptyPlan = p && !p.plan.id
        ? `<div id="np-empty" class="notice np-empty" role="status">برای این هفته برنامه‌ای ثبت نشده است.${p.plan.editable ? ' می‌توانید برای این کارمند تسک اضافه کنید.' : ''}</div>` : '';
      const notifyBar = unnotified
        ? `<div id="np-unnotified"><div class="notice np-unnotified" role="status">${fa(unnotified)} تغییر هنوز به کارمند اطلاع داده نشده است. <button type="button" class="btn small" id="np-notify">📣 اطلاع به کارمند</button></div></div>` : '';

      let main;
      if (!userId) main = emptyBox('برای دیدن برنامه‌ی هفته، یک کارمند را از فهرست انتخاب کنید.');
      else if (err) main = errorHtml(err);
      else main = `${emptyPlan}${notifyBar}<div id="np-board"></div>`;

      const html = `
        ${AP.glance({
          hero: {
            title: 'برنامه‌ی هفته', icon: 'attendance',
            metaHtml: `<span class="np-weekrange"><span class="np-wr-ic" aria-hidden="true">📅</span><span class="np-wr-label">هفته‌ی</span><b class="np-wr-date">${esc(ov.jalaliStart)}</b><span class="np-wr-sep">تا</span><b class="np-wr-date">${esc(ov.jalaliEnd)}</b>${ov.isNextWeek ? '<span class="np-wr-tag">هفته‌ی بعد</span>' : ''}</span>`,
            actionsHtml: `${AP.can('plans.access') ? `<button type="button" class="btn primary small" id="np-access">${icon('settings', 14)} تنظیم دسترسی</button>` : ''}${weekNavHtml(ov)}<button type="button" class="btn ghost small" data-print>${icon('download', 14)} چاپ</button>`,
          },
          groups: glanceGroups(ov, p),
        })}
        ${pickHtml(ov, userId, w, p)}
        <section class="np-main" aria-label="برنامه‌ی هفته‌ی کارمند">${main}</section>`;

      return {
        html,
        mount(page) {
          if (AP.glance && AP.glance.mount) AP.glance.mount(page);
          $$('[data-week-nav]', page).forEach((b) => b.addEventListener('click', () => {
            if (b.disabled) return;
            ui.start = b.dataset.weekNav; // '' = هفته‌ی بعد (پیش‌فرض سرور)
            AP.refresh();
          }));
          const access = $('#np-access', page);
          if (access) access.addEventListener('click', () => AP.go('planaccess'));
          const printBtn = $('[data-print]', page);
          if (printBtn) printBtn.addEventListener('click', () => window.print());

          const sel = $('#np-select', page);
          if (sel) sel.addEventListener('change', () => { if (sel.value) AP.go('nextplan', sel.value); });
          const retry = $('#np-retry', page);
          if (retry) retry.addEventListener('click', () => AP.refresh());
          const weekly = $('[data-go-weekly]', page);
          if (weekly) weekly.addEventListener('click', () => AP.go('weekly', weekly.dataset.goWeekly));

          const host = $('#np-board', page);
          if (host && w) AP.weekUi.mountBoard(host, w, { refresh: () => AP.refresh() });

          if (canNotify) {
            const guard = (e) => { if (unnotified > 0) { e.preventDefault(); e.returnValue = ''; } };
            window.addEventListener('beforeunload', guard);
            AP.onLeave = () => {
              window.removeEventListener('beforeunload', guard);
              if (unnotified > 0) AP.toast(`${fa(unnotified)} تغییر هنوز به کارمند اطلاع داده نشده است.`, true);
            };
            const nb = $('#np-notify', page);
            if (nb) {
              nb.addEventListener('click', async () => {
                try {
                  const res = await AP.api(`/admin/users/${userId}/plan/notify`, { method: 'POST', body: { weekStart: p.weekStart } });
                  AP.toast(res.notified === false ? 'اعلان پیش‌تر ارسال شده بود.' : 'اعلان برای کارمند ارسال شد.');
                  AP.onLeave = null; window.removeEventListener('beforeunload', guard);
                  AP.refresh();
                } catch (e) {
                  AP.toast(e.message, true);
                  if (e.data && e.data.code === 'NOTHING_TO_NOTIFY') AP.refresh();
                }
              });
            }
          }
        },
      };
    },
  });

  AP.nextPlan = { addDaysIso, shiftText, glanceGroups, ui };
})();
