// M2 («وضعیت من»): صفحه‌ی وضعیت «خودِ» کاربر برای همه‌ی نقش‌ها — از API فقط‌خواندنیِ M1 (`GET /admin/me/week`).
// M3: تیک‌زدن تسک‌های امروز از داخل همین صفحه (انجام شد / ناقص / انجام نشد + علت، برداشتن تیک، توضیح انجام، گزارش دیرهنگام) از
//   `/admin/me/tasks/*` که همان منطق Mini App (taskReportService) را صدا می‌زند. تسک سیستمی/واجب فقط‌خواندنی است.
// تسک فوریِ خودِ کاربر: وقتی تنظیم selfUrgentEnabled روشن است (GET /admin/me/urgent/config)، روی کارت «امروز» و کارت هر روزِ کاریِ امروز/آینده دکمه‌ی «⚡ تسک فوری» هست
//   و دکمه‌ی سربرگ برای هر تاریخ تا ۶۰ روز بعد؛ ویرایش/حذف فقط برای فوریِ خودش و بدون پاسخ (`/admin/me/urgent/*`؛ همه‌ی قوانین سمت سرور).
// هویت فقط از نشست است؛ این صفحه هیچ شناسه‌ی کاربری به API نمی‌فرستد.
// قطعه‌های مشترک (KPI، کارت روز، نشان برنامه) از views-weekly.js می‌آیند (AP.weekUi) تا ظاهر هر دو صفحه یکی بماند.
//   بالا: KPI هفته ← «امروز» + «برنامه‌ی هفته‌ی بعد» ← شبکه‌ی ۷ روزه‌ی هفته (جاری یا قبل با ناوبری).
// لودینگ: skeleton روتر؛ خطا: صفحه‌ی خطای روتر با «تلاش دوباره»؛ «وضعیت برنامه‌ی هفته‌ی بعد» و فهرست تسک‌ها اگر نیامد، صفحه را خراب نمی‌کنند.
// بعد از هر ثبت/واگرد، فقط محتوای `#ms-live` (KPI، امروز، شبکه‌ی هفته) از سرور دوباره ساخته می‌شود (بدون رفرش کامل صفحه).
(function () {
  'use strict';
  const AP = window.AP;
  const { $, $$, esc, fmt, icon } = AP;

  // وضعیت صفحه بین رفرش‌ها حفظ می‌شود (مثل ui در views-weekly.js): هفته‌ی نمایش‌داده‌شده ('' = جاری) و روزِ گزارش دیرهنگام ('' = امروز)
  const ui = { start: '', taskDate: '' };
  const MAX_REASON = 300; const MAX_NOTE = 500;
  const MSG = { done: 'تسک انجام‌شده ثبت شد.', answer: 'وضعیت تسک ثبت شد.', undo: 'تیک برداشته شد.', note: 'توضیح ذخیره شد.' };
  const ANSWER_BUTTONS = [['done', 'انجام شد', 'success'], ['partial', 'ناقص', 'ghost'], ['not_done', 'انجام نشد', 'danger']];

  // ---------- توابع خالص ----------
  /** وضعیت «امروز» از روی روز هفته: [کلاس نشان، متن]. */
  function todayStatus(d) {
    if (!d) return ['', '—'];
    if (d.kind === 'leave') return ['leave', 'مرخصی'];
    if (d.kind === 'mission') return ['mission', 'مأموریت'];
    if (d.kind === 'holiday') return ['holiday', 'تعطیل'];
    if (d.kind === 'off') return ['', 'غیرکاری'];
    const att = d.attendance;
    if (att && att.hasCheckIn) return att.isOpen ? ['approved', 'حاضر'] : ['', 'خروج ثبت شده'];
    return ['pending', 'هنوز ورود نزده'];
  }

  /** عنوان هفته‌ی نمایش‌داده‌شده نسبت به هفته‌ی جاری. */
  function weekTitle(sel, cur) {
    if (sel.week.start === cur.week.start) return 'این هفته';
    if (sel.week.start === cur.week.prevWeekStart) return 'هفته‌ی قبل';
    if (sel.week.start === cur.week.nextWeekStart) return 'هفته‌ی بعد';
    return 'هفته‌ی انتخاب‌شده';
  }

  /** بدنه‌ی POST /admin/me/tasks/answer؛ فقط فیلدهای مجاز (هیچ شناسه‌ی کاربر). علت فقط برای ناقص/انجام‌نشده می‌رود. */
  function answerBody(taskId, status, date, extra) {
    const body = { taskId: Number(taskId), status, date };
    if (status !== 'done') {
      body.reasonCode = (extra && extra.reasonCode) || '';
      const text = ((extra && extra.reasonText) || '').trim();
      if (text) body.reasonText = text;
    }
    return body;
  }

  /** اعتبارسنجی سمت کلاینتِ فرم علت (سرور دوباره چک می‌کند): متن خطا یا ''. */
  function reasonError(code, text) {
    if (!code) return 'علت را انتخاب کنید.';
    const t = String(text || '').trim();
    if (t.length > MAX_REASON) return `توضیح حداکثر ${fmt.num(MAX_REASON)} نویسه است.`;
    if (code === 'other' && t.length < 5) return 'برای علت «سایر» حداقل ۵ نویسه توضیح بنویسید.';
    return '';
  }

  // ---------- HTML ----------
  const row = (label, valueHtml) => `<div class="ms-row"><dt>${esc(label)}</dt><dd>${valueHtml}</dd></div>`;
  const emptyBox = (msg) => `<div class="card"><div class="empty" role="status">${icon('alert')}${esc(msg)}</div></div>`;

  // «۳۵ ساعت و ۲۶ دقیقه» → عدد درشت + واحد ریز، در یک خط (شکستن عدد بین دو خط ارتفاع کاشی‌ها را ناهماهنگ می‌کرد)
  function minHtml(m) {
    if (m == null || Number.isNaN(m)) return '—';
    const abs = Math.abs(Math.round(m)); const h = Math.floor(abs / 60); const r = abs % 60;
    const part = (n, u) => `<span class="tv">${fmt.num(n)}</span><span class="tu">${u}</span>`;
    if (!h) return part(r, 'دقیقه');
    return r ? `${part(h, 'ساعت')} ${part(r, 'دقیقه')}` : part(h, 'ساعت');
  }

  // کاشی‌های «یک‌نگاه» بالای صفحه (داخل کارت هیرو)
  function kpiGroups(r) {
    const a = r.summary.attendance; const t = r.summary.tasks;
    return [{
      label: 'این هفته', tone: a.lateDays ? 'orange' : 'green',
      tiles: [
        { tone: 'green', icon: 'check', label: 'تسک‌ها', valueHtml: `<span class="prk-v">${t.completionPercent == null ? '—' : `${fmt.num(t.completionPercent)}٪`}</span>`, hint: `${fmt.num(t.total)} تسک سررسیدشده`, zero: !t.total },
        { tone: 'blue', icon: 'clock', label: 'ساعت مفید', valueHtml: AP.glanceDur(a.usefulMinutes), hint: a.expectedMinutes ? `از ${AP.glanceDurText(a.expectedMinutes)}${a.usefulPercent == null ? '' : ` (${fmt.num(a.usefulPercent)}٪)`}` : '' },
        { tone: 'orange', icon: 'alert', label: 'تأخیر', valueHtml: `<span class="prk-v">${fmt.num(a.lateDays)}</span><span class="prk-u">روز</span>`, zero: !a.lateDays },
        { tone: 'purple', icon: 'clock', label: 'اضافه‌کاری', valueHtml: AP.glanceDur(a.overtimeMinutes), zero: !a.overtimeMinutes },
      ],
    }];
  }
  // کارت‌های درآمد/پورسانت (اگر باشند) زیر کارت یک‌نگاه می‌نشینند
  const moneyRow = (x) => (x ? `<div class="ms-money">${x}</div>` : '');
  // فقط‌خواندنی (فالبک وقتی فهرست تعاملی نیامد، و نمایش تسک واجب)
  function taskLine(t) {
    const [cls, label] = AP.weekUi.TASK_STATUS[t.status] || ['', t.status];
    const mandatory = t.isSystem && t.systemKey === 'review_team_reports';
    return `<li class="ms-task"><span class="ms-task-title">${mandatory ? `${AP.badge('blue', '🔒 واجب', true)} ` : ''}${t.isUrgent ? `${AP.urgentBadge(t)} ` : ''}${esc(t.title)}</span>${AP.badge(cls, label)}</li>`;
  }

  // تسک بی‌پاسخ: سه دکمه (سیستمی/واجب ⇒ بدون دکمه)
  function pendingTask(t) {
    const badges = [
      t.isSystem ? AP.badge('blue', '🔒 واجب', true) : '',
      t.isUrgent ? AP.urgentBadge(t) : '',
      t.optional ? AP.badge('', 'اختیاری') : '',
      t.rescheduledFrom ? AP.badge('', `↪ از ${fmt.date(t.rescheduledFrom)}`) : '',
    ].filter(Boolean).join(' ');
    const actions = t.isSystem
      ? '<div class="ms-task-sub muted">فقط‌خواندنی؛ وضعیت این تسک از پنل قابل تغییر نیست.</div>'
      : `<div class="ms-task-actions" role="group" aria-label="${esc(`وضعیت «${t.title}»`)}">${ANSWER_BUTTONS.map(([s, l, c]) => `<button type="button" class="btn ${c} small" data-act="answer" data-status="${s}" data-task="${esc(t.id)}">${esc(l)}</button>`).join('')}</div>`;
    return `<li class="ms-task ms-task-edit" data-task="${esc(t.id)}"><span class="ms-task-title">${badges ? `${badges} ` : ''}${esc(t.title)}</span>${actions}</li>`;
  }

  // تسک پاسخ‌داده‌شده: وضعیت + علت/توضیح + «برداشتن تیک» و «توضیح» (سیستمی ⇒ فقط‌خواندنی)
  function answeredTask(a) {
    const [cls, label] = AP.weekUi.TASK_STATUS[a.status] || ['', a.status];
    const reasons = AP.weekUi.REASONS || {};
    const reason = a.reasonText || (a.reasonCode ? reasons[a.reasonCode] || a.reasonCode : '');
    const readOnly = !!a.isSystem || a.canUndo === false;
    const chips = [
      a.isSystem ? AP.badge('blue', '🔒 واجب', true) : '',
      a.isUrgent ? AP.urgentBadge(a) : '',
      a.answeredLate ? AP.badge('orange', 'پاسخ دیرهنگام') : '',
      a.status === 'done' && a.startTime && a.endTime ? AP.badge('blue', `🕒 ${a.startTime}–${a.endTime}`, true) : (a.outOfPlan ? AP.badge('', 'خارج از برنامه') : ''),
      a.rescheduleTo && !a.dropped ? AP.badge('', `منتقل به ${fmt.date(a.rescheduleTo)}`) : '',
      a.dropped ? AP.badge('', 'کنارگذاشته‌شده') : '',
    ].filter(Boolean).join(' ');
    const subs = [reason ? `علت: ${esc(reason)}` : '', a.note ? `توضیح انجام: ${esc(a.note)}` : ''].filter(Boolean).join(' · ');
    const btns = readOnly ? '' : `<div class="ms-task-actions">
      <button type="button" class="btn ghost small" data-act="undo" data-task="${esc(a.taskId)}">برداشتن تیک</button>
      ${a.status === 'done' ? `<button type="button" class="btn ghost small" data-act="note" data-task="${esc(a.taskId)}">${a.note || a.startTime ? 'ویرایش ساعت/توضیح' : 'افزودن ساعت/توضیح'}</button>` : ''}</div>`;
    return `<li class="ms-task ms-task-edit" data-task="${esc(a.taskId)}"><span class="ms-task-title">${chips ? `${chips} ` : ''}${esc(a.title)}</span>${AP.badge(cls, label)}${subs ? `<div class="ms-task-sub muted">${subs}</div>` : ''}${btns}</li>`;
  }

  function progressBar(p) {
    if (!p || !p.total) return '';
    const pct = p.percent == null ? 0 : p.percent;
    return `<div class="hbar"><div class="hbar-top"><span>پیشرفت</span><span>${fmt.num(p.done)} از ${fmt.num(p.total)}${p.percent == null ? '' : ` (${fmt.num(p.percent)}٪)`}</span></div>
      <div class="hbar-track"><div class="hbar-fill" data-progress="${pct}"></div></div></div>`;
  }

  // گزارش‌های دیرهنگام: روزهای قبلی که هنوز پاسخ می‌پذیرند (امروزِ دیرهنگام در همان فهرست اصلی است)
  function backfillBlock(daily, backfill) {
    const lateMode = !!(daily && daily.ok && daily.date !== daily.today);
    const days = backfill && Array.isArray(backfill.days) ? backfill.days.filter((d) => !daily || !daily.ok || (d.date !== daily.today && d.date !== daily.date)) : [];
    if (!lateMode && !days.length) return '';
    const back = lateMode ? '<div class="ms-actions"><button type="button" class="btn ghost small" data-act="late-back">بازگشت به امروز</button></div>' : '';
    const list = days.length ? `<ul class="plain ms-tasks" aria-label="گزارش‌های دیرهنگام">${days.map((d) => `<li class="ms-task"><span class="ms-task-title">${esc(fmt.date(d.date))} · ${fmt.num(d.pendingCount)} تسک بدون پاسخ<span class="muted ms-task-sub">${esc((d.titles || []).join('، '))}</span></span><button type="button" class="btn ghost small" data-act="late-day" data-date="${esc(d.date)}">تکمیل گزارش</button></li>`).join('')}</ul>` : '';
    return `<h4 class="ms-sub">گزارش دیرهنگام</h4>${back}${list}`;
  }

  function tasksBlock(cur, today, daily, backfill) {
    if (!daily || !daily.ok) { // فهرست تعاملی نیامد ⇒ نمایش فقط‌خواندنی از هفته
      const tasks = (today && today.tasks) || [];
      const msg = daily && daily.error ? `<div class="muted ms-note" role="status">${esc(`ثبت وضعیت تسک‌ها اکنون در دسترس نیست: ${daily.error}`)}</div>` : '';
      return `${msg}${tasks.length ? `<ul class="plain ms-tasks" aria-label="تسک‌های امروز">${tasks.map(taskLine).join('')}</ul>` : '<div class="muted ms-note" role="status">برای امروز تسکی ثبت نشده است.</div>'}`;
    }
    const lateMode = daily.date !== daily.today;
    const head = lateMode ? `تسک‌های ${fmt.date(daily.date)} (گزارش دیرهنگام)` : 'تسک‌های امروز';
    const notes = [
      daily.late ? `<div class="muted ms-note" role="status">${AP.badge('orange', 'دیرهنگام')} پاسخ‌های این روز با برچسب «پاسخ دیرهنگام» ثبت می‌شوند.</div>` : '',
      daily.fullDayOff ? '<div class="muted ms-note" role="status">این روز مرخصی/مأموریت تمام‌روز است؛ گزارش تسک لازم نیست.</div>' : '',
    ].join('');
    const pending = daily.tasks || []; const answered = daily.answered || [];
    const empty = !pending.length && !answered.length && !daily.fullDayOff ? `<div class="muted ms-note" role="status">${lateMode ? 'برای این روز تسکی نیست.' : 'برای امروز تسکی ثبت نشده است.'}</div>` : '';
    return `<h4 class="ms-sub">${esc(head)}</h4>${notes}${progressBar(daily.progress)}
      ${pending.length ? `<ul class="plain ms-tasks" aria-label="${esc(head)}">${pending.map(pendingTask).join('')}</ul>` : ''}
      ${answered.length ? `<h4 class="ms-sub">پاسخ‌داده‌شده</h4><ul class="plain ms-tasks" aria-label="تسک‌های پاسخ‌داده‌شده">${answered.map(answeredTask).join('')}</ul>` : ''}
      ${empty}`;
  }

  // دکمه‌های بالای فهرست امروز: «⚡ تسک فوری» (اگر فعال) و «➕ کار انجام‌شده‌ی خارج از برنامه» (قبل از ثبت خروج)
  function todayActions(d, daily, urgentCfg) {
    if (!d.schedule.isWorkingDay) return '';
    const btns = [
      urgentCfg && urgentCfg.enabled ? `<button type="button" class="btn ghost small" data-act="su-add" data-date="${esc(d.date)}">⚡ تسک فوری برای امروز</button>` : '',
      daily && daily.ok && !daily.fullDayOff ? '<button type="button" class="btn ghost small" data-act="mt-extra">➕ کار انجام‌شده‌ی خارج از برنامه</button>' : '',
    ].filter(Boolean).join('');
    return btns ? `<div class="ms-actions">${btns}</div>` : '';
  }

  function todayCard(cur, daily, backfill, urgentCfg) {
    const d = cur.days.find((x) => x.isToday);
    if (!d) return emptyBox('اطلاعات امروز در دسترس نیست.');
    const [cls, label] = todayStatus(d);
    const att = d.attendance; const hasIn = !!(att && att.hasCheckIn);
    const rows = [row('وضعیت', AP.badge(cls, label, true))];
    if (d.schedule.isWorkingDay) {
      const planned = d.schedule.start && d.schedule.end
        ? `<bdi>${esc(d.schedule.start)}–${esc(d.schedule.end)}</bdi>${d.schedule.plannedMinutes ? ` <span class="muted">(${esc(fmt.min(d.schedule.plannedMinutes))})</span>` : ''}` : '—';
      rows.push(row('برنامه‌ی امروز', planned));
      rows.push(row('ورود', hasIn ? esc(fmt.clock(att.checkIn)) : 'ثبت نشده'));
      rows.push(row('خروج', hasIn && att.checkOut ? esc(fmt.clock(att.checkOut)) : (hasIn ? 'هنوز خارج نشده' : '—')));
      rows.push(row('ساعت مفید تا الان', hasIn && att.effectiveMinutes != null ? esc(fmt.min(att.effectiveMinutes)) : '—'));
      const chips = [
        hasIn && att.lateMinutes > 0 ? AP.badge('late', `تأخیر ${fmt.min(att.lateMinutes)}`) : '',
        hasIn && att.earlyLeaveMinutes > 0 ? AP.badge('red', `زودتر رفتن ${fmt.min(att.earlyLeaveMinutes)}`) : '',
        hasIn && att.overtimeMinutes > 0 ? AP.badge('blue', `اضافه‌کاری ${fmt.min(att.overtimeMinutes)}`) : '',
      ].filter(Boolean).join('');
      if (chips) rows.push(row('تأخیر / اضافه‌کاری', `<span class="ms-chips">${chips}</span>`));
    } else if (d.holidayTitle) rows.push(row('مناسبت', esc(d.holidayTitle)));
    return `<section class="card card--primary ms-today" aria-labelledby="ms-today-h">
      <h3 id="ms-today-h" tabindex="-1">امروز · ${esc(fmt.date(d.date))}</h3>
      <dl class="ms-rows">${rows.join('')}</dl>
      ${todayActions(d, daily, urgentCfg)}
      ${tasksBlock(cur, d, daily, backfill)}
      ${backfillBlock(daily, backfill)}
    </section>`;
  }

  function nextPlanCard(cur, next) {
    const range = `${esc(cur.week.nextWeekStart ? fmt.dateLong(cur.week.nextWeekStart) : '')}`;
    const body = next
      ? row('وضعیت', AP.weekUi.planBadge(next.plan)) + row('تعداد تسک‌های ثبت‌شده', next.days && next.plan ? fmt.num(next.days.reduce((n, x) => n + (x.tasks || []).length, 0)) : '—')
      : '';
    const link = AP.can('team.week_view') ? `<div class="ms-actions"><button type="button" class="btn ghost small" data-go="nextplan">📓 باز کردن دفترچه‌ی برنامه‌ی هفته بعد</button></div>` : '';
    return `<section class="card ms-next" aria-labelledby="ms-next-h">
      <h3 id="ms-next-h">برنامه‌ی هفته‌ی بعد</h3>
      <div class="muted ms-note">از ${range}</div>
      ${next ? `<dl class="ms-rows">${body}</dl>` : '<div class="muted ms-note" role="status">وضعیت برنامه‌ی هفته‌ی بعد در دسترس نیست.</div>'}
      ${link}
    </section>`;
  }

  // «هفته در یک نگاه»: زیر کارت «برنامه‌ی هفته‌ی بعد» می‌نشیند تا ستون کنارِ کارت «امروز» خالی نماند (حلقه‌ی تکمیل تسک‌ها + شمارش + ۷ روز هفته)
  function weekGlance(sel) {
    const t = (sel.summary && sel.summary.tasks) || {};
    const pct = t.completionPercent == null ? 0 : Math.max(0, Math.min(100, Number(t.completionPercent)));
    const C = 270.18; const dash = Math.round((pct / 100) * C * 10) / 10; // محیط دایره‌ی r=43
    const dayInfo = (x) => {
      const list = (x.tasks || []).filter((k) => !k.isSystem && !k.outOfPlan && !k.dropped);
      if (!list.length) return { state: 'none', step: 0 };
      const done = list.filter((k) => k.status === 'done').length;
      const part = list.filter((k) => k.status === 'partial').length;
      const step = Math.max(1, Math.round(((done + part * 0.5) / list.length) * 10));
      if (done === list.length) return { state: 'ok', step: 10 };
      if (done || part) return { state: 'part', step };
      return { state: x.isToday ? 'now' : 'bad', step: 1 };
    };
    const wd = (x) => { const JU = window.Jalali; return JU && JU.weekdayName && x.date ? JU.weekdayName(x.date) : ''; };
    const days = (sel.days || []).map((x) => { const inf = dayInfo(x); return `<li class="gl-day ${inf.state}${x.isToday ? ' today' : ''}" title="${esc(wd(x))}"><span class="gl-bar-wrap"><i class="gl-bar h${inf.step}"></i></span><span class="gl-wd">${esc(wd(x).charAt(0))}</span></li>`; }).join('');
    const chip = (cls, n, label) => `<span class="gl-chip ${cls}"><b>${fmt.num(n || 0)}</b>${label}</span>`;
    return `<section class="card ms-glance" aria-label="هفته در یک نگاه">
      <h3>هفته در یک نگاه</h3>
      <div class="gl-main">
        <div class="gl-ring-box"><svg class="gl-ring" viewBox="0 0 100 100" role="img" aria-label="تکمیل تسک‌ها ${t.completionPercent == null ? 'نامشخص' : fmt.num(pct) + ' درصد'}"><defs><linearGradient id="glg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" class="gl-g1"/><stop offset="1" class="gl-g2"/></linearGradient></defs><circle class="gl-ring-bg" cx="50" cy="50" r="43"/><circle class="gl-ring-fg" cx="50" cy="50" r="43" stroke="url(#glg)" stroke-dasharray="${dash} ${C}" transform="rotate(-90 50 50)"/></svg><div class="gl-ring-txt" aria-hidden="true"><b>${t.completionPercent == null ? '—' : fmt.num(pct) + '٪'}</b><small>تکمیل</small></div></div>
        <div class="gl-chips">${chip('ok', t.done, 'انجام‌شده')}${chip('part', t.partial, 'ناقص')}${chip('bad', t.notDone, 'انجام‌نشده')}${chip('wait', t.noAnswer, 'بی‌پاسخ')}</div>
      </div>
      <ul class="gl-days" aria-label="پیشرفت تسک‌ها در روزهای هفته">${days}</ul>
      <p class="gl-note">${t.total ? `${fmt.num(t.total)} تسکِ سررسیدشده در این هفته` : 'هنوز تسکی در این هفته سررسید نشده است'}</p>
    </section>`;
  }

  function weekNav(sel, cur) {
    return `<div class="week-nav" role="group" aria-label="ناوبری هفته">
      <button type="button" class="btn ghost small" data-week-nav="${esc(sel.week.prevWeekStart)}">◀ هفته‌ی قبل</button>
      <button type="button" class="btn ghost small" data-week-nav="${esc(cur.week.today)}" ${sel.week.isCurrentWeek ? 'disabled' : ''}>هفته‌ی جاری</button>
      <button type="button" class="btn ghost small" data-week-nav="${esc(sel.week.nextWeekStart)}">هفته‌ی بعد ▶</button>
    </div>`;
  }

  function weekExports(sel) {
    if (typeof AP.exportBar !== 'function') return '';
    return AP.exportBar({ path: '/api/admin/me/week/export', params: { start: sel.week.start }, formats: [['xlsx', 'Excel'], ['csv', 'CSV'], ['txt', 'متن']], print: false })
      + '<button type="button" class="btn ghost small" data-copy-week aria-label="کپی متن برنامه‌ی هفتگی">کپی متن</button>';
  }

  // ---------- داده ----------
  const tasksUrl = (path, q) => `/admin/me/tasks/${path}${q ? `?${q}` : ''}`;

  async function loadAll() {
    const enc = encodeURIComponent;
    const cur = await AP.api('/admin/me/week');
    const loadDaily = (date) => AP.api(tasksUrl('today', date ? `date=${enc(date)}` : '')).catch((err) => ({ ok: false, error: err.message }));
    const [sel, next, daily0, backfill, urgentCfg, earnings, commission] = await Promise.all([
      ui.start && ui.start !== cur.week.start ? AP.api(`/admin/me/week?start=${enc(ui.start)}`) : Promise.resolve(cur),
      AP.api(`/admin/me/week?start=${enc(cur.week.nextWeekStart)}`).catch(() => null), // غیرحیاتی: فقط نشان وضعیت برنامه
      loadDaily(ui.taskDate),
      AP.api(tasksUrl('backfill')).catch(() => null), // غیرحیاتی: بنر گزارش دیرهنگام
      AP.api('/admin/me/urgent/config').catch(() => null), // غیرحیاتی: نبودنش فقط دکمه‌های «تسک فوری» را مخفی می‌کند
      AP.api('/admin/me/earnings').then((r) => (r && r.earnings) || null).catch(() => null), // غیرحیاتی: null ⇒ کارت نمایش داده نمی‌شود
      AP.api('/admin/me/commission').then((r) => (r && r.commission) || null).catch(() => null), // غیرحیاتی: null ⇒ کارت پورسانت نمایش داده نمی‌شود
    ]);
    let daily = daily0;
    if (ui.taskDate && !(daily && daily.ok)) { ui.taskDate = ''; daily = await loadDaily(''); } // مهلت روزِ گذشته تمام شده ⇒ برگرد به امروز
    const data = { cur, sel, next, daily, backfill, urgentCfg, earnings, commission };
    return ownerDemoPlan(data);
  }

  // نمونه‌ی برنامه‌ی هفتگی برای «مالک» (مالک برنامه‌ی هفتگی ندارد؛ فقط برای دیدنِ ظاهر صفحه). فقط وقتی هفته‌ی جاری بدون هیچ تسک و بدون برنامه است
  // و فقط روی نمایش: داده‌ی واقعی تغییر نمی‌کند و چیزی ذخیره نمی‌شود. هفته‌های دیگر دست‌نخورده می‌مانند.
  const DEMO_TITLES = ['پیگیری مشتریان جدید', 'تهیه‌ی گزارش هفتگی', 'هماهنگی با تأمین‌کننده', 'پاسخ به پیام‌های سفارش', 'جلسه‌ی هماهنگی تیم'];
  function demoTask(id, title, status, plannedDate) {
    return { taskId: id, title, description: null, priority: id % 3 === 0 ? 'high' : 'normal', isUrgent: false, urgentNote: null, scheduledStartTime: null, urgentDeadlineTime: null, assignedBy: null, isSystem: false, systemKey: null, outOfPlan: false, carriedFrom: null, assignedByUserId: null, managerLocked: false, plannedDate, selfAssigned: false, source: 'planned', status, reasonCode: null, reasonText: null, rescheduleTo: null, dropped: false, answeredLate: false, answeredAt: null, note: null };
  }
  function ownerDemoPlan(data) {
    const { cur, sel } = data;
    const owner = !!(AP.isOwnerMe && AP.isOwnerMe());
    const empty = cur && cur.days && !cur.days.some((x) => (x.tasks || []).length) && !(cur.plan && cur.plan.id);
    if (!owner || !empty || sel !== cur) return data;
    const demo = JSON.parse(JSON.stringify(cur));
    const pastCycle = ['done', 'done', 'partial', 'done', 'not_done'];
    let id = 9000; let k = 0;
    const cnt = { total: 0, done: 0, partial: 0, notDone: 0, noAnswer: 0 };
    demo.days.forEach((d, di) => {
      if (!d.schedule || !d.schedule.isWorkingDay) return;
      const n = 2 + (di % 2);
      d.tasks = [];
      for (let i = 0; i < n; i += 1) {
        const status = d.isFuture ? 'no_answer' : d.isToday ? (i === 0 ? 'done' : 'no_answer') : pastCycle[k++ % pastCycle.length];
        d.tasks.push(demoTask(id++, DEMO_TITLES[(di + i) % DEMO_TITLES.length], status, d.date));
        if (!d.isFuture) { cnt.total += 1; if (status === 'done') cnt.done += 1; else if (status === 'partial') cnt.partial += 1; else if (status === 'not_done') cnt.notDone += 1; else cnt.noAnswer += 1; }
      }
    });
    demo.plan = { id: 0, status: 'submitted', submittedAt: null, supervisorSeenAt: null, supervisorComment: null };
    demo.summary.tasks = { ...demo.summary.tasks, ...cnt, completionPercent: cnt.total ? Math.round(((cnt.done + 0.5 * cnt.partial) / cnt.total) * 100) : null };
    let next = data.next;
    if (next && next.days && next.days.length) {
      next = JSON.parse(JSON.stringify(next));
      next.plan = { id: 0, status: 'submitted', submittedAt: null, supervisorSeenAt: null, supervisorComment: null };
      next.days.forEach((d, di) => { if (d.schedule && d.schedule.isWorkingDay && di < 4) d.tasks = [demoTask(9500 + di, DEMO_TITLES[di % DEMO_TITLES.length], 'no_answer', d.date)]; });
    }
    return { ...data, cur: demo, sel: demo, next, demoPlan: true };
  }

  // Phase 20: کارت «کارکرد این ماه» (null ⇒ اصلاً رندر نمی‌شود). مبلغ با count-up کوتاه فقط بار اول؛ با prefers-reduced-motion بدون انیمیشن.
  function earningsCard(e, live) {
    if (!e) return '';
    const amount = Math.max(0, Number(e.amountToman) || 0);
    const useful = Math.max(0, Number(e.usefulMinutes) || 0);
    return `<section class="card earn-card" id="ms-earnings" aria-labelledby="ms-earn-h"${live ? ' data-live="1"' : ''} data-useful="${useful}">
      <div class="earn-head"><h3 id="ms-earn-h">💰 کارکرد این ماه</h3>${e.demo ? '<span class="cm-demo">نمونه</span>' : ''}${live ? '<span class="earn-live" id="ms-earn-live" aria-hidden="true"><i></i>زنده</span>' : ''}</div>
      <p class="earn-intro">تا امروز در ${esc(e.monthLabel)} کار کرده‌ای</p>
      <p class="earn-amount" id="ms-earn-row"><span id="ms-earn-amount" data-amount="${amount}">${fmt.num(amount)}</span><small>تومان</small><span class="earn-spark" aria-hidden="true">✨</span></p>
      <div class="earn-foot">
        <span class="earn-useful"><span class="earn-chip" id="ms-earn-useful">${fmt.min(useful)} ساعت مفید</span></span>
        <span class="earn-note"><span aria-hidden="true">ⓘ</span> تخمینی؛ حقوق نهایی بر اساس تایید حسابداری است</span>
      </div>
    </section>`;
  }
  function animateEarnings(root) {
    stopEarningsLive();
    const el = $('#ms-earn-amount', root);
    if (!el) return;
    const amount = Number(el.dataset.amount) || 0;
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!ui.earningsShown) {
      ui.earningsShown = true;
      if (!(reduce || !window.requestAnimationFrame || amount === 0)) {
        const t0 = performance.now();
        const tick = (now) => {
          const p = Math.min(1, (now - t0) / 800);
          el.textContent = fmt.num(Math.round(amount * p));
          if (p < 1 && el.isConnected) requestAnimationFrame(tick); else el.textContent = fmt.num(amount);
        };
        requestAnimationFrame(tick);
      }
    }
    startEarningsLive(root, el, amount, reduce);
  }

  function stopEarningsLive() {
    if (ui.earnTimer) { clearInterval(ui.earnTimer); ui.earnTimer = null; }
    if (ui.earnFrame) { cancelAnimationFrame(ui.earnFrame); ui.earnFrame = null; }
  }

  // تیک زنده‌ی کارت حقوق: وقتی کاربر امروز وارد شده و هنوز خارج نشده، با هر دقیقه‌ی تمام‌شده مبلغ بالا می‌رود (نرخ = مبلغ ÷ دقیقه‌ی مفید؛ فیلد جدیدی از API نمی‌آید).
  // اطلاعات استراحتِ بدون حقوق در این صفحه نیست؛ با رفرش بعدی مقدار با سرور هم‌گام می‌شود.
  function startEarningsLive(root, el, amount, reduce) {
    const card = $('#ms-earnings', root);
    const useful = card ? Number(card.dataset.useful) || 0 : 0;
    if (!card || card.dataset.live !== '1' || useful <= 0 || amount <= 0) return;
    const perMinute = amount / useful;
    const fetchedAt = Date.now();
    const row = $('#ms-earn-row', root);
    const usefulEl = $('#ms-earn-useful', root);
    let applied = 0; let shown = amount;
    const animateTo = (target) => {
      if (ui.earnFrame) cancelAnimationFrame(ui.earnFrame);
      const from = shown; shown = target;
      if (reduce || !window.requestAnimationFrame) { el.textContent = fmt.num(target); return; }
      const t0 = performance.now();
      const step = (now) => {
        const p = Math.min(1, (now - t0) / 900);
        el.textContent = fmt.num(Math.round(from + (target - from) * (1 - Math.pow(1 - p, 3))));
        ui.earnFrame = p < 1 ? requestAnimationFrame(step) : null;
      };
      ui.earnFrame = requestAnimationFrame(step);
    };
    ui.earnTimer = setInterval(() => {
      if (!el.isConnected) { stopEarningsLive(); return; }
      const minutes = Math.floor((Date.now() - fetchedAt) / 60000);
      if (minutes <= applied) return;
      applied = minutes;
      const target = Math.round(amount + perMinute * applied);
      const delta = target - shown;
      animateTo(target);
      if (!reduce && row && delta > 0) {
        const chip = document.createElement('span');
        chip.className = 'earn-gain'; chip.dir = 'ltr'; chip.setAttribute('aria-hidden', 'true'); chip.textContent = `+${fmt.num(delta)}`;
        row.appendChild(chip); setTimeout(() => chip.remove(), 1800);
      }
      if (usefulEl) usefulEl.textContent = `${fmt.min(useful + applied)} ساعت مفید`;
    }, 1000);
  }


  // ───────── «روزهای هفته»ی وضعیت من: ۷ کارت (۴ بالا + ۳ پایین) با سه دکمه‌ی فیلتر ─────────
  // فیلتر: روتین / روزانه / فوری (چندانتخابی؛ پیش‌فرض فقط «روزانه»). ترتیب نمایش همیشه روتین ← روزانه ← فوری است.
  // دورکاری و تسک واجب (سیستمی) زیرمجموعه‌ی «روزانه» حساب می‌شوند. حالتِ انتخاب بین بازسازی‌های ناحیه‌ی زنده حفظ می‌شود.
  const BOARD_CATS = [
    { key: 'routine', icon: '🔁', label: 'روتین' },
    { key: 'daily', icon: '📌', label: 'روزانه' },
    { key: 'urgent', icon: '⚡', label: 'فوری' },
  ];
  const boardOn = new Set(['daily']);
  const catOf = (t) => { const k = AP.weekUi.taskKind(t); return k === 'routine' ? 'routine' : (k === 'urgent' ? 'urgent' : 'daily'); };

  // وضعیتِ تسک با ایموجی: ✅ انجام شد، ❌ انجام نشد؛ ناقص 🟡؛ هنوز بی‌پاسخِ امروز/آینده ⏳ (روزِ گذشته‌ی بی‌پاسخ = ❌)
  function boardMark(t, d) {
    const past = !d.isToday && !d.isFuture;
    if (t.status === 'done') return ['✅', 'is-done', 'انجام شد'];
    if (t.status === 'partial') return ['🟡', 'is-partial', 'ناقص'];
    if (t.status === 'not_done') return ['❌', 'is-not-done', 'انجام نشد'];
    return past ? ['❌', 'is-not-done', 'بدون پاسخ'] : ['⏳', 'is-pending', 'در انتظار'];
  }

  function boardTask(t, d, opts) {
    const [emo, cls, label] = boardMark(t, d);
    const reason = t.reasonText || (t.reasonCode ? ((AP.weekUi.REASONS || {})[t.reasonCode] || t.reasonCode) : '');
    const sub = [];
    if (t.isUrgent && t.selfAssigned && t.scheduledStartTime && t.urgentDeadlineTime) sub.push(`زمان: ${esc(t.scheduledStartTime)} تا ${esc(t.urgentDeadlineTime)}`);
    if (t.isUrgent && !t.selfAssigned && t.assignedBy) sub.push(`از طرف ${esc(t.assignedBy)}${t.urgentDeadlineTime ? ` · مهلت ${esc(t.urgentDeadlineTime)}` : ''}`);
    if (t.rescheduleTo) sub.push(`↪ منتقل به ${esc(fmt.date(t.rescheduleTo))}`);
    if (t.source === 'rescheduled' && !t.rescheduleTo) sub.push('↪ منتقل‌شده به این روز');
    const time = t.status === 'done' && t.startTime && t.endTime ? `<span class="msb-time" title="ساعت انجام">🕒 <bdi dir="ltr">${esc(t.startTime)}–${esc(t.endTime)}</bdi></span>` : '';
    const own = opts.selfUrgent && t.isUrgent && t.selfAssigned && t.status === 'no_answer' && t.taskId
      ? `<span class="msb-own"><button type="button" class="msb-mini" data-act="su-edit" data-task="${esc(t.taskId)}">ویرایش</button><button type="button" class="msb-mini is-del" data-act="su-del" data-task="${esc(t.taskId)}">حذف</button></span>` : '';
    return `<li class="msb-task ${cls}${t.isUrgent ? ' is-urgent' : ''}">
      <span class="msb-mark" title="${esc(label)}" aria-hidden="true">${emo}</span><span class="sr-only">${esc(label)}</span>
      <div class="msb-body">
        <div class="msb-title">${t.priority === 'high' && !t.isUrgent ? '<span class="msb-hi" title="اولویت بالا">🔺</span>' : ''}${esc(t.title)}</div>
        ${sub.length ? `<div class="msb-sub">${sub.join(' · ')}</div>` : ''}
        ${reason && t.status !== 'done' ? `<div class="msb-reason">${esc(reason)}</div>` : ''}
        ${time || own ? `<div class="msb-meta">${time}${own}</div>` : ''}
      </div>
    </li>`;
  }

  function boardDay(d, opts) {
    const W = AP.weekUi;
    const parts = String(fmt.date(d.date)).split('،');
    const wd = (parts[0] || '').trim(); const dt = (parts[1] || '').trim();
    const shown = (d.tasks || []).filter((t) => boardOn.has(catOf(t)));
    const done = shown.filter((t) => t.status === 'done').length;
    const pct = shown.length ? Math.round((done / shown.length) * 100) : 0;
    const multi = boardOn.size > 1;
    const sections = BOARD_CATS.filter((c) => boardOn.has(c.key)).map((c) => {
      const list = shown.filter((t) => catOf(t) === c.key);
      if (!list.length) return '';
      const dn = list.filter((t) => t.status === 'done').length;
      return `<section class="msb-sec msb-${c.key}" aria-label="${esc(c.label)}">
        ${multi ? `<header class="msb-sec-h"><span aria-hidden="true">${c.icon}</span><span>${c.label}</span><b>${fmt.num(dn)} از ${fmt.num(list.length)}</b></header>` : ''}
        <ul class="msb-list">${list.map((t) => boardTask(t, d, opts)).join('')}</ul></section>`;
    }).join('');
    const names = BOARD_CATS.filter((c) => boardOn.has(c.key)).map((c) => c.label).join(' / ');
    const empty = `<div class="msb-empty"><span aria-hidden="true">📭</span><span>${multi ? 'تسکی' : `تسک ${esc(names)}ی`} برای این روز ثبت نشده است.</span></div>`;
    const canAdd = !!(opts.selfUrgent && d.schedule && d.schedule.isWorkingDay && (d.isToday || d.isFuture));
    const chips = W.dayChips(d);
    return `<article class="msb-day${d.isToday ? ' is-today' : ''}${d.isFuture ? ' is-future' : ''}${!d.isToday && !d.isFuture ? ' is-past' : ''}" data-date="${esc(d.date)}">
      <header class="msb-head">
        <div class="msb-dn"><span class="msb-wd">${esc(wd)}</span><span class="msb-dt">${esc(dt)}</span></div>
        ${d.isToday ? '<span class="msb-now">امروز</span>' : ''}
        ${shown.length ? `<span class="msb-cnt" title="تسک‌های انجام‌شده">${fmt.num(done)} از ${fmt.num(shown.length)}</span>` : ''}
      </header>
      ${shown.length ? `<div class="msb-bar" role="progressbar" aria-label="پیشرفت ${esc(wd)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><i style="width:${pct}%"></i></div>` : '<div class="msb-bar is-empty"></div>'}
      <div class="msb-card-body">
        ${chips ? `<div class="msb-chips">${chips}</div>` : ''}
        ${W.dayAttendanceLine(d)}
        ${shown.length ? sections : empty}
        ${canAdd ? `<div class="msb-foot"><button type="button" class="msb-add" data-act="su-add" data-date="${esc(d.date)}">⚡ تسک فوری</button></div>` : ''}
      </div>
    </article>`;
  }

  function boardHtml(d) {
    const opts = { selfUrgent: !!(d.urgentCfg && d.urgentCfg.enabled) };
    const all = d.sel.days.flatMap((x) => x.tasks || []);
    const btns = BOARD_CATS.map((c) => {
      const n = all.filter((t) => catOf(t) === c.key).length;
      const on = boardOn.has(c.key);
      return `<button type="button" class="msb-f msb-f-${c.key}${on ? ' is-on' : ''}" data-board-cat="${c.key}" aria-pressed="${on}"><span class="msb-f-ic" aria-hidden="true">${c.icon}</span><span class="msb-f-tx">${c.label}</span><span class="msb-f-n">${fmt.num(n)}</span></button>`;
    }).join('');
    return `<div class="msb-filters" role="group" aria-label="نوع تسک‌های نمایش‌داده‌شده">${btns}</div>
      <div class="msb-grid">${d.sel.days.map((x) => boardDay(x, opts)).join('')}</div>`;
  }

  function liveHtml(d) {
    const grid = boardHtml(d);
    const todayRow = d.cur && d.cur.days ? d.cur.days.find((x) => x.isToday) : null;
    const att = todayRow && todayRow.attendance;
    const live = !!(att && att.hasCheckIn && !att.checkOut);
    const owner = !!(AP.commissionUi && AP.isOwnerMe && AP.isOwnerMe());
    const sampleEarn = { amountToman: 18450000, usefulMinutes: 7320, monthLabel: 'آبان ۱۴۰۵', demo: true };
    const earnHtml = earningsCard(d.earnings || (owner ? sampleEarn : null), live && !!d.earnings);
    const cmHtml = AP.commissionUi ? (d.commission ? AP.commissionUi.commissionCard(d.commission) : (owner ? AP.commissionUi.commissionCard(AP.commissionUi.sampleData(), true) : '')) : '';
    // چیدمان بدون فضای خالی: دو کارت ⇒ ردیف دو ستونه‌ی زیر کاشی‌ها؛ فقط یک کارت ⇒ همان‌جا کنار کاشی‌ها (۲fr) می‌نشیند
    const layout = (e, c) => moneyRow(e && c ? `${e}${c}` : (e || c));
    const money = owner && !d.commission
      ? `<div class="ms-money-wrap"><div class="ms-demo-switch" role="radiogroup" aria-label="نمونه‌ی نمایش برای مالک"><input type="radio" name="ms-demo" id="ms-demo-sales" aria-label="نمونه‌ی کارشناس فروش" checked><label for="ms-demo-sales">کارشناس فروش</label><input type="radio" name="ms-demo" id="ms-demo-plain" aria-label="نمونه‌ی کارمند بدون پورسانت"><label for="ms-demo-plain">کارمند بدون پورسانت</label></div>
          <div class="ms-demo-a">${layout(earnHtml, cmHtml)}</div><div class="ms-demo-b">${moneyRow(earnHtml.replace(/ id="[^"]*"/g, '').replace(/ aria-labelledby="[^"]*"/g, ''))}</div></div>`
      : layout(earnHtml, cmHtml);
    return `${d.demoPlan ? '<div class="cm-demo-banner"><span class="cm-demo">نمونه</span> برنامه‌ی هفتگی و تسک‌های این صفحه فقط نمونه‌اند تا ظاهر پنل کارمند را ببینید؛ داده‌ی واقعی نیست و چیزی ذخیره نمی‌شود.</div>' : ''}${money}
        <div class="ms-top">${todayCard(d.cur, d.daily, d.backfill, d.urgentCfg)}<div class="ms-side">${nextPlanCard(d.cur, d.next)}${weekGlance(d.sel)}</div></div>
        <h3 class="ms-section-title">روزهای ${esc(weekTitle(d.sel, d.cur))}</h3>
        ${grid}`;
  }

  AP.view('mystatus', {
    skeleton: 'plan',
    perm: 'me.read',
    async render() {
      if (!AP.weekUi) throw new Error('بخش نمای هفتگی بارگذاری نشده است.');
      let data = await loadAll();
      const { cur, sel } = data;
      const html = `
        ${AP.glance({
          hero: {
            title: 'وضعیت من', icon: 'employees',
            metaHtml: `${esc(weekTitle(sel, cur))} · ${esc(sel.week.jalaliStart)} تا ${esc(sel.week.jalaliEnd)}`,
            actionsHtml: `${weekNav(sel, cur)}${weekExports(sel)}${data.urgentCfg && data.urgentCfg.enabled ? '<button type="button" class="btn ghost small" data-act="su-add-any">⚡ تسک فوری</button>' : ''}<button type="button" class="btn ghost small" data-print>${icon('download', 14)} چاپ</button>`,
          },
          groups: kpiGroups(data.sel),
        })}
        <div id="ms-live">${liveHtml(data)}</div>`;

      const post = (path, body, method) => AP.api(tasksUrl(path), { method: method || 'POST', body });
      const taskOf = (id) => (data.daily && data.daily.ok ? [...(data.daily.tasks || []), ...(data.daily.answered || []).map((a) => ({ ...a, id: a.taskId }))].find((t) => Number(t.id) === Number(id)) : null);

      // بعد از موفقیت: فقط ناحیه‌ی زنده را از سرور دوباره می‌سازد؛ فوکوس روی همان تسک (یا عنوان «امروز») می‌ماند
      async function reload(page, focusId) {
        const live = $('#ms-live', page);
        if (!live) { AP.refresh(); return; }
        try { data = await loadAll(); } catch (err) { AP.toast(err.message, true); return; }
        live.innerHTML = liveHtml(data);
        const gridEl = $('.pfx-grid', page);
        if (gridEl) { gridEl.outerHTML = AP.glance.grid(kpiGroups(data.sel)); AP.glance.mount(page); }
        bindLive(live, page);
        if (AP.refreshMyTasksCount) AP.refreshMyTasksCount(); // M4: نشان منو بعد از هر تیک/برداشتن تیک به‌روز شود (بدون انتظار)
        const target = (focusId != null && $(`[data-task="${focusId}"] button`, live)) || $('#ms-today-h', live);
        if (target && target.focus) target.focus({ preventScroll: true });
      }
      async function act(page, fn, okMsg, btn, focusId) {
        const r = await AP.attempt(fn, okMsg, btn);
        if (r) await reload(page, focusId);
        return !!r;
      }

      function openReasonForm(page, t, status) {
        const codes = (data.daily && data.daily.reasonCodes) || Object.keys(AP.weekUi.REASONS || {});
        const labels = AP.weekUi.REASONS || {};
        AP.modal({
          title: `${status === 'partial' ? 'ناقص' : 'انجام نشد'}: ${t.title}`,
          body: `<form class="form" id="ms-reason-form">
            <label class="field"><span>علت</span><select name="reasonCode" required><option value="">انتخاب کنید…</option>${codes.map((c) => `<option value="${esc(c)}">${esc(labels[c] || c)}</option>`).join('')}</select></label>
            <label class="field"><span>توضیح (برای «سایر» حداقل ۵ نویسه)</span><textarea name="reasonText" rows="3" maxlength="${MAX_REASON}"></textarea></label>
            <div class="form-msg" role="alert"></div>
            <div class="modal-actions"><button class="btn primary" type="submit">ثبت</button><button class="btn ghost" type="button" data-cancel>انصراف</button></div>
          </form>`,
          onMount(body, m) {
            const form = $('#ms-reason-form', body);
            $('[data-cancel]', form).addEventListener('click', () => m.close());
            form.addEventListener('submit', async (e) => {
              e.preventDefault();
              const f = AP.formData(form);
              const err = reasonError(f.reasonCode, f.reasonText);
              if (err) { $('.form-msg', form).textContent = err; return; }
              const ok = await act(page, () => post('answer', answerBody(t.id, status, data.daily.date, f)), MSG.answer, $('button[type=submit]', form), t.id);
              if (ok) m.close();
            });
          },
        });
      }

      function openNoteForm(page, t) {
        AP.modal({
          title: `ساعت و توضیح انجام: ${t.title}`,
          body: `<form class="form" id="ms-note-form">
            <p class="muted">چقدر زمان گرفت؟ ساعت انجام را مشخص کنید (اختیاری؛ هر دو را خالی بگذارید تا ثبت نشود).</p>
            <div class="form-grid">
              <label class="field"><span>از ساعت</span><input type="time" name="startTime" value="${esc(t.startTime || '')}" /></label>
              <label class="field"><span>تا ساعت</span><input type="time" name="endTime" value="${esc(t.endTime || '')}" /></label>
            </div>
            <label class="field"><span>توضیح (اختیاری؛ خالی ⇒ پاک می‌شود)</span><textarea name="note" rows="3" maxlength="${MAX_NOTE}">${esc(t.note || '')}</textarea></label>
            <div class="form-msg" role="alert"></div>
            <div class="modal-actions"><button class="btn primary" type="submit">ذخیره</button><button class="btn ghost" type="button" data-cancel>انصراف</button></div>
          </form>`,
          onMount(body, m) {
            const form = $('#ms-note-form', body);
            $('[data-cancel]', form).addEventListener('click', () => m.close());
            form.addEventListener('submit', async (e) => {
              e.preventDefault();
              const f = AP.formData(form);
              const st = f.startTime || ''; const en = f.endTime || '';
              if (!!st !== !!en) { $('.form-msg', form).textContent = 'ساعت شروع و پایان را با هم وارد کنید (یا هر دو را خالی بگذارید).'; return; }
              if (st && en <= st) { $('.form-msg', form).textContent = 'ساعت پایان باید بعد از شروع باشد.'; return; }
              const timeChanged = st !== (t.startTime || '') || en !== (t.endTime || '');
              const noteChanged = String(f.note || '') !== String(t.note || '');
              if (!timeChanged && !noteChanged) { m.close(); return; }
              const ok = await act(page, async () => {
                let r = null;
                if (timeChanged) r = await post('time', { taskId: Number(t.id), date: data.daily.date, startTime: st, endTime: en }, 'PATCH');
                if (noteChanged) r = await post('note', { taskId: Number(t.id), date: data.daily.date, note: f.note || '' }, 'PATCH');
                return r;
              }, MSG.note, $('button[type=submit]', form), t.id);
              if (ok) m.close();
            });
          },
        });
      }

      // کار انجام‌شده‌ی خارج از برنامه: همان لحظه «انجام‌شده» ثبت می‌شود؛ قوانین واقعی (ماه بسته، تاریخ، سقف) سمت سرور
      function openExtraForm(page) {
        AP.modal({
          title: '➕ کار انجام‌شده‌ی خارج از برنامه',
          body: `<form class="form" id="ms-extra-form">
            <p class="muted">کاری که امروز انجام داده‌ای ولی در برنامه نبود؛ همین لحظه «انجام‌شده» ثبت می‌شود.</p>
            <label class="field"><span>عنوان</span><input name="title" required maxlength="120" placeholder="مثلاً: پیگیری مرجوعی مشتری" /></label>
            <div class="form-grid">
              <label class="field"><span>ساعت شروع (اختیاری)</span><input type="time" name="startTime" /></label>
              <label class="field"><span>ساعت پایان (اختیاری)</span><input type="time" name="endTime" /></label>
            </div>
            <label class="field"><span>توضیح (اختیاری)</span><textarea name="description" rows="3" maxlength="500"></textarea></label>
            <div class="form-msg" role="alert"></div>
            <div class="modal-actions"><button class="btn primary" type="submit">ثبت</button><button class="btn ghost" type="button" data-cancel>انصراف</button></div>
          </form>`,
          onMount(body, m) {
            const form = $('#ms-extra-form', body);
            $('[data-cancel]', form).addEventListener('click', () => m.close());
            form.addEventListener('submit', async (e) => {
              e.preventDefault();
              const f = AP.formData(form);
              if (!String(f.title || '').trim()) { $('.form-msg', form).textContent = 'عنوان الزامی است.'; return; }
              if (!!f.startTime !== !!f.endTime) { $('.form-msg', form).textContent = 'ساعت شروع و پایان باید با هم وارد شوند.'; return; }
              if (f.startTime && f.endTime <= f.startTime) { $('.form-msg', form).textContent = 'ساعت پایان باید بعد از شروع باشد.'; return; }
              const ok = await act(page, () => post('extra', { title: f.title, description: f.description || '', startTime: f.startTime || '', endTime: f.endTime || '', date: data.daily.date }), 'کار ثبت شد.', $('button[type=submit]', form), null);
              if (ok) m.close();
            });
          },
        });
      }

      // تسک فوریِ خودِ کاربر: افزودن (task=null) یا ویرایش؛ اعتبارسنجی/قوانین واقعی سمت سرور (selfUrgentTaskService)
      const urgentTaskOf = (id) => data.sel.days.flatMap((d) => d.tasks || []).find((t) => Number(t.taskId) === Number(id));
      function openUrgentForm(page, task, date) {
        const edit = !!task;
        AP.modal({
          title: edit ? `ویرایش تسک فوری: ${task.title}` : '⚡ تسک فوری برای خودم',
          body: `<form class="form" id="ms-urgent-form">
            <div class="form-grid">
              <label class="field"><span>عنوان</span><input name="title" required maxlength="120" value="${esc(edit ? task.title : '')}" placeholder="مثلاً: ارسال پیش‌فاکتور به مشتری" /></label>
              <label class="field"><span>تاریخ انجام</span><input type="date" name="date" required value="${esc(date || fmt.today())}" /></label>
              <label class="field"><span>شروع (اختیاری)</span><input type="time" name="startTime" value="${esc(edit ? task.scheduledStartTime || task.startTime || '' : '')}" /></label>
              <label class="field"><span>پایان (اختیاری)</span><input type="time" name="endTime" value="${esc(edit ? task.urgentDeadlineTime || task.endTime || '' : '')}" /></label>
              <label class="field"><span>توضیح (اختیاری)</span><textarea name="description" rows="3" maxlength="500">${esc(edit ? task.description || '' : '')}</textarea></label>
            </div>
            <p class="muted">${edit ? 'تاریخ را فقط داخل همین هفته می‌توانید تغییر دهید؛ بعد از ثبت پاسخ، تسک دیگر قابل ویرایش یا حذف نیست.' : 'تسک با برچسب «⚡ فوری» به برنامه‌ی همان روزتان اضافه می‌شود و سرپرست‌تان باخبر می‌شود. تا قبل از ثبت پاسخ می‌توانید آن را ویرایش یا حذف کنید.'}</p>
            <div class="form-msg" role="alert"></div>
            <div class="modal-actions"><button class="btn primary" type="submit">${edit ? 'ذخیره' : 'ثبت تسک فوری'}</button><button class="btn ghost" type="button" data-cancel>انصراف</button></div>
          </form>`,
          onMount(body, m) {
            AP.dates.mount(body);
            const form = $('#ms-urgent-form', body);
            $('[data-cancel]', form).addEventListener('click', () => m.close());
            form.addEventListener('submit', async (e) => {
              e.preventDefault();
              const f = AP.formData(form);
              if (!String(f.title || '').trim()) { $('.form-msg', form).textContent = 'عنوان تسک فوری الزامی است.'; return; }
              const payload = { title: f.title, date: f.date, description: f.description || '', startTime: f.startTime || '', endTime: f.endTime || '' };
              const ok = await act(page, () => AP.api(edit ? `/admin/me/urgent/${task.taskId}` : '/admin/me/urgent', { method: edit ? 'PATCH' : 'POST', body: payload }),
                edit ? 'تسک فوری ویرایش شد.' : 'تسک فوری اضافه شد.', $('button[type=submit]', form), edit ? task.taskId : null);
              if (ok) m.close();
            });
          },
        });
      }

      // اتصال کنترل‌های «ناحیه‌ی زنده» (بعد از هر بازسازی دوباره صدا زده می‌شود)
      function bindLive(root, page) {
        $$('[data-go]', root).forEach((b) => b.addEventListener('click', () => AP.go(b.dataset.go, b.dataset.param)));
        $$('[data-board-cat]', root).forEach((b) => b.addEventListener('click', () => { // فیلتر روتین/روزانه/فوری (حداقل یکی همیشه روشن می‌ماند)
          const k = b.dataset.boardCat;
          if (boardOn.has(k)) { if (boardOn.size === 1) return; boardOn.delete(k); } else boardOn.add(k);
          root.innerHTML = liveHtml(data);
          bindLive(root, page);
          const again = $(`[data-board-cat="${k}"]`, root); if (again) again.focus({ preventScroll: true });
        }));
        $$('[data-act="open-reviews"]', root).forEach((b) => b.addEventListener('click', () => AP.go('teamreports', b.dataset.date)));
        $$('[data-act="answer"]', root).forEach((b) => b.addEventListener('click', () => {
          const t = taskOf(b.dataset.task);
          if (!t || !data.daily || !data.daily.ok) return;
          if (b.dataset.status === 'done') {
            act(page, () => post('answer', answerBody(t.id, 'done', data.daily.date)), MSG.done, b, t.id).then((ok) => {
              const a = ok && data.daily && data.daily.ok ? (data.daily.answered || []).find((x) => Number(x.taskId) === Number(t.id)) : null;
              if (a) openNoteForm(page, { ...a, id: a.taskId }); // بعد از تیک: ساعت و توضیح (اختیاری) را می‌پرسد
            });
            return;
          }
          openReasonForm(page, t, b.dataset.status);
        }));
        $$('[data-act="undo"]', root).forEach((b) => b.addEventListener('click', () => {
          const t = taskOf(b.dataset.task);
          if (!t || !data.daily || !data.daily.ok) return;
          act(page, () => post('undo', { taskId: Number(t.id), date: data.daily.date }), MSG.undo, b, t.id);
        }));
        $$('[data-act="note"]', root).forEach((b) => b.addEventListener('click', () => {
          const t = taskOf(b.dataset.task);
          if (t && data.daily && data.daily.ok) openNoteForm(page, t);
        }));
        $$('[data-act="su-add"]', root).forEach((b) => b.addEventListener('click', () => openUrgentForm(page, null, b.dataset.date)));
        $$('[data-act="mt-extra"]', root).forEach((b) => b.addEventListener('click', () => { if (data.daily && data.daily.ok) openExtraForm(page); }));
        $$('[data-act="su-edit"]', root).forEach((b) => b.addEventListener('click', () => {
          const t = urgentTaskOf(b.dataset.task);
          if (t) openUrgentForm(page, t, t.plannedDate);
        }));
        $$('[data-act="su-del"]', root).forEach((b) => b.addEventListener('click', async () => {
          const t = urgentTaskOf(b.dataset.task);
          const yes = await AP.confirmBox({ title: 'حذف تسک فوری', message: `تسک فوری «${t ? t.title : ''}» حذف شود؟`, confirmText: 'حذف', danger: true });
          if (yes) act(page, () => AP.api(`/admin/me/urgent/${Number(b.dataset.task)}`, { method: 'DELETE' }), 'تسک فوری حذف شد.', b);
        }));
        $$('[data-act="late-day"]', root).forEach((b) => b.addEventListener('click', () => { ui.taskDate = b.dataset.date; reload(page); }));
        $$('[data-act="late-back"]', root).forEach((b) => b.addEventListener('click', () => { ui.taskDate = ''; reload(page); }));
      }

      return {
        html,
        mount(page) {
          $$('[data-week-nav]', page).forEach((b) => b.addEventListener('click', () => {
            if (b.disabled) return;
            ui.start = b.dataset.weekNav;
            AP.refresh();
          }));
          $$('[data-act="su-add-any"]', page).forEach((b) => b.addEventListener('click', () => openUrgentForm(page, null, '')));
          $$('[data-copy-week]', page).forEach((b) => b.addEventListener('click', async () => {
            try {
              const response = await fetch(AP.buildExportUrl('/api/admin/me/week/export', { start: data.sel.week.start }, 'txt'), { credentials: 'same-origin' });
              if (!response.ok) throw new Error('دریافت متن ناموفق بود.');
              const text = await response.text();
              if (navigator.clipboard && navigator.clipboard.writeText) await navigator.clipboard.writeText(text);
              else { const area = document.createElement('textarea'); area.value = text; document.body.appendChild(area); area.select(); document.execCommand('copy'); area.remove(); }
              AP.toast('متن برنامه کپی شد.');
            } catch (err) { AP.toast(err.message || 'کپی متن ناموفق بود.', true); }
          }));
          bindLive($('#ms-live', page) || page, page);
          animateEarnings(page);
        },
      };
    },
  });

  AP.myStatus = { todayStatus, weekTitle, answerBody, reasonError, ui };
})();
