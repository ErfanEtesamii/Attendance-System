// F2 (فاز ۱۲): «نمای هفتگی کارمند» در پنل مدیریت — از API فقط‌خواندنیِ F1 (`GET /admin/users/:id/week`).
// F2-a (انجام‌شده): نوار بالا (نام، شیفت مؤثر، ناوبری هفته، وضعیت برنامه)، ردیف خلاصه‌ی عملکرد (KPI) و حالت‌های لودینگ/خالی/خطا.
// F2-b (انجام‌شده): شبکه‌ی ۷ روزه — کارت هر روز با نوار حضور، چیپ‌های رنگی (تأخیر/آف/مرخصی/تعطیل/...) و فهرست تسک‌ها (اولویت/فوری/وضعیت/علت)؛
//   دسکتاپ: ستونی کنار هم. موبایل: کارت‌ها زیر هم و با <details> قابل جمع‌شدن.
// F2-c (این بخش): امکانات مدیریتی روی کارت هر روز — «⚡ تسک فوری» (فرم مشترک E3 از views-teamreports.js)،
//   «ویرایش برنامه‌ی این روز» (مودال مشترک B2 از views-schedule.js/AP.scheduleTab)، «مشاهده شد»/کامنت سرپرست (همان API گزارش‌های تیم)،
//   دکمه‌ی چاپ (window.print؛ با قاعده‌ی چاپ سراسری پنل + بازشدن اجباری کارت‌های روز موقع چاپ)، و پرداخت نهاییِ کیبورد/ARIA/۳۲۰px.
(function () {
  'use strict';
  const AP = window.AP;
  const { $, $$, esc, fmt, icon } = AP;

  const PLAN_STATUS = { submitted: ['approved', 'ثبت‌شده'], draft: ['pending', 'پیش‌نویس'] };
  const planBadge = (plan) => {
    const [cls, label] = plan ? (PLAN_STATUS[plan.status] || ['rejected', plan.status]) : ['rejected', 'ثبت نشده'];
    return AP.badge(cls, label, true);
  };

  // وضعیت صفحه بین رفرش‌ها حفظ می‌شود (مثل profileUi.days در views-main.js)؛ با عوض‌شدن کارمند، هفته به «جاری» برمی‌گردد.
  const ui = { userId: null, start: '' };

  function kpi(group, ic, value, label, hint) {
    return `<div class="stat"><div class="stat-icon ${group}">${icon(ic)}</div><div class="stat-value u-stat-value-sm">${value}</div><div class="stat-label">${esc(label)}</div>${hint ? `<div class="stat-hint">${hint}</div>` : ''}</div>`;
  }
  // مدت‌زمان به سبک کاشی‌های «یک‌نگاه» (prk-v/prk-u) برای استفاده داخل AP.glance
  function glanceDur(m) {
    if (m == null || Number.isNaN(m)) return '<span class="prk-v">—</span>';
    const abs = Math.abs(Math.round(m)); const h = Math.floor(abs / 60); const r = abs % 60;
    const part = (n, u) => `<span class="prk-v">${fmt.num(n)}</span><span class="prk-u">${u}</span>`;
    if (!h) return part(r, 'دقیقه');
    return part(h, 'ساعت') + (r ? part(r, 'دقیقه') : '');
  }

  function completionBar(tasks) {
    const pct = tasks.completionPercent;
    return `<div class="hbar"><div class="hbar-top"><span>تکمیل تسک‌های هفته</span><span>${pct == null ? '—' : `${fmt.num(pct)}٪`}</span></div>
      <div class="hbar-track"><div class="hbar-fill" data-progress="${pct == null ? 0 : pct}"></div></div>
      <div class="muted task-summary-meta">${fmt.num(tasks.done)} انجام‌شده، ${fmt.num(tasks.partial)} ناقص، ${fmt.num(tasks.notDone)} انجام‌نشده از ${fmt.num(tasks.total)} سررسیدشده</div></div>`;
  }

  function weekExports(r, userId) {
    if (typeof AP.exportBar !== 'function') return '';
    return AP.exportBar({ path: `/api/admin/users/${userId}/week/export`, params: { start: r.week.start }, formats: [['xlsx', 'Excel'], ['csv', 'CSV'], ['txt', 'متن']], print: false })
      + `<button type="button" class="btn ghost small" data-copy-week aria-label="کپی متن برنامه‌ی هفتگی">کپی متن</button>`;
  }

  // برچسب‌های «نوع روز» (مثل DAY_KIND_LABEL سمت سرور در employeeWeekService، ولی به‌شکل نشان رنگی)
  const KIND_BADGE = {
    half: ['', 'نیم‌روز'],
    off: ['', 'غیرکاری'],
    holiday: ['holiday', null], // متن از holidayTitle ساخته می‌شود
    leave: ['leave', 'مرخصی'],
    mission: ['mission', 'مأموریت'],
  };
  // همان متن دلایل D10/E تا با بقیه‌ی پنل یکسان بماند (views-teamreports.js)
  const REASONS = { no_time: 'وقت نشد', needs_more_time: 'زمان بیشتری لازم دارد', blocked_by_others: 'منتظر دیگران', priority_changed: 'اولویت عوض شد', technical_issue: 'مشکل فنی', other: 'سایر' };
  const TASK_STATUS = { done: ['green', 'انجام شد'], partial: ['orange', 'ناقص'], not_done: ['red', 'انجام نشد'], no_answer: ['', 'بدون پاسخ'] };

  // وضعیت تسک با تیک/ضربدر: ✓ انجام شد، ✗ انجام نشد، ◐ ناقص، ○ بدون پاسخ (رنگ همان قبلی)
  const TASK_ICON = { done: '✓', not_done: '✗', partial: '◐', no_answer: '○' };

  // نوع تسک: فوری (ارجاعی/خودفوری) | واجب (سیستمی) | روزانه (برنامه‌ی همین روز، منتقل‌شده یا خارج از برنامه) | روتین (بدون تاریخ؛ هر روز کاری تکرار می‌شود)
  const KIND = {
    urgent: { icon: '⚡', title: 'تسک فوری', hint: 'ارجاع‌شده یا فوریِ خودِ کارمند' },
    remote: { icon: '🏠', title: 'دورکاری', hint: 'تسک‌های گزارش‌شده‌ی دورکاریِ تأییدشده' },
    mandatory: { icon: '🔒', title: 'واجب', hint: 'تسک سیستمی' },
    daily: { icon: '📌', title: 'تسک روزانه', hint: 'برنامه‌ی همین روز' },
    routine: { icon: '🔁', title: 'روتین', hint: 'هر روز کاری تکرار می‌شود' },
  };
  const KIND_ORDER = ['urgent', 'remote', 'daily', 'routine', 'mandatory']; // واجب (بررسی گزارش تیم) مختصر در انتها
  function taskKind(t) {
    if (AP.isRemoteTask(t)) return 'remote'; // دورکاری فوری نیست: گروه و کادر آبیِ جدا
    if (t.isUrgent) return 'urgent';
    if (t.isSystem) return 'mandatory';
    return t.source === 'everyday' ? 'routine' : 'daily';
  }
  function taskStatusBadge(status) {
    const [cls, label] = TASK_STATUS[status] || ['', status];
    return AP.badge(cls, `${TASK_ICON[status] ? `${TASK_ICON[status]} ` : ''}${label}`);
  }

  // ستون وضعیت: فقط دایره‌ی رنگیِ ✓ / ✗ / ◐ / ○ (متن وضعیت برای صفحه‌خوان و tooltip)
  const STATUS_CLS = { done: 'is-done', not_done: 'is-not-done', partial: 'is-partial', no_answer: 'is-none' };
  function taskStatusCell(status) {
    const label = (TASK_STATUS[status] || ['', status])[1];
    return `<div class="dt-status"><span class="dt-mark ${STATUS_CLS[status] || 'is-none'}" title="${esc(label)}" aria-hidden="true">${TASK_ICON[status] || '○'}</span><span class="sr-only">${esc(label)}</span></div>`;
  }

  function dayChips(d) {
    const att = d.attendance;
    const kindDef = KIND_BADGE[d.kind];
    const chips = [
      kindDef ? AP.badge(kindDef[0], d.kind === 'holiday' ? `تعطیل${d.holidayTitle ? `: ${d.holidayTitle}` : ''}` : kindDef[1], true) : '',
      d.override ? AP.badge('blue', 'برنامه‌ی ویژه‌ی روز', true) : '',
      d.absent ? AP.badge('absent', 'غایب', true) : '',
      att && att.hasCheckIn && att.lateMinutes > 0 ? AP.badge('late', `تأخیر ${fmt.min(att.lateMinutes)}`) : '',
      att && att.hasCheckIn && att.earlyLeaveMinutes > 0 ? AP.badge('red', `زودتر رفتن ${fmt.min(att.earlyLeaveMinutes)}`) : '',
      att && att.hasCheckIn && att.overtimeMinutes > 0 ? AP.badge('blue', `اضافه‌کاری ${fmt.min(att.overtimeMinutes)}`) : '',
      att && att.isOpen ? AP.badge('', 'باز (بدون خروج)', true) : '',
      d.monthClosed ? AP.badge('', 'ماه بسته') : '',
    ];
    return chips.filter(Boolean).join('');
  }

  function dayAttendanceLine(d) {
    if (!d.schedule.isWorkingDay) return '';
    const att = d.attendance;
    const times = att && att.hasCheckIn
      ? `${fmt.clock(att.checkIn)} – ${att.checkOut ? fmt.clock(att.checkOut) : '…'}`
      : (d.isFuture || d.isToday ? 'هنوز ثبت نشده' : '—');
    const planned = d.schedule.start && d.schedule.end ? `برنامه: ${esc(d.schedule.start)}–${esc(d.schedule.end)}` : '';
    const eff = att && att.hasCheckIn && att.effectiveMinutes != null ? `ساعت مفید: ${fmt.min(att.effectiveMinutes)}` : '';
    return `<div class="day-att"><span>${esc(times)}</span><span class="muted">${esc(planned)}</span></div>${eff ? `<div class="muted text-xs">${esc(eff)}</div>` : ''}`;
  }

  // H5-ب: تسک واجبِ سرپرست — «🔒 واجب» + فقط‌خواندنی + پیشرفت «x از y گزارش مشاهده شد»؛ دکمه‌ی «مشاهده‌ی گزارش‌ها» فقط برای خودِ سرپرست
  // (صفحه‌ی teamreports با اسکوپ کاربرِ جاری کار می‌کند؛ برای ادمینی که برنامه‌ی دیگری را می‌بیند فقط وضعیت نمایش داده می‌شود).
  const REVIEW_KEY = 'review_team_reports';
  function reviewProgressText(r) {
    if (!r) return '';
    if (r.notYet) return `گزارش‌های ${fmt.date(r.reviewDate)} هنوز ثبت نشده‌اند.`;
    if (!r.reportCount) return `گزارشی برای ${fmt.date(r.reviewDate)} ثبت نشده است.`;
    if (r.complete) return `همه‌ی گزارش‌ها مشاهده شد (${fmt.num(r.reviewedCount)} از ${fmt.num(r.reportCount)})`;
    return `${fmt.num(r.reviewedCount)} از ${fmt.num(r.reportCount)} گزارش مشاهده شد`;
  }
  function mandatoryTaskRow(t, isSelf) {
    const r = t.review || null;
    const pct = r && !r.notYet && r.reportCount > 0 ? Math.round((r.reviewedCount / r.reportCount) * 100) : null;
    return `<li class="day-task dt-row is-mandatory tk-k-mandatory dt-${STATUS_CLS[t.status] || 'is-none'}">
      ${taskStatusCell(t.status)}
      <div class="dt-body">
      <div class="title">${AP.badge('blue', '🔒 واجب', true)}${esc(t.title)}<span class="sr-only">تسک سیستمی؛ فقط‌خواندنی</span></div>
      ${r ? `<div class="rv-progress-text" role="status">${esc(reviewProgressText(r))}</div>` : ''}
      ${pct == null ? '' : `<div class="rv-progress" role="progressbar" aria-label="پیشرفت مشاهده‌ی گزارش‌ها" aria-valuemin="0" aria-valuemax="${r.reportCount}" aria-valuenow="${r.reviewedCount}"><div class="rv-progress-fill" data-progress="${pct}"></div></div>`}
      ${r && !r.notYet && isSelf && AP.can('taskreports.read') ? `<button type="button" class="btn ghost small rv-open" data-act="open-reviews" data-date="${esc(r.reviewDate)}">مشاهده‌ی گزارش‌ها</button>` : ''}
      </div>
    </li>`;
  }

  function taskRow(t, isSelf, opts) {
    if (t.isSystem && t.systemKey === REVIEW_KEY) return mandatoryTaskRow(t, isSelf);
    const reasonText = t.reasonText || (t.reasonCode ? REASONS[t.reasonCode] || t.reasonCode : '');
    const meta = [
      t.rescheduleTo ? AP.badge('', `منتقل به ${esc(fmt.date(t.rescheduleTo))}`) : '',
      t.dropped ? AP.badge('', 'کنارگذاشته‌شده') : '',
      t.answeredLate ? AP.badge('orange', 'پاسخ دیرهنگام') : '',
      t.outOfPlan && !(t.status === 'done' && t.startTime && t.endTime) ? AP.badge('', 'خارج از برنامه') : '',
    ].filter(Boolean).join('');
    const kind = taskKind(t);
    const kindPill = kind === 'daily' && t.source === 'rescheduled' ? `<span class="tk-pill tk-pill-daily">↪ منتقل‌شده به این روز</span>` : '';
        return `<li class="day-task dt-row tk-k-${kind} dt-${STATUS_CLS[t.status] || 'is-none'}${t.isUrgent && !AP.isRemoteTask(t) ? ' is-urgent' : ''}">
      ${taskStatusCell(t.status)}
      <div class="dt-body">
      <div class="tk-top">${t.isUrgent ? AP.urgentBadge(t, t.selfAssigned ? '⚡ فوری (خودش)' : '⚡ فوری') : kindPill}${t.priority === 'high' && !t.isUrgent ? AP.badge('late', 'اولویت بالا') : ''}</div>
      <div class="title tk-title">${esc(t.title)}</div>
      ${t.isUrgent && ((t.selfAssigned && t.scheduledStartTime && t.urgentDeadlineTime) || (!t.selfAssigned && t.assignedBy)) ? `<div class="muted text-xs">${t.selfAssigned ? `زمان: ${esc(t.scheduledStartTime)} تا ${esc(t.urgentDeadlineTime)}` : `از طرف: ${esc(t.assignedBy)}${t.urgentDeadlineTime ? ` · مهلت ${esc(t.urgentDeadlineTime)}` : ''}`}</div>` : ''}
      ${meta ? `<div class="day-task-meta">${meta}</div>` : ''}
      ${reasonText ? `<div class="reason">${esc(reasonText)}</div>` : ''}
      ${t.note ? `<div class="reason">توضیح انجام: ${esc(t.note)}</div>` : ''}
      ${doneTimeRow(t, opts)}
      ${selfUrgentTaskActions(t, opts)}
      </div>
    </li>`;
  }

  // admin/owner: ویرایش ساعت/توضیحِ انجامِ تسکِ انجام‌شده‌ی کارمند (سرور دوباره مجوز/ماه بسته/مالکیت را چک می‌کند)
  // ردیف ساعتِ انجام: چیپ فشرده‌ی «🕒 ۰۹:۴۵–۱۰:۱۵» + (برای admin/owner) دکمه‌ی گردِ کوچکِ ✎؛ بدون ساعت: فقط «＋ ساعت» برای ویرایشگر
  function doneTimeRow(t, opts) {
    if (t.status !== 'done') return '';
    const timed = !!(t.startTime && t.endTime);
    const canEdit = !!(opts && opts.editReport && t.taskId && opts.date);
    if (!timed && !canEdit) return '';
    const chip = timed ? `<span class="tk-time" title="ساعت انجام"><span aria-hidden="true">🕒</span><bdi dir="ltr">${esc(t.startTime)}–${esc(t.endTime)}</bdi></span>` : '';
    const edit = canEdit ? `<button type="button" class="tk-time-edit${timed ? '' : ' is-add'}" data-act="edit-report" aria-label="${timed ? 'ویرایش ساعت و توضیح انجام' : 'افزودن ساعت انجام'}" title="${timed ? 'ویرایش ساعت/توضیح' : 'افزودن ساعت'}" data-task="${esc(t.taskId)}" data-date="${esc(opts.date)}" data-title="${esc(t.title)}" data-start="${esc(t.startTime || '')}" data-end="${esc(t.endTime || '')}" data-note="${esc(t.note || '')}">${timed ? '✎' : '＋ ساعت'}</button>` : '';
    return `<div class="tk-time-row">${chip}${edit}</div>`;
  }

  // تسک فوریِ خودِ کاربر در «وضعیت من»: ویرایش/حذف فقط برای فوریِ خودش و تا وقتی پاسخی ندارد (سرور دوباره چک می‌کند: NOT_SELF_URGENT / HAS_ANSWERS)
  function selfUrgentTaskActions(t, opts) {
    if (!(opts && opts.selfUrgent && t.isUrgent && t.selfAssigned && t.status === 'no_answer' && t.taskId)) return '';
    return `<div class="ms-task-actions" role="group" aria-label="${esc(`تسک فوری «${t.title}»`)}">
      <button type="button" class="btn ghost small" data-act="su-edit" data-task="${esc(t.taskId)}">ویرایش</button>
      <button type="button" class="btn ghost small" data-act="su-del" data-task="${esc(t.taskId)}">حذف</button></div>`;
  }

  // F2-c: اقدامات مدیریتی هر روز — فقط دکمه‌هایی که کاربر جاری مجوزشان را دارد ساخته می‌شوند (نمایش هم‌راستا با سرور؛ اجرای واقعی سمت سرور دوباره چک می‌شود)
  function dayActions(d, isSelf, opts) {
    if (opts && opts.readOnly) { // M2: «وضعیت من» فقط‌خواندنی است (بدون اقدام مدیریتی)؛ تنها اقدام: «⚡ تسک فوری» برای خودِ کاربر (روز کاریِ امروز/آینده) وقتی تنظیم فعال است
      const canAdd = !!(opts.selfUrgent && d.schedule && d.schedule.isWorkingDay && (d.isToday || d.isFuture));
      return canAdd ? `<div class="day-card-actions"><button type="button" class="btn ghost small" data-act="su-add" data-date="${esc(d.date)}">⚡ تسک فوری</button></div>` : '';
    }
    const hasReport = (d.tasks || []).some((t) => t.status !== 'no_answer');
    const btns = [
      AP.can('tasks.assign_urgent') && !isSelf ? `<button type="button" class="btn ghost small" data-act="urgent" data-date="${esc(d.date)}">⚡ تسک فوری</button>` : '',
      AP.can('schedule.manage') ? `<button type="button" class="btn ghost small" data-act="schedule" data-date="${esc(d.date)}">${icon('clock', 14)} ویرایش برنامه‌ی روز</button>` : '',
      AP.can('reviews.write') && !d.isFuture && hasReport ? `<button type="button" class="btn ghost small" data-act="seen" data-date="${esc(d.date)}">${d.review && d.review.reviewed ? 'ویرایش کامنت' : 'مشاهده شد'}</button>` : '',
    ].filter(Boolean).join('');
    return btns ? `<div class="day-card-actions">${btns}</div>` : '';
  }

  // گروه‌بندی تسک‌های یک روز بر اساس نوع: هر گروه سرتیتر، شمارنده‌ی «x از y انجام شد» و نوار پیشرفت خودش را دارد
  function taskGroups(tasks, isSelf, opts) {
    const by = {};
    tasks.forEach((t) => { const k = taskKind(t); (by[k] = by[k] || []).push(t); });
    return KIND_ORDER.filter((k) => by[k]).map((k) => {
      const list = by[k]; const K = KIND[k];
      const done = list.filter((t) => t.status === 'done').length;
      if (k === 'mandatory') return `<section class="tk-group tk-mandatory tk-compact" aria-label="${esc(`تسک ${K.title}`)}"><ul class="day-tasks">${list.map((t) => taskRow(t, isSelf, opts)).join('')}</ul></section>`;
      return `<section class="tk-group tk-${k}" aria-label="${esc(K.title)}">
        <header class="tk-head"><span class="tk-name">${K.title}</span><span class="tk-count">${fmt.num(done)} از ${fmt.num(list.length)}</span></header>
        <ul class="day-tasks">${list.map((t) => taskRow(t, isSelf, opts)).join('')}</ul>
      </section>`;
    }).join('');
  }

  function dayCard(d, isSelf, opts) {
    const tasks = d.tasks || [];
    const taskList = tasks.length ? taskGroups(tasks, isSelf, opts) : `<div class="tk-empty"><span aria-hidden="true">📭</span> تسکی برای این روز ثبت نشده است.</div>`;
    const reviewNote = d.review && d.review.reviewed
      ? `<div class="muted day-reviewed">${icon('check', 14)} مشاهده‌شده توسط سرپرست${d.review.reviews[0] && d.review.reviews[0].comment ? `: «${esc(d.review.reviews[0].comment)}»` : ''}</div>` : '';
    return `<details class="card day-card${d.isToday ? ' is-today' : ''}" open>
      <summary>
        <div class="day-card-date">${esc(fmt.date(d.date))}</div>
        <div class="day-chips">${dayChips(d)}</div>
      </summary>
      <div class="day-card-body">
        ${dayAttendanceLine(d)}
        ${taskList}
        ${reviewNote}
        ${dayActions(d, isSelf, opts)}
      </div>
    </details>`;
  }

  function boardCtx(r) {
    const isSelf = !!(AP.state.me && r.user.id === AP.state.me.id);
    return { admin: true, isSelf, editReport: !isSelf && AP.can('tasks.edit_report') };
  }
  function weekGrid(r) {
    return `<div id="wk-board">${boardHtml(r.days, boardCtx(r))}</div>`;
  }

  function kpiGlanceGroup(r) {
    const s = r.summary;
    const t = s.tasks;
    const a = s.attendance;
    return [{
      label: 'این هفته', tone: (a.lateDays || t.urgent) ? 'orange' : 'green',
      tiles: [
        { tone: 'green', icon: 'check', label: 'تکمیل تسک‌ها', valueHtml: `<span class="prk-v">${t.completionPercent == null ? '—' : `${fmt.num(t.completionPercent)}٪`}</span>`, hint: `${fmt.num(t.total)} تسک سررسیدشده` },
        { tone: 'blue', icon: 'clock', label: 'ساعت مفید', valueHtml: glanceDur(a.usefulMinutes), hint: a.expectedMinutes ? `از ${fmt.min(a.expectedMinutes)} مورد انتظار (${a.usefulPercent == null ? '—' : `${fmt.num(a.usefulPercent)}٪`})` : '' },
        { tone: 'orange', icon: 'alert', label: 'روز تأخیر', valueHtml: `<span class="prk-v">${fmt.num(a.lateDays)}</span>`, zero: !a.lateDays },
        { tone: 'red', icon: 'alert', label: 'تسک فوری', valueHtml: `<span class="prk-v">${fmt.num(t.urgent)}</span>`, hint: t.selfUrgent ? `${fmt.num(t.selfUrgent)} توسط خود کارمند` : '', zero: !t.urgent },
        { tone: 'purple', icon: 'clock', label: 'اضافه‌کاری', valueHtml: glanceDur(a.overtimeMinutes), zero: !a.overtimeMinutes },
        { tone: 'gray', icon: 'alert', label: 'بدون گزارش', valueHtml: `<span class="prk-v">${fmt.num(a.noReportDays)}</span>`, hint: 'روز', zero: !a.noReportDays },
      ],
    }];
  }
  function completionCard(r) {
    return `<div class="card">${completionBar(r.summary.tasks)}</div>`;
  }


  // ───────── تابلوی «روزهای هفته» (مشترک بین «وضعیت من» و «برنامه‌ی هفتگیِ پروفایل کارمند») ─────────
  // ۷ کارت (۴ بالا + ۳ پایین) با سه دکمه‌ی فیلتر: روتین / روزانه / فوری (چندانتخابی؛ پیش‌فرض فقط «روزانه»).
  // ترتیبِ نمایش همیشه روتین ← روزانه ← فوری است. دورکاری و تسک واجب (سیستمی) زیرمجموعه‌ی «روزانه» حساب می‌شوند.
  // ctx: { selfUrgent } برای «وضعیت من» (فقط‌خواندنی + ⚡ تسک فوریِ خود کاربر)؛ { admin: true, isSelf, editReport } برای نمای مدیریتی.
  const BOARD_CATS = [
    { key: 'routine', icon: '🔁', label: 'روتین' },
    { key: 'daily', icon: '📌', label: 'روزانه' },
    { key: 'urgent', icon: '⚡', label: 'فوری' },
  ];
  const boardOn = new Set(['daily']);
  const catOf = (t) => { const k = taskKind(t); return k === 'routine' ? 'routine' : (k === 'urgent' ? 'urgent' : 'daily'); };
  // true اگر تغییری اعمال شد (حداقل یک دکمه همیشه روشن می‌ماند)
  function toggleBoardCat(k) {
    if (boardOn.has(k)) { if (boardOn.size === 1) return false; boardOn.delete(k); } else boardOn.add(k);
    return true;
  }

  // وضعیتِ تسک با ایموجی: ✅ انجام شد، ❌ انجام نشد؛ ناقص 🟡؛ هنوز بی‌پاسخِ امروز/آینده ⏳ (روزِ گذشته‌ی بی‌پاسخ = ❌)
  function boardMark(t, d) {
    const past = !d.isToday && !d.isFuture;
    if (t.status === 'done') return ['✅', 'is-done', 'انجام شد'];
    if (t.status === 'partial') return ['🟡', 'is-partial', 'ناقص'];
    if (t.status === 'not_done') return ['❌', 'is-not-done', 'انجام نشد'];
    return past ? ['❌', 'is-not-done', 'بدون پاسخ'] : ['⏳', 'is-pending', 'در انتظار'];
  }

  function boardTask(t, d, ctx) {
    const [emo, cls, label] = boardMark(t, d);
    const reason = t.reasonText || (t.reasonCode ? (REASONS[t.reasonCode] || t.reasonCode) : '');
    const sub = [];
    if (t.isUrgent && t.selfAssigned && t.scheduledStartTime && t.urgentDeadlineTime) sub.push(`زمان: ${esc(t.scheduledStartTime)} تا ${esc(t.urgentDeadlineTime)}`);
    if (t.isUrgent && !t.selfAssigned && t.assignedBy) sub.push(`از طرف ${esc(t.assignedBy)}${t.urgentDeadlineTime ? ` · مهلت ${esc(t.urgentDeadlineTime)}` : ''}`);
    if (t.rescheduleTo) sub.push(`↪ منتقل به ${esc(fmt.date(t.rescheduleTo))}`);
    if (t.source === 'rescheduled' && !t.rescheduleTo) sub.push('↪ منتقل‌شده به این روز');
    if (t.dropped) sub.push('کنارگذاشته‌شده');
    if (t.answeredLate) sub.push('پاسخ دیرهنگام');
    const rv = t.isSystem && t.systemKey === REVIEW_KEY ? t.review || null : null;
    if (rv) sub.push(esc(reviewProgressText(rv)));
    const timed = !!(t.startTime && t.endTime);
    const time = t.status === 'done' && timed ? `<span class="msb-time" title="ساعت انجام">🕒 <bdi dir="ltr">${esc(t.startTime)}–${esc(t.endTime)}</bdi></span>` : '';
    const canEdit = !!(ctx.editReport && t.status === 'done' && t.taskId);
    const edit = canEdit ? `<button type="button" class="msb-mini${timed ? '' : ' is-add'}" data-act="edit-report" aria-label="${timed ? 'ویرایش ساعت و توضیح انجام' : 'افزودن ساعت انجام'}" data-task="${esc(t.taskId)}" data-date="${esc(d.date)}" data-title="${esc(t.title)}" data-start="${esc(t.startTime || '')}" data-end="${esc(t.endTime || '')}" data-note="${esc(t.note || '')}">${timed ? '✎ ویرایش' : '＋ ساعت'}</button>` : '';
    const open = rv && !rv.notYet && ctx.isSelf && AP.can('taskreports.read') ? `<button type="button" class="msb-mini" data-act="open-reviews" data-date="${esc(rv.reviewDate)}">مشاهده‌ی گزارش‌ها</button>` : '';
    const own = ctx.selfUrgent && t.isUrgent && t.selfAssigned && t.status === 'no_answer' && t.taskId
      ? `<button type="button" class="msb-mini" data-act="su-edit" data-task="${esc(t.taskId)}">ویرایش</button><button type="button" class="msb-mini is-del" data-act="su-del" data-task="${esc(t.taskId)}">حذف</button>` : '';
    // ادمین/مالک: ثبت یا تغییر «وضعیت» تسک (مثلاً روز گذشته‌ای که مهلت پاسخ دیرهنگامش تمام شده)؛ تسک سیستمی و روز آینده ندارد
    const canSetStatus = !!(ctx.editReport && t.taskId && !t.isSystem && !d.isFuture);
    const setSt = canSetStatus ? `<button type="button" class="msb-mini" data-act="set-status" aria-label="تغییر وضعیت تسک" data-task="${esc(t.taskId)}" data-date="${esc(d.date)}" data-title="${esc(t.title)}" data-status="${esc(t.status || '')}" data-reason-code="${esc(t.reasonCode || '')}" data-reason-text="${esc(t.reasonText || '')}">⇄ وضعیت</button>` : '';
    const acts = `${edit}${setSt}${open}${own}`;
    return `<li class="msb-task ${cls}${t.isUrgent ? ' is-urgent' : ''}">
      <span class="msb-mark" title="${esc(label)}" aria-hidden="true">${emo}</span><span class="sr-only">${esc(label)}</span>
      <div class="msb-body">
        <div class="msb-title">${t.isSystem ? '🔒 ' : ''}${t.priority === 'high' && !t.isUrgent ? '<span class="msb-hi" title="اولویت بالا">🔺</span>' : ''}${esc(t.title)}</div>
        ${sub.length ? `<div class="msb-sub">${sub.join(' · ')}</div>` : ''}
        ${reason && t.status !== 'done' ? `<div class="msb-reason">${esc(reason)}</div>` : ''}
        ${t.note ? `<div class="msb-sub">توضیح انجام: ${esc(t.note)}</div>` : ''}
        ${time || acts ? `<div class="msb-meta">${time}${acts ? `<span class="msb-own">${acts}</span>` : ''}</div>` : ''}
      </div>
    </li>`;
  }

  function boardFoot(d, ctx) {
    let btns = '';
    if (ctx.admin) {
      const hasReport = (d.tasks || []).some((t) => t.status !== 'no_answer');
      btns = [
        AP.can('tasks.assign_urgent') && !ctx.isSelf ? `<button type="button" class="msb-add" data-act="urgent" data-date="${esc(d.date)}">⚡ تسک فوری</button>` : '',
        AP.can('plan.edit_team') || AP.can('schedule.manage') ? `<button type="button" class="msb-add is-soft" data-act="day-edit" data-date="${esc(d.date)}">✏️ ویرایش برنامه‌ی روز</button>` : '',
        AP.can('reviews.write') && !d.isFuture && hasReport ? `<button type="button" class="msb-add is-soft" data-act="seen" data-date="${esc(d.date)}">${d.review && d.review.reviewed ? 'ویرایش کامنت' : '👁 مشاهده شد'}</button>` : '',
      ].filter(Boolean).join('');
    } else if (ctx.selfUrgent && d.schedule && d.schedule.isWorkingDay && (d.isToday || d.isFuture)) {
      btns = `<button type="button" class="msb-add" data-act="su-add" data-date="${esc(d.date)}">⚡ تسک فوری</button>`;
    }
    return btns ? `<div class="msb-foot">${btns}</div>` : '';
  }

  function boardDay(d, ctx) {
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
        <ul class="msb-list">${list.map((t) => boardTask(t, d, ctx)).join('')}</ul></section>`;
    }).join('');
    const names = BOARD_CATS.filter((c) => boardOn.has(c.key)).map((c) => c.label).join(' / ');
    const empty = `<div class="msb-empty"><span aria-hidden="true">📭</span><span>${multi ? 'تسکی' : `تسک ${esc(names)}ی`} برای این روز ثبت نشده است.</span></div>`;
    const chips = dayChips(d);
    const reviewNote = ctx.admin && d.review && d.review.reviewed
      ? `<div class="msb-reviewed">${icon('check', 14)} مشاهده‌شده توسط سرپرست${d.review.reviews[0] && d.review.reviews[0].comment ? `: «${esc(d.review.reviews[0].comment)}»` : ''}</div>` : '';
    return `<article class="msb-day${d.isToday ? ' is-today' : ''}${d.isFuture ? ' is-future' : ''}${!d.isToday && !d.isFuture ? ' is-past' : ''}" data-date="${esc(d.date)}">
      <header class="msb-head">
        <div class="msb-dn"><span class="msb-wd">${esc(wd)}</span><span class="msb-dt">${esc(dt)}</span></div>
        ${d.isToday ? '<span class="msb-now">امروز</span>' : ''}
        ${shown.length ? `<span class="msb-cnt" title="تسک‌های انجام‌شده">${fmt.num(done)} از ${fmt.num(shown.length)}</span>` : ''}
      </header>
      ${shown.length ? `<div class="msb-bar" role="progressbar" aria-label="پیشرفت ${esc(wd)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><i style="width:${pct}%"></i></div>` : '<div class="msb-bar is-empty"></div>'}
      <div class="msb-card-body">
        ${chips ? `<div class="msb-chips">${chips}</div>` : ''}
        ${dayAttendanceLine(d)}
        ${shown.length ? sections : empty}
        ${reviewNote}
        ${boardFoot(d, ctx)}
      </div>
    </article>`;
  }

  function boardHtml(days, ctx) {
    const c = ctx || {};
    const all = days.flatMap((x) => x.tasks || []);
    const btns = BOARD_CATS.map((k) => {
      const n = all.filter((t) => catOf(t) === k.key).length;
      const on = boardOn.has(k.key);
      return `<button type="button" class="msb-f msb-f-${k.key}${on ? ' is-on' : ''}" data-board-cat="${k.key}" aria-pressed="${on}"><span class="msb-f-ic" aria-hidden="true">${k.icon}</span><span class="msb-f-tx">${k.label}</span><span class="msb-f-n">${fmt.num(n)}</span></button>`;
    }).join('');
    return `<div class="msb-filters" role="group" aria-label="نوع تسک‌های نمایش‌داده‌شده">${btns}</div>
      <div class="msb-grid">${days.map((x) => boardDay(x, c)).join('')}</div>`;
  }

  // اکشن‌های تابلوی روزهای هفته (⚡ تسک فوری، ✏️ ویرایش برنامه‌ی روز، ⇄ وضعیت، ✎ ساعت، مشاهده شد…)؛ مشترک بین «برنامه‌ی هفتگی» پروفایل و صفحه‌ی «برنامه‌ی هفته».
  // بعد از هر موفقیت refresh() صدا زده می‌شود (پیش‌فرض: AP.refresh).
  function bindBoardActions(root, { userId, userName, refresh = () => AP.refresh() }) {
    // اکشن‌های مدیریتی کارت هر روز؛ هر سه پس از موفقیت کل هفته را رفرش می‌کنند (AP.refresh)
    // H5-ب: «مشاهده‌ی گزارش‌ها» ⇒ صفحه‌ی گزارش‌های تیم برای روزِ گزارش‌ها (پارامتر مسیر = تاریخ)
    $$('[data-act="open-reviews"]', root).forEach((b) => b.addEventListener('click', () => AP.go('teamreports', b.dataset.date)));
    $$('[data-act="urgent"]', root).forEach((b) => b.addEventListener('click', () => {
      AP.openUrgentTaskForm(userId, userName, () => refresh(), b.dataset.date);
    }));
    $$('[data-act="schedule"], [data-act="day-edit"]', root).forEach((b) => b.addEventListener('click', async () => {
      // «ویرایش برنامه‌ی روز»: با مجوز plan.edit_team ⇒ ویرایش تسک‌های همان روز (AP.dayTasksEditor)؛ وگرنه فقط ساعت کاری روز
      if (b.dataset.act === 'day-edit' && AP.can('plan.edit_team') && AP.dayTasksEditor) {
        AP.dayTasksEditor.open({ userId, userName, date: b.dataset.date, onClose: () => refresh() });
        return;
      }
      if (!AP.scheduleTab || !AP.scheduleTab.editModal) return;
      try {
        const sr = await AP.api(`/admin/users/${userId}/schedule?from=${b.dataset.date}&to=${b.dataset.date}`);
        const day = (sr.days || [])[0];
        if (!day) { AP.toast('اطلاعات این روز یافت نشد.', true); return; }
        AP.scheduleTab.editModal({ id: userId, fullName: userName }, day, () => refresh());
      } catch (err) { AP.toast(err.message, true); }
    }));
    $$('[data-act="edit-report"]', root).forEach((b) => b.addEventListener('click', () => {
      AP.modal({
        title: `ویرایش ساعت و توضیح: ${b.dataset.title}`,
        body: `<form class="form" id="wk-edit-report">
          <p class="muted">ساعتی که این تسک انجام شده (اختیاری؛ هر دو را خالی بگذارید تا پاک شود). تغییر در گزارش ثبت (audit) می‌ماند.</p>
          <div class="form-grid">
            <label class="field"><span>از ساعت</span><input type="time" name="startTime" value="${esc(b.dataset.start)}" /></label>
            <label class="field"><span>تا ساعت</span><input type="time" name="endTime" value="${esc(b.dataset.end)}" /></label>
          </div>
          <label class="field"><span>توضیح انجام (اختیاری)</span><textarea name="note" rows="3" maxlength="500">${esc(b.dataset.note)}</textarea></label>
          <label class="field"><span>دلیل ویرایش (اختیاری)</span><input name="reason" maxlength="300" /></label>
          <div class="form-msg" role="alert"></div>
          <div class="modal-actions"><button class="btn primary" type="submit">ذخیره</button><button class="btn ghost" type="button" data-cancel>انصراف</button></div>
        </form>`,
        onMount(body, m) {
          const form = $('#wk-edit-report', body);
          $('[data-cancel]', form).addEventListener('click', () => m.close());
          form.addEventListener('submit', async (e) => {
            e.preventDefault();
            const f = AP.formData(form);
            const st = f.startTime || ''; const en = f.endTime || '';
            const msg = $('.form-msg', form);
            if (!!st !== !!en) { msg.textContent = 'ساعت شروع و پایان را با هم وارد کنید (یا هر دو را خالی بگذارید).'; return; }
            if (st && en <= st) { msg.textContent = 'ساعت پایان باید بعد از شروع باشد.'; return; }
            const ok = await AP.attempt(() => AP.api(`/admin/users/${userId}/tasks/${b.dataset.task}/report`, { method: 'PATCH', body: { date: b.dataset.date, startTime: st, endTime: en, note: f.note || '', reason: f.reason || '' } }), 'ذخیره شد.');
            if (ok !== false && ok) { m.close(); refresh(); }
          });
        },
      });
    }));
    $$('[data-act="set-status"]', root).forEach((b) => b.addEventListener('click', () => {
      const cur = ['done', 'partial', 'not_done'].includes(b.dataset.status) ? b.dataset.status : 'done';
      const opts = [['done', '✅ انجام شد'], ['partial', '🟡 ناقص'], ['not_done', '❌ انجام نشد']];
      AP.modal({
        title: `تغییر وضعیت: ${b.dataset.title}`,
        body: `<form class="form" id="wk-set-status">
          <p class="muted">وضعیت این تسک در ${esc(fmt.date(b.dataset.date))} ثبت می‌شود (به‌صورت «پاسخ دیرهنگام»). تغییر در گزارش ثبت (audit) می‌ماند.</p>
          <label class="field"><span>وضعیت</span><select name="status">${opts.map(([v, l]) => `<option value="${v}"${v === cur ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
          <div data-reason-box>
            <label class="field"><span>علت</span><select name="reasonCode"><option value="">انتخاب کنید…</option>${Object.keys(REASONS).map((c) => `<option value="${esc(c)}"${c === b.dataset.reasonCode ? ' selected' : ''}>${esc(REASONS[c])}</option>`).join('')}</select></label>
            <label class="field"><span>توضیح (برای «سایر» حداقل ۵ نویسه)</span><textarea name="reasonText" rows="2" maxlength="300">${esc(b.dataset.reasonText)}</textarea></label>
          </div>
          <label class="field"><span>دلیل تغییر (اختیاری)</span><input name="reason" maxlength="300" /></label>
          <div class="form-msg" role="alert"></div>
          <div class="modal-actions"><button class="btn primary" type="submit">ثبت</button><button class="btn ghost" type="button" data-cancel>انصراف</button></div>
        </form>`,
        onMount(body, m) {
          const form = $('#wk-set-status', body);
          const box = $('[data-reason-box]', form);
          const sync = () => { box.hidden = form.elements.status.value === 'done'; };
          form.elements.status.addEventListener('change', sync); sync();
          $('[data-cancel]', form).addEventListener('click', () => m.close());
          form.addEventListener('submit', async (e) => {
            e.preventDefault();
            const f = AP.formData(form);
            const msg = $('.form-msg', form);
            if (f.status !== 'done') {
              if (!f.reasonCode) { msg.textContent = 'برای «ناقص/انجام نشد» علت را انتخاب کنید.'; return; }
              if (f.reasonCode === 'other' && String(f.reasonText || '').trim().length < 5) { msg.textContent = 'برای علت «سایر» حداقل ۵ نویسه توضیح بنویسید.'; return; }
            }
            const body2 = { date: b.dataset.date, status: f.status, reason: f.reason || '' };
            if (f.status !== 'done') { body2.reasonCode = f.reasonCode; body2.reasonText = f.reasonText || ''; }
            const ok = await AP.attempt(() => AP.api(`/admin/users/${userId}/tasks/${b.dataset.task}/status`, { method: 'PUT', body: body2 }), 'وضعیت ثبت شد.');
            if (ok !== false && ok) { m.close(); refresh(); }
          });
        },
      });
    }));
    $$('[data-act="seen"]', root).forEach((b) => b.addEventListener('click', async () => {
      const res = await AP.askReason({ title: 'مشاهده‌ی گزارش روز', label: 'کامنت برای کارمند (اختیاری)', confirmText: 'ثبت «مشاهده شد»', required: false });
      if (res === null || res === undefined || res === false) return;
      const comment = typeof res === 'string' ? res : (res && res.reason) || '';
      const ok = await AP.attempt(() => AP.api('/admin/report-reviews', { method: 'POST', body: { subjectUserId: userId, reportDate: b.dataset.date, ...(comment ? { comment } : {}) } }), 'ثبت شد.');
      if (ok !== false) refresh();
    }));
  }

  // رندر تابلو داخل host با فیلترهای روتین/روزانه/فوری و اکشن‌ها. r = خروجی GET /admin/users/:id/week
  function mountBoard(host, r, opts = {}) {
    const userId = r.user.id; const userName = r.user.fullName;
    const draw = () => {
      host.innerHTML = boardHtml(r.days, boardCtx(r));
      bindBoardActions(host, { userId, userName, refresh: opts.refresh });
      $$('[data-board-cat]', host).forEach((b) => b.addEventListener('click', () => {
        const k = b.dataset.boardCat;
        if (!toggleBoardCat(k)) return;
        draw();
        const again = $(`[data-board-cat="${k}"]`, host); if (again) again.focus({ preventScroll: true });
      }));
    };
    draw();
  }

  // M2/M3 («وضعیت من»): استفاده‌ی مجدد از همین قطعه‌ها (بدون کپی؛ REASONS برای فهرست علت‌ها در M3)؛ dayCard با { readOnly: true } دکمه‌های مدیریتی را نمی‌سازد.
  AP.weekUi = { kpi, dayCard, planBadge, TASK_STATUS, REASONS, taskKind, dayChips, dayAttendanceLine, boardHtml, toggleBoardCat, boardCtx, bindBoardActions, mountBoard, kpiGlanceGroup };

  AP.view('weekly', {
    skeleton: 'plan',
    perm: 'team.week_view',
    navId: 'employees',
    async render(param) {
      if (!param) throw new Error('کارمندی انتخاب نشده است.');
      const userId = Number(param);
      if (ui.userId !== userId) { ui.userId = userId; ui.start = ''; } // کارمند عوض شد ⇒ برگشت به هفته‌ی جاری
      const r = await AP.api(`/admin/users/${userId}/week${ui.start ? `?start=${encodeURIComponent(ui.start)}` : ''}`);

      const u = r.user;
      const shiftText = u.shift ? `${esc(u.shift.name)} (${esc(u.shift.startTime || '')}–${esc(u.shift.endTime || '')})` : 'بدون شیفت اختصاصی';
      const html = `
        ${AP.glance({
          hero: {
            title: u.fullName, avatarHtml: AP.avatar(u.fullName, 'lg', u.id),
            tagsHtml: `${AP.badge(['admin', 'owner'].includes(u.role) ? 'purple' : u.role === 'manager' ? 'blue' : '', AP.ROLE[u.role])}${AP.badge('', u.department || 'بدون دپارتمان')}${planBadge(r.plan)}${r.summary.closed.allClosed ? AP.badge('', 'ماه بسته (فقط‌خواندنی)') : r.summary.closed.partlyClosed ? AP.badge('', 'بخشی از هفته در ماه بسته') : ''}`,
            metaHtml: `شیفت مؤثر امروز: ${shiftText} · هفته‌ی ${esc(r.week.jalaliStart)} تا ${esc(r.week.jalaliEnd)}`,
            actionsHtml: `<button class="btn ghost small" data-go="profile" data-param="${userId}">→ بازگشت به پروفایل کارمند</button>
              <div class="week-nav" role="group" aria-label="ناوبری هفته">
                <button type="button" class="btn ghost small" data-week-nav="${esc(r.week.prevWeekStart)}">◀ هفته‌ی قبل</button>
                <button type="button" class="btn ghost small" data-week-nav="${esc(r.week.today)}" ${r.week.isCurrentWeek ? 'disabled' : ''}>هفته‌ی جاری</button>
                <button type="button" class="btn ghost small" data-week-nav="${esc(r.week.nextWeekStart)}">هفته‌ی بعد ▶</button>
              </div>
              ${AP.can('team.week_view') ? `<button type="button" class="btn ghost small" data-go="nextplan" data-param="${userId}">📓 برنامه‌ی هفته بعد</button>` : ''}${weekExports(r, userId)}<button type="button" class="btn ghost small" data-print>${icon('download', 14)} چاپ</button>`,
          },
          groups: kpiGlanceGroup(r),
        })}
        ${completionCard(r)}
        ${weekGrid(r)}`;

      return {
        html,
        mount(page) {
          $$('[data-go]', page).forEach((b) => b.addEventListener('click', () => AP.go(b.dataset.go, b.dataset.param)));
          $$('[data-week-nav]', page).forEach((b) => b.addEventListener('click', () => {
            if (b.disabled) return;
            ui.start = b.dataset.weekNav;
            AP.refresh();
          }));
          $$('[data-copy-week]', page).forEach((b) => b.addEventListener('click', async () => {
            try {
              const response = await fetch(AP.buildExportUrl(`/api/admin/users/${userId}/week/export`, { start: r.week.start }, 'txt'), { credentials: 'same-origin' });
              if (!response.ok) throw new Error('دریافت متن ناموفق بود.');
              const text = await response.text();
              if (navigator.clipboard && navigator.clipboard.writeText) await navigator.clipboard.writeText(text);
              else { const area = document.createElement('textarea'); area.value = text; document.body.appendChild(area); area.select(); document.execCommand('copy'); area.remove(); }
              AP.toast('متن برنامه کپی شد.');
            } catch (err) { AP.toast(err.message || 'کپی متن ناموفق بود.', true); }
          }));
          const bindActions = (root) => bindBoardActions(root, { userId, userName: r.user.fullName });
          bindActions(page);
          const boardEl = $('#wk-board', page);
          const bindFilters = () => $$('[data-board-cat]', boardEl).forEach((b) => b.addEventListener('click', () => { // فیلتر روتین/روزانه/فوری
            const k = b.dataset.boardCat;
            if (!AP.weekUi.toggleBoardCat(k)) return;
            boardEl.innerHTML = boardHtml(r.days, boardCtx(r));
            bindActions(boardEl); bindFilters();
            const again = $(`[data-board-cat="${k}"]`, boardEl); if (again) again.focus({ preventScroll: true });
          }));
          if (boardEl) bindFilters();
        },
      };
    },
  });
})();
