// صفحه‌های اصلی: داشبورد، تابلوی زنده، کارمندان، پرونده‌ی کارمند.

(function () {
  'use strict';
  const { $, $$, esc, fmt, icon } = Object.assign({}, window.AP, { icon: (n) => window.AP.icon(n) });
  const AP = window.AP;

  const faD = (v) => window.Jalali.toFaDigits(String(v == null ? '' : v)); // نمایش همه‌ی ارقام فارسی (برای کد پرسنلی و ساعت)
  const emptyBox = (text) => `<div class="empty">${AP.icon('inbox')}${esc(text)}</div>`;

  // ---------- نمودار میله‌ای ۱۴ روز اخیر ----------
  function trendChart(trend) {
    const W = 720, H = 230, padT = 14, padB = 30, padX = 12;
    const max = Math.max(4, ...trend.map((t) => Math.max(t.present, t.late)));
    const niceMax = Math.ceil(max / 2) * 2;
    const step = (W - padX * 2) / trend.length;
    const bw = Math.min(16, step / 3);
    const y = (v) => padT + (H - padT - padB) * (1 - v / niceMax);
    let svg = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="روند حضور ۱۴ روز اخیر">
      <defs><pattern id="bar-late" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect class="pat-bg" width="6" height="6"/><line class="pat-ln" x1="0" y1="0" x2="0" y2="6"/></pattern></defs>`;
    for (let i = 0; i <= 4; i += 1) {
      const v = (niceMax / 4) * i;
      svg += `<line class="grid" x1="${padX}" x2="${W - 36}" y1="${y(v)}" y2="${y(v)}"/>`;
      svg += `<text x="${W - 4}" y="${y(v) + 4}" text-anchor="end">${fmt.num(Math.round(v))}</text>`;
    }
    trend.forEach((t, i) => {
      // راست‌به‌چپ: قدیمی‌ترین روز سمت راست
      const cx = W - 44 - (i + 0.5) * ((W - 44 - padX) / trend.length);
      const tj = window.Jalali.isoToJalali(t.date);
      const day = tj ? window.Jalali.toFaDigits(tj.jd) : '';
      const full = fmt.dateLong(t.date);
      svg += `<g><title>${esc(full)} — حاضر: ${fmt.num(t.present)}، متأخر: ${fmt.num(t.late)}</title>
        <rect class="bar-a" x="${cx - bw - 1}" y="${y(t.present)}" width="${bw}" height="${H - padB - y(t.present)}" rx="4"/>
        <rect class="bar-b" x="${cx + 1}" y="${y(t.late)}" width="${bw}" height="${H - padB - y(t.late)}" rx="4"/>
        <text x="${cx}" y="${H - 10}" text-anchor="middle">${day}</text></g>`;
    });
    return `${svg}</svg>`;
  }

  // ======================================================
  // داشبورد
  // ======================================================
  // «آخرین رویدادها» در داشبورد: برچسب فارسی برای رویدادهای رایج (بقیه با نام خودشان) و رنگ نشان؛ فقط نمایشی
  const ACT_LABEL = {
    admin_panel_login: 'ورود به پنل مدیریت', admin_panel_code_issued: 'صدور کد ورود پنل', admin_panel_logout: 'خروج از پنل مدیریت',
    all_sessions_revoked: 'خروج همه‌ی نشست‌ها', user_sessions_revoked: 'خروج نشست‌های یک کاربر',
    remote_break_start: 'شروع استراحت دورکاری', remote_break_end: 'پایان استراحت دورکاری',
    remote_work_start: 'شروع دورکاری', remote_work_end: 'پایان دورکاری', remote_work_approve: 'تأیید دورکاری', remote_work_reject: 'رد دورکاری',
    remote_work_rejected: 'رد دورکاری', remote_work_batch_approve: 'تأیید گروهی دورکاری', remote_work_adjust: 'اصلاح دورکاری',
    remote_work_manual_create: 'ثبت دستی دورکاری', remote_work_auto_closed: 'بسته‌شدن خودکار دورکاری', remote_work_overlap_decision: 'تصمیم هم‌پوشانی دورکاری',
    manager_alerted_repeated_lateness: 'هشدار تأخیر مکرر به مدیر',
    payroll_viewed: 'مشاهده‌ی حقوق', payroll_exported: 'خروجی حقوق', performance_exported: 'خروجی عملکرد', report_exported: 'خروجی گزارش',
    employee_hourly_rate_changed: 'تغییر نرخ ساعتی', employee_profile_edited: 'ویرایش پروفایل کارمند', supervisor_members_added: 'افزودن عضو به تیم سرپرست', supervisor_team_transferred: 'انتقال تیم سرپرست', supervisor_override_set: 'تنظیم استثنای سرپرست', supervisor_override_cleared: 'حذف استثنای سرپرست', supervisor_deputy_set: 'تعیین جانشین سرپرست', supervisor_deputy_cleared: 'حذف جانشین سرپرست', employee_added: 'افزودن کارمند', employee_added_via_bot: 'افزودن کارمند (بات)', employee_deleted: 'حذف کارمند',
    avatar_updated: 'تغییر عکس پروفایل', avatar_removed: 'حذف عکس پروفایل', avatar_updated_by_admin: 'تغییر عکس توسط ادمین', avatar_removed_by_admin: 'حذف عکس توسط ادمین',
    attendance_record_manually_fixed: 'اصلاح دستی رکورد تردد', attendance_record_manually_created: 'ثبت دستی رکورد تردد', attendance_record_deleted: 'حذف رکورد تردد',
    attendance_segment_manually_edited: 'ویرایش دستی بازه‌ی حضور', attendance_segment_manually_created: 'افزودن دستی بازه‌ی حضور', attendance_segment_deleted: 'حذف بازه‌ی حضور',
    break_record_manually_created: 'ثبت دستی استراحت', break_record_manually_edited: 'ویرایش دستی استراحت', break_record_deleted: 'حذف استراحت',
    record_manually_fixed: 'اصلاح دستی رکورد (بات)', record_auto_marked_incomplete: 'رکورد خودکار ناقص شد', record_auto_marked_non_working_day: 'روز غیرکاری خودکار ثبت شد',
    check_in: 'ثبت ورود', check_out: 'ثبت خروج', re_check_in: 'ورود مجدد', check_in_with_permission: 'ورود با اجازه', check_in_blocked: 'ورود مسدود شد', check_out_blocked: 'خروج مسدود شد',
    check_in_late_limit_warning: 'هشدار سقف تأخیر', attendance_rejected_ip: 'ورود از IP غیرمجاز', attendance_allowed_via_mission: 'ورود با ماموریت', attendance_allowed_via_location: 'تردد با لوکیشن', location_verified: 'لوکیشن تأیید شد', location_rejected: 'لوکیشن رد شد', work_location_added: 'افزودن محدوده‌ی لوکیشن', work_location_updated: 'ویرایش محدوده‌ی لوکیشن', work_location_removed: 'حذف محدوده‌ی لوکیشن', attendance_allowed_via_pending_mission: 'ورود با ماموریت در انتظار',
    checkin_permission_requested: 'درخواست اجازه‌ی ورود',
    leave_requested: 'درخواست مرخصی', mission_requested: 'درخواست ماموریت', leave_request_created: 'ثبت درخواست مرخصی', leave_request_approved: 'تأیید درخواست مرخصی', leave_request_rejected: 'رد درخواست مرخصی',
    leave_request_created_by_admin: 'ثبت مرخصی توسط ادمین', leave_request_edited_by_admin: 'ویرایش مرخصی توسط ادمین', leave_request_deleted_by_admin: 'حذف مرخصی توسط ادمین',
    mission_cancelled: 'لغو ماموریت', mission_self_decided: 'تصمیم ماموریت توسط خود فرد', mission_time_adjusted: 'اصلاح زمان ماموریت', mission_started_now: 'شروع ماموریت', mission_ended_now: 'پایان ماموریت', mission_auto_ended: 'پایان خودکار ماموریت',
    leave_type_created: 'ایجاد نوع مرخصی', leave_type_updated: 'ویرایش نوع مرخصی', leave_type_deleted: 'حذف نوع مرخصی', leave_balance_entitlement_set: 'تنظیم سهم مرخصی', leave_balance_adjusted: 'اصلاح مانده‌ی مرخصی',
    record_dispute_submitted: 'ثبت اعتراض', record_dispute_message_sent: 'پیام جدید اعتراض', record_dispute_reopened_by_user: 'بازگشایی اعتراض', record_dispute_closed_by_user: 'بستن اعتراض', dispute_resolved: 'رسیدگی به اعتراض', dispute_message_sent: 'پاسخ به اعتراض',
    month_closed: 'بستن ماه', month_reopened: 'بازگشایی ماه', closed_month_adjustment: 'اصلاح ماه بسته',
    settings_updated: 'تغییر تنظیمات', settings_reset: 'بازنشانی تنظیمات', holidays_imported: 'وارد کردن تعطیلات', holiday_added: 'افزودن تعطیلی', holiday_updated: 'ویرایش تعطیلی', holiday_removed: 'حذف تعطیلی',
    daily_report_submitted: 'ارسال گزارش روزانه', task_report_sent: 'ارسال گزارش تسک', report_reviewed: 'بررسی گزارش', task_answer_undone: 'بازگردانی پاسخ تسک', task_done_note_edited: 'ویرایش یادداشت تسک',
    weekly_plan_changed: 'تغییر برنامه‌ی هفتگی', weekly_plan_submitted: 'ثبت برنامه‌ی هفتگی', weekly_plan_supervisor_comment: 'نظر سرپرست روی برنامه',
    urgent_task_assigned: 'ارجاع تسک فوری', urgent_task_removed: 'حذف تسک فوری', self_urgent_task_added: 'افزودن تسک فوری شخصی', self_urgent_task_edited: 'ویرایش تسک فوری شخصی', self_urgent_task_removed: 'حذف تسک فوری شخصی',
    plan_access_closed: 'بستن دسترسی برنامه', plan_access_opened: 'باز کردن دسترسی برنامه', plan_access_removed: 'برداشتن تنظیم دسترسی برنامه', plan_gate_exemption_granted: 'معافیت از قفل برنامه', plan_gate_exemption_used: 'استفاده از معافیت برنامه',
    ai_assistant_query: 'پرسش از تحلیلگر هوشمند', ai_action_executed: 'اجرای اقدام هوشمند', ai_action_cancelled: 'لغو اقدام هوشمند',
    audit_archived: 'آرشیو گزارش رویدادها', historical_data_purged: 'پاکسازی داده‌های قدیمی', system_reset: 'بازنشانی سیستم', system_reset_failed: 'بازنشانی سیستم ناموفق',
    owner_promoted: 'ارتقا به مالک', owner_created: 'ایجاد مالک', admin_bootstrapped_via_script: 'ساخت ادمین با اسکریپت',
  };
  // آیکن دسته‌ی رویداد (فقط نمایشی)
  function actIcon(action) {
    const a = String(action || '').toLowerCase();
    if (/login|logout|session|code_issued|bootstrap|owner/.test(a)) return '🔐';
    if (/payroll|hourly|rate/.test(a)) return '💰';
    if (/remote/.test(a)) return '🏠';
    if (/leave|mission/.test(a)) return '🏖';
    if (/dispute/.test(a)) return '💬';
    if (/attendance|check_|record|segment|break/.test(a)) return '🕒';
    if (/task|plan|report/.test(a)) return '📋';
    if (/employee|user|avatar/.test(a)) return '👤';
    if (/ai_/.test(a)) return '🤖';
    if (/setting|holiday|month|system|archive|purge/.test(a)) return '⚙️';
    return '🔔';
  }
  // «امروز ۱۵:۱۴» برای رویدادهای امروز؛ وگرنه «۱۴۰۵/۰۸/۲۲ ۱۵:۱۴»
  function actTime(v) {
    const s = fmt.dateTime(v);
    const now = fmt.dateTime(new Date().toISOString()).split(' ');
    const parts = s.split(' ');
    return parts.length === 2 && parts[0] === now[0] ? `امروز ${parts[1]}` : s;
  }
  function actTone(action) {
    const a = String(action || '').toLowerCase();
    if (/delet|remov|reject|revok|reset|purge|fail|denied|block|lock/.test(a)) return 'red';
    if (/alert|late|warn|suspic|overtime|expire/.test(a)) return 'yellow';
    if (/creat|add|approv|import|grant|restor|login|open|issued|start/.test(a)) return 'green';
    if (/updat|chang|edit|set|assign|move|sync|export|end/.test(a)) return 'blue';
    return 'gray';
  }

  const dashboardUi = { demo: false };
  AP.view('dashboard', {
    skeleton: 'page', // شکل skeleton هنگام بارگذاری (S5-9c)
    perm: 'dashboard.read',
    nav: { icon: 'dashboard', label: 'داشبورد', group: 'نمای کلی' },
    async render() {
      const [dReal, inbox] = await Promise.all([AP.api('/admin/overview'), AP.api('/admin/inbox')]);
      const demo = dashboardUi.demo && AP.isOwnerMe();
      const d = demo ? {
        ...dReal,
        totals: { employees: 18, present: 13, onBreak: 2, checkedOut: 2, absent: 1, onLeave: 2, late: 3, incomplete: 1, holiday: false },
        trend: dReal.trend,
      } : dReal;
      const t = d.totals;
      const attnTotal = (t.absent || 0) + (t.late || 0) + (t.incomplete || 0);
      const glance = AP.glance({
        hero: {
          title: `سلام ${demo ? 'مدیر عزیز' : AP.state.me.fullName} 😊`,
          demo,
          icon: 'dashboard',
          metaHtml: demo ? 'داده‌ی نمایشی برای معرفی صفحه' : `وضعیت امروز، ${esc(fmt.dateFull(d.date))}${t.holiday ? ' — امروز تعطیل رسمی است' : ''}`,
          actionsHtml: `${demo ? '' : `${d.pending.leave ? `<button class="btn ghost small" data-go="leave">${icon('leave')} ${fmt.num(d.pending.leave)} درخواست</button>` : ''}
            ${d.pending.disputes ? `<button class="btn ghost small" data-go="disputes">${icon('disputes')} ${fmt.num(d.pending.disputes)} اعتراض</button>` : ''}`}
            ${AP.isOwnerMe() ? `<button class="btn ${demo ? 'primary' : 'ghost'} small" id="dash-demo" title="نمایش نمونه‌ی داده برای معرفی صفحه">${demo ? 'بازگشت به داده‌ی واقعی' : 'نمونه'}</button>` : ''}`,
        },
        groups: [
          {
            label: 'وضعیت امروز', tone: 'blue',
            tiles: [
              { tone: 'blue', icon: 'employees', label: 'کارمند فعال', valueHtml: `<span class="prk-v">${fmt.num(t.employees)}</span>`, go: 'employees' },
              { tone: 'green', icon: 'in', label: 'حاضر', valueHtml: `<span class="prk-v">${fmt.num(t.present)}</span>`, zero: !t.present, go: 'live', spark: (d.trend || []).slice(-16).map((x) => Math.max(0, Number(x.present) || 0) / Math.max(1, t.employees)) },
              { tone: 'orange', icon: 'coffee', label: 'در استراحت', valueHtml: `<span class="prk-v">${fmt.num(t.onBreak)}</span>`, zero: !t.onBreak, go: 'live' },
              { tone: 'purple', icon: 'out', label: 'خروج‌کرده', valueHtml: `<span class="prk-v">${fmt.num(t.checkedOut)}</span>`, zero: !t.checkedOut, go: 'live' },
              { tone: 'blue', icon: 'leave', label: 'مرخصی', valueHtml: `<span class="prk-v">${fmt.num(t.onLeave)}</span>`, zero: !t.onLeave, go: 'live' },
            ],
          },
          {
            label: 'توجه', tone: attnTotal ? 'orange' : 'gray', count: attnTotal,
            tiles: [
              { tone: 'red', icon: 'alert', label: 'غایب', valueHtml: `<span class="prk-v">${fmt.num(t.absent)}</span>`, zero: !t.absent, go: 'live' },
              { tone: 'orange', icon: 'clock', label: 'تأخیر', valueHtml: `<span class="prk-v">${fmt.num(t.late)}</span>`, zero: !t.late, go: 'live', spark: (d.trend || []).slice(-16).map((x) => Math.max(0, Number(x.late) || 0) / Math.max(1, t.employees)) },
              { tone: 'red', icon: 'alert', label: 'ناقص', valueHtml: `<span class="prk-v">${fmt.num(t.incomplete)}</span>`, zero: !t.incomplete, go: 'live' },
            ],
          },
        ],
      });
      const inboxMeta = { leave: ['مرخصی', 'leaveQueue'], mission: ['مأموریت', 'leaveQueue'], remoteWork: ['دورکاری', 'remote'], dispute: ['اعتراض', 'disputes'], checkinPermission: ['اجازه ورود', 'checkin_permissions'], reportReview: ['مرور گزارش تیم', 'teamreports'] };
      const canDecide = (key) => ({ leave: AP.can('leave.approve') || AP.can('leave.approve.hr'), mission: AP.can('leave.approve') || AP.can('leave.approve.hr'), remoteWork: AP.can('remote_work.review'), dispute: AP.can('disputes.resolve'), checkinPermission: AP.can('checkin_permissions.decide'), reportReview: AP.can('reviews.write') })[key];
      const inboxRows = Object.entries(inboxMeta).map(([key, [label, go]]) => {
        const bucket = inbox[key] || {}; const items = bucket.items || [];
        const actions = (item) => !canDecide(key) ? '' : `<span class="inbox-actions">${key === 'reportReview' ? `<button class="btn ghost small" data-inbox-action="approve" data-kind="${key}" data-id="${item.id}" data-user="${item.userId}" data-date="${item.reportDate || ''}">ثبت مشاهده</button>` : `<button class="btn ghost small" data-inbox-action="approve" data-kind="${key}" data-id="${item.id}">تأیید</button><button class="btn danger small" data-inbox-action="reject" data-kind="${key}" data-id="${item.id}">رد</button>`}</span>`;
        const total = Number(bucket.count || 0);
        const html = `<div class="inbox-group${total ? '' : ' is-empty'}"><div class="inbox-head"><span class="inbox-label">${label}</span><span class="inbox-count" data-inbox-count>${fmt.num(total)}</span><button class="btn ghost small" data-go="${go}">بررسی</button></div>${items.map((item) => `<div class="inbox-item" data-inbox-row><span class="inbox-name">${esc(item.name)}</span>${actions(item)}</div>`).join('')}</div>`;
        return { total, label, go, html };
      });
      const inboxTotal = Object.keys(inboxMeta).reduce((s, k) => s + Number((inbox[k] || {}).count || 0), 0);
      const html = `
        ${glance}

        <div class="card inbox-card" data-widget="inbox"><div class="view-header"><div><h3>منتظر تصمیم شما</h3><div class="sub">${inboxTotal ? `${fmt.num(inboxTotal)} مورد برای بررسی` : 'همه‌چیز مرتب است'}</div></div></div><div class="inbox-body"><div class="inbox-grid">${inboxRows.filter((g) => g.total).map((g) => g.html).join('')}</div>${inboxRows.some((g) => !g.total) ? `<div class="inbox-quiet" aria-label="بخش‌های بدون مورد"><div class="inbox-quiet-title">بدون مورد</div>${inboxRows.filter((g) => !g.total).map((g) => `<button class="inbox-quiet-item" type="button" data-go="${g.go}"><span>${g.label}</span><b>${fmt.num(0)}</b></button>`).join('')}</div>` : ''}</div></div>

        <div class="grid-2" data-widget="trend">
          <div class="card card--primary"><h3>روند حضور ۱۴ روز اخیر</h3>
            <div class="legend"><span><i class="lg-a"></i>حاضر</span><span><i class="lg-b"></i>ورود با تأخیر</span></div>
            ${trendChart(d.trend)}</div>

          <div class="card"><h3>حضور امروز به تفکیک دپارتمان</h3>
            ${d.departments.length ? d.departments.map((x) => `
              <div class="hbar"><div class="hbar-top"><span>${esc(x.name)}</span><span>${fmt.num(x.present)} از ${fmt.num(x.total)}</span></div>
              <div class="hbar-track"><div class="hbar-fill" data-progress="${x.total ? Math.round((x.present / x.total) * 100) : 0}"></div></div></div>`).join('') : emptyBox('دپارتمانی ثبت نشده است.')}
          </div>
        </div>

        <div class="grid-2 mt" data-widget="late">
          <div class="card"><h3>بیشترین تأخیر در ۳۰ روز اخیر</h3>
            ${d.topLate.length ? `<ol class="rank-list">${d.topLate.map((x, i) => `
              <li class="rank-row"><span class="rank-no" aria-hidden="true">${fmt.num(i + 1)}</span>
              <div class="rank-main"><div class="rank-top"><a class="u-link-inherit rank-name" href="#/profile/${x.userId}">${esc(x.fullName)}</a><span class="rank-val">${fmt.num(x.count)} بار · ${fmt.min(x.minutes)}</span></div>
              <div class="hbar-track rank-track"><div class="hbar-fill rank-fill" data-progress="${Math.max(6, Math.round((x.count / Math.max(1, d.topLate[0].count)) * 100))}"></div></div></div></li>`).join('')}</ol>` : emptyBox('تأخیری ثبت نشده است. 🎉')}
          </div>

          <div class="card"><h3>${AP.can('audit.read') ? 'آخرین رویدادها' : 'ساعت کاری'}</h3>
            ${AP.can('audit.read') ? ((d.recentActivity || []).length ? `<div class="act-list">${(d.recentActivity || []).slice(0, 6).map((r) => `
              <div class="act-item act-item--${actTone(r.action)}" title="${esc(r.action)}"><span class="act-ico" aria-hidden="true">${actIcon(r.action)}</span>
                <div class="act-main"><b class="act-title">${ACT_LABEL[r.action] ? esc(ACT_LABEL[r.action]) : `<span class="ltr">${esc(r.action)}</span>`}</b>
                  <span class="act-sub"><span class="act-who">${esc(r.userFullName || 'سیستم')}</span>${r.targetFullName ? `<span class="act-arrow" aria-hidden="true">←</span><span class="act-who">${esc(r.targetFullName)}</span>` : ''}<span class="act-sep" aria-hidden="true">·</span><time class="act-time" dir="ltr">${esc(actTime(r.occurred_at))}</time></span></div></div>`).join('')}</div>
              <div class="mt"><button class="btn ghost small" data-go="audit">مشاهده‌ی همه</button></div>` : emptyBox('رویدادی ثبت نشده است.'))
              : `<div class="kv"><div class="kv-row"><span>شروع کار</span><span class="ltr">${esc(d.settings.workDayStart)}</span></div>
                 <div class="kv-row"><span>پایان کار</span><span class="ltr">${esc(d.settings.workDayEnd)}</span></div>
                 <div class="kv-row"><span>مهلت تأخیر</span><span>${fmt.num(d.settings.lateCheckinGraceMinutes)} دقیقه</span></div></div>`}
          </div>
        </div>`;
      return {
        html,
        mount(page) {
          page.addEventListener('click', async (event) => {
            const button = event.target.closest('[data-inbox-action]'); if (!button || button.disabled) return;
            const { kind, id, user, date } = button.dataset; const reject = button.dataset.inboxAction === 'reject';
            const reason = reject ? await AP.askReason({ title: 'رد درخواست', confirmText: 'رد', danger: true }) : '';
            if (reject && reason === null) return;
            const routes = { leave: `/admin/leave-requests/${id}/${reject ? 'reject' : 'approve'}`, mission: `/admin/leave-requests/${id}/${reject ? 'reject' : 'approve'}`, remoteWork: `/admin/remote-work/${id}/${reject ? 'reject' : 'approve'}`, dispute: `/admin/disputes/${id}/${reject ? 'reopen' : 'resolve'}`, checkinPermission: `/admin/checkin-permissions/${id}/decide`, reportReview: '/admin/report-reviews' };
            const body = kind === 'checkinPermission' ? { decision: reject ? 'reject' : 'approve', note: reason || undefined } : kind === 'remoteWork' ? { reviewNote: reason || undefined } : kind === 'reportReview' ? { subjectUserId: Number(user), reportDate: date } : { note: reason || undefined };
            const row = button.closest('[data-inbox-row]');
            try { button.disabled = true; await AP.api(routes[kind], { method: 'POST', body }); row?.remove(); AP.toast(reject ? 'رد شد.' : 'ثبت شد.'); AP.api('/admin/inbox').then((next) => { const b = next[kind] || {}; const group = row?.closest('.inbox-group'); const count = group?.querySelector('[data-inbox-count]'); if (count) count.textContent = fmt.num(b.count || 0); group?.classList.toggle('is-empty', !(b.count || 0)); }); } catch (err) { button.disabled = false; AP.toast(err.message, true); }
          });
          $$('[data-go]', page).forEach((b) => b.addEventListener('click', () => AP.go(b.dataset.go, b.dataset.param)));
          AP.glance.mount(page);
          packInbox($('.inbox-grid', page));
          const demoBtn = $('#dash-demo', page); if (demoBtn) demoBtn.addEventListener('click', () => { dashboardUi.demo = !dashboardUi.demo; AP.refresh(); });
          const timer = setInterval(() => { if (!document.hidden) AP.refresh(); }, 60000);
          AP.onLeave = () => clearInterval(timer);
        },
      };
    },
  });

  // کارت‌های «منتظر تصمیم شما» ارتفاع‌های متفاوتی دارند؛ هر کارت به اندازه‌ی ارتفاعش ردیف ۱px می‌گیرد
  // تا کارت بعدی زیر کوتاه‌ترین ستون بنشیند. با تأیید/رد یا تغییر عرض دوباره حساب می‌شود.
  function packInbox(grid) {
    if (!grid || !window.ResizeObserver) return;
    const observer = new ResizeObserver((entries) => entries.forEach(({ target }) => {
      const gap = parseFloat(getComputedStyle(target).marginBottom) || 0;
      target.style.gridRowEnd = `span ${Math.ceil(target.offsetHeight + gap)}`;
    }));
    grid.classList.add('is-packed');
    Array.from(grid.children).forEach((group) => observer.observe(group, { box: 'border-box' }));
  }

  // ======================================================
  // تابلوی زنده
  // ======================================================
  AP.view('live', {
    skeleton: 'table', // شکل skeleton هنگام بارگذاری (S5-9c)
    perm: 'dashboard.read',
    nav: { icon: 'live', label: 'تابلوی زنده امروز', group: 'نمای کلی' },
    async render(param) {
      const data = await AP.api('/admin/live');
      const rows = data.rows;
      const withKey = rows.map((r) => ({ ...r, late: !!(r.summary && r.summary.lateMinutes > 0 && r.record && r.record.check_in_time) }));
      const filters = [
        ['all', 'همه', withKey.length],
        ['present', 'حاضر', withKey.filter((r) => r.state === 'present').length],
        ['on_break', 'در استراحت', withKey.filter((r) => r.state === 'on_break').length],
        ['checked_out', 'خارج شده', withKey.filter((r) => r.state === 'checked_out').length],
        ['absent', 'غایب / نیامده', withKey.filter((r) => r.state === 'absent').length],
        ['leave', 'مرخصی', withKey.filter((r) => r.state === 'leave').length],
        ['late', 'متأخر', withKey.filter((r) => r.late).length],
        ['incomplete', 'ناقص', withKey.filter((r) => r.state === 'incomplete').length],
      ];
      let active = filters.some((f) => f[0] === param) ? param : 'all';
      let q = '';
      const byState = (k) => withKey.filter((r) => r.state === k).length;
      const lateCount = withKey.filter((r) => r.late).length;
      const attnTotal = byState('absent') + lateCount + byState('incomplete');
      const glance = AP.glance({
        hero: {
          title: 'تابلوی زنده',
          icon: 'live',
          metaHtml: `${esc(fmt.dateLong(data.date))} · به‌روزرسانی خودکار هر ۳۰ ثانیه`,
          actionsHtml: '<input id="live-q" class="search-short" type="search" placeholder="جستجوی نام…" aria-label="جستجوی نام" />',
        },
        groups: [
          {
            label: 'وضعیت امروز', tone: 'green',
            tiles: [
              { tone: 'green', icon: 'in', label: 'حاضر', valueHtml: `<span class="prk-v">${fmt.num(byState('present'))}</span>`, zero: !byState('present') },
              { tone: 'orange', icon: 'coffee', label: 'در استراحت', valueHtml: `<span class="prk-v">${fmt.num(byState('on_break'))}</span>`, zero: !byState('on_break') },
              { tone: 'purple', icon: 'out', label: 'خارج‌شده', valueHtml: `<span class="prk-v">${fmt.num(byState('checked_out'))}</span>`, zero: !byState('checked_out') },
              { tone: 'blue', icon: 'leave', label: 'مرخصی', valueHtml: `<span class="prk-v">${fmt.num(byState('leave'))}</span>`, zero: !byState('leave') },
            ],
          },
          {
            label: 'توجه', tone: attnTotal ? 'orange' : 'gray', count: attnTotal,
            tiles: [
              { tone: 'red', icon: 'alert', label: 'غایب', valueHtml: `<span class="prk-v">${fmt.num(byState('absent'))}</span>`, zero: !byState('absent') },
              { tone: 'orange', icon: 'clock', label: 'تأخیر', valueHtml: `<span class="prk-v">${fmt.num(lateCount)}</span>`, zero: !lateCount },
              { tone: 'red', icon: 'alert', label: 'ناقص', valueHtml: `<span class="prk-v">${fmt.num(byState('incomplete'))}</span>`, zero: !byState('incomplete') },
            ],
          },
        ],
      });

      const html = `
        ${glance}
        <div class="chips" id="live-chips"></div>
        <div class="card card--primary flush"><div class="table-wrap"><table>
          <thead><tr><th>کارمند</th><th>وضعیت</th><th>ورود</th><th>خروج</th><th>ساعت مفید</th><th>استراحت</th><th>IP ورود</th><th>عملیات</th></tr></thead>
          <tbody id="live-body"></tbody></table></div></div>`;

      return {
        html,
        mount(page) {
          const body = $('#live-body', page);
          const chips = $('#live-chips', page);
          const matches = (r) => {
            if (active === 'late' && !r.late) return false;
            if (active !== 'all' && active !== 'late' && r.state !== active) return false;
            return !q || r.user.fullName.toLowerCase().includes(q);
          };
          const draw = () => {
            chips.innerHTML = filters.map(([k, l, c]) => `<button class="chip ${k === active ? 'active' : ''}" data-f="${k}">${esc(l)}<b>${fmt.num(c)}</b></button>`).join('');
            const list = withKey.filter(matches);
            body.innerHTML = list.length ? list.map((r) => {
              const rec = r.record;
              return `<tr>
                <td><a class="cell-user u-link-inherit" href="#/profile/${r.user.id}">${AP.avatar(r.user.fullName, 'sm', r.user.id)}
                  <span><b>${esc(r.user.fullName)}</b><small>${esc(r.user.department || '—')}</small></span></a></td>
                <td>${AP.stateBadge(r.state)} ${r.late ? AP.badge('late', `تأخیر ${fmt.min(r.summary.lateMinutes)}`) : ''} ${r.onMission ? AP.badge('mission', 'مأموریت') : ''}</td>
                <td class="num">${rec && rec.check_in_time ? fmt.clock(rec.check_in_time) : '—'} ${rec && rec.segmentCount > 1 ? AP.badge('purple', `${fmt.num(rec.segmentCount)} نوبت`) : ''}</td>
                <td class="num">${rec && rec.check_out_time ? fmt.clock(rec.check_out_time) : '—'}</td>
                <td class="num">${r.summary && r.summary.effectiveMinutes != null ? fmt.min(r.summary.effectiveMinutes) : '—'}${rec && rec.check_in_time && !rec.check_out_time && r.summary && r.summary.effectiveMinutes != null ? ' <span class="live-dot" role="img" aria-label="تا این لحظه؛ هنوز خروج نزده" title="تا این لحظه؛ هنوز خروج نزده"></span>' : ''}</td>
                <td class="num">${r.state === 'on_break' ? 'از ' + fmt.clock(r.openBreak.start_time) : r.breakMinutes ? fmt.min(r.breakMinutes) : '—'}</td>
                <td><span class="ltr muted">${esc(rec && rec.check_in_ip ? String(rec.check_in_ip).replace(/^::ffff:/i, '') : '—')}</span></td>
                <td><div class="row-actions">
                  ${AP.can('records.edit') ? (rec ? `<button class="btn ghost small" data-rec="${rec.id}">رکورد</button>`
                    : `<button class="btn ghost small" data-new="${r.user.id}">ثبت دستی</button>`) : ''}
                  ${r.user.telegramUserId && AP.can('users.message') ? `<button class="btn ghost small" data-msg="${r.user.id}" title="ارسال پیام تلگرام">${AP.icon('mail')}</button>` : ''}
                </div></td></tr>`;
            }).join('') : `<tr><td colspan="8">${emptyBox('موردی برای نمایش نیست.')}</td></tr>`;
          };
          draw();
          chips.addEventListener('click', (e) => { const b = e.target.closest('[data-f]'); if (b) { active = b.dataset.f; draw(); } });
          $('#live-q', page).addEventListener('input', (e) => { q = e.target.value.trim().toLowerCase(); draw(); });
          body.addEventListener('click', (e) => {
            const rec = e.target.closest('[data-rec]');
            const nw = e.target.closest('[data-new]');
            const msg = e.target.closest('[data-msg]');
            if (rec) AP.openRecord(rec.dataset.rec);
            if (nw) AP.openCreateRecord({ userId: nw.dataset.new, date: data.date });
            if (msg) AP.openMessage(msg.dataset.msg);
          });
          const timer = setInterval(async () => {
            if (document.hidden || document.querySelector('.modal-backdrop')) return;
            const here = AP.currentRoute.id === 'live';
            if (here) AP.go('live', active === 'all' ? null : active);
          }, 30000);
          AP.onLeave = () => clearInterval(timer);
        },
      };
    },
  });

  // ======================================================
  // کارمندان
  // ======================================================
  function employeeFormFields(u, users) {
    const managers = users.filter((x) => ['manager', 'admin', 'owner'].includes(x.role) && x.isActive && (!u || x.id !== u.id));
    return `
      <div class="form-grid">
        <label class="field"><span>نام و نام‌خانوادگی</span><input name="fullName" required value="${esc(u ? u.fullName : '')}" /></label>
        <label class="field"><span>کد پرسنلی</span><input name="personnelCode" value="${esc(u ? u.personnelCode || '' : '')}" /></label>
        <label class="field"><span>دپارتمان</span><input name="department" list="dept-list" value="${esc(u ? u.department || '' : '')}" />
          <datalist id="dept-list">${[...new Set(users.map((x) => x.department).filter(Boolean))].map((d) => `<option value="${esc(d)}">`).join('')}</datalist></label>
        <label class="field"><span>نقش</span><select name="role">
          ${Object.entries(AP.ROLE)
            // owner از پنل قابل تعیین نیست؛ نقش admin فقط برای دارنده‌ی مجوز admins.manage (owner) قابل انتخاب است. نقش فعلیِ خود کاربر همیشه دیده می‌شود.
            .filter(([k]) => (u && u.role === 'demo' ? k === 'demo'
              : k === 'demo' ? !u && AP.can('admins.manage')
                : (u && u.role === k) || (k !== 'owner' && (k !== 'admin' || AP.can('admins.manage')))))
            .map(([k, v]) => `<option value="${k}" ${u && u.role === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
        <label class="field"><span>سرپرست مستقیم</span><select name="managerId"><option value="">— ندارد —</option>
          ${managers.map((m) => `<option value="${m.id}" ${u && u.managerId === m.id ? 'selected' : ''}>${esc(m.fullName)}</option>`).join('')}</select></label>
        <label class="field"><span>آیدی عددی تلگرام</span><input name="telegramUserId" class="ltr" inputmode="numeric" value="${esc(u ? u.telegramUserId || '' : '')}" /></label>
        ${u && AP.can('users.write') ? `<label class="field"><span>نرخ ساعتی (هزار تومان)</span><input name="hourlyRateKt" class="ltr" inputmode="numeric" autocomplete="off" disabled placeholder="در حال بارگذاری…" /></label><label class="field"><span>کسر ماهانه‌ی حق بیمه (تومان)</span><input name="insuranceDeductionToman" class="ltr" inputmode="numeric" autocomplete="off" disabled placeholder="در حال بارگذاری…" /></label><label class="field"><span>ایمیل در دیدار (برای پورسانت فروش؛ خالی = بدون پورسانت)</span><input name="didarEmail" class="ltr" type="email" autocomplete="off" disabled placeholder="در حال بارگذاری…" /></label><label class="field full u-full"><span>نرخ و بیمه از این تاریخ اعمال شود (اختیاری؛ خالی = از ابتدای ماه جاری. برای اعمال روی ماه‌های قبل تاریخ قدیمی‌تر بگذارید)</span><input type="date" name="rateEffectiveFrom" class="ltr" /></label>` : ''}
        ${u ? `<label class="check-row full u-full"><input type="checkbox" name="isActive" ${u.isActive ? 'checked' : ''} /> حساب فعال است</label>` : ''}
      </div>`;
  }
  AP.employeeFormFields = employeeFormFields;

  AP.view('employees', {
    skeleton: 'table', // شکل skeleton هنگام بارگذاری (S5-9c)
    perm: 'users.read',
    nav: { icon: 'employees', label: 'کارمندان', group: 'کارمندان و تردد' },
    async render() {
      // چیدمان پیش‌فرض: مدیریت (مالک/ادمین/منابع انسانی) ← سرپرست‌ها ← کارمندان ساده؛ داخل هر گروه الفبایی
      const ROLE_ORDER = { owner: 0, admin: 0, hr: 1, manager: 2 };
      // حساب‌های دمو در فهرست دیده می‌شوند (برای مدیریت) ولی در آمار و منوهای انتخاب کارمند نه
      const demoUsers = AP.can('admins.manage') ? (await AP.api('/admin/users?demo=1')).filter((u) => u.role === 'demo') : [];
      const users = [...(await AP.loadUsers(true)), ...demoUsers].sort((a, b) => (ROLE_ORDER[a.role] ?? 3) - (ROLE_ORDER[b.role] ?? 3) || String(a.fullName).localeCompare(String(b.fullName), 'fa'));
      const byId = new Map(users.map((u) => [u.id, u]));
      const depts = [...new Set(users.map((u) => u.department).filter(Boolean))];
      const staff = users.filter((u) => u.role !== 'demo');
      const actU = staff.filter((u) => u.isActive);
      const SEARCH_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>';
      const html = `
        <div class="emp-v2">
        ${AP.glance({
          hero: {
            title: 'کارمندان', icon: 'employees',
            metaHtml: `${fmt.num(staff.length)} نفر ثبت‌شده`,
            actionsHtml: `<span id="emp-export" class="header-actions"></span>${AP.can('users.write') ? `<button class="btn primary small" id="add-emp">${icon('plus')} افزودن کارمند</button>` : ''}`,
          },
          groups: [{
            label: 'امروز', tone: 'blue',
            tiles: [
              { tone: 'brand', icon: 'employees', label: 'کل', valueHtml: `<span class="prk-v">${fmt.num(staff.length)}</span>`, hint: 'کارمند' },
              { tone: 'green', icon: 'check', label: 'فعال', valueHtml: `<span class="prk-v">${fmt.num(actU.length)}</span>`, hint: `${fmt.num(staff.length - actU.length)} غیرفعال` },
              ...[['blue', 'in', 'داخل شرکت', 'checked_in'], ['purple', 'out', 'خارج‌شده', 'checked_out'], ['red', 'alert', 'غایب', 'not_checked_in']].map(([tn, ic, lb, st]) => {
                const n = actU.filter((u) => u.todayStatus === st).length;
                return { tone: tn, icon: ic, label: lb, valueHtml: `<span class="prk-v">${fmt.num(n)}</span>`, hint: 'نمایش لیست', zero: !n, go: st };
              }),
            ],
          }],
        })}
        <div class="card emp-drill" id="emp-drill" role="region" aria-live="polite" hidden></div>
        <div class="emp-toolbar">
          <label class="emp-search">${SEARCH_SVG}<input id="f-q" type="search" placeholder="جستجوی نام یا کد پرسنلی…" aria-label="جستجو" /></label>
          <label class="emp-sel">${icon('reports')}<select id="f-dept" aria-label="دپارتمان"><option value="">همه‌ی دپارتمان‌ها</option>${depts.map((d) => `<option>${esc(d)}</option>`).join('')}</select></label>
          <label class="emp-sel">${icon('user')}<select id="f-role" aria-label="نقش"><option value="">همه‌ی نقش‌ها</option>${Object.entries(AP.ROLE).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
          <label class="emp-sel">${icon('check')}<select id="f-active" aria-label="وضعیت حساب"><option value="">همه‌ی حساب‌ها</option><option value="1">فقط فعال</option><option value="0">فقط غیرفعال</option></select></label>
          <div class="emp-view-toggle" role="group" aria-label="نحوه‌ی نمایش">
            <button type="button" data-emp-view="cards" aria-pressed="true">کارتی</button>
            <button type="button" data-emp-view="table" aria-pressed="false">جدولی</button>
          </div>
        </div>
        <div class="emp-count" id="emp-count" role="status" aria-live="polite"></div>
        <div class="emp-cards" id="emp-cards"></div>
        <div class="card flush emp-table" id="emp-table" hidden><div class="table-wrap"><table>
          <thead><tr><th>کارمند</th><th>کد پرسنلی</th><th>دپارتمان</th><th>نقش</th><th>سرپرست مستقیم</th><th>شیفت مؤثر</th><th>وضعیت امروز</th><th>آیدی تلگرام</th><th>حساب</th></tr></thead>
          <tbody id="emp-body"></tbody></table></div></div>
        </div>`;
      const todayMap = { not_checked_in: 'absent', checked_in: 'present', checked_out: 'checked_out', incomplete: 'incomplete', holiday: 'holiday', leave: 'leave' };
      return {
        html,
        mount(page) {
          const body = $('#emp-body', page);
          const draw = () => {
            const q = window.Jalali.toEnDigits($('#f-q', page).value.trim()).toLowerCase(); // کد پرسنلی با رقم فارسی هم پیدا شود
            const dp = $('#f-dept', page).value;
            const rl = $('#f-role', page).value;
            const ac = $('#f-active', page).value;
            // دکمه‌های دانلود همیشه با فیلتر فعال (همان منطق فیلتر سمت سرور users/export)
            $('#emp-export', page).innerHTML = AP.exportBar({ path: '/api/admin/users/export', params: { q: $('#f-q', page).value.trim(), department: dp, role: rl, isActive: ac } });
            const list = users.filter((u) =>
              (!q || u.fullName.toLowerCase().includes(q) || (u.personnelCode || '').toLowerCase().includes(q)) &&
              (!dp || u.department === dp) && (!rl || u.role === rl) && (!ac || String(u.isActive ? 1 : 0) === ac));
            $('#emp-count', page).textContent = `نمایش ${fmt.num(list.length)} از ${fmt.num(users.length)} کارمند`;
            body.innerHTML = list.length ? list.map((u) => `
              <tr class="clickable ${u.isActive ? '' : 'inactive'}" data-id="${u.id}">
                <td><div class="cell-user">${AP.avatar(u.fullName, 'sm', u.id)}<span><b>${esc(u.fullName)}</b></span></div></td>
                <td class="num">${esc(faD(u.personnelCode || '—'))}</td>
                <td>${esc(u.department || '—')}</td>
                <td>${AP.badge(['admin', 'owner'].includes(u.role) ? 'purple' : u.role === 'manager' ? 'blue' : '', AP.ROLE[u.role])}</td>
                <td>${esc(u.managerId && byId.get(u.managerId) ? byId.get(u.managerId).fullName : '—')}</td>
                <td>${u.shiftName ? `${esc(u.shiftName)} <span class="ltr muted">${esc(u.shiftTime)}</span>` : '<span class="muted">پیش‌فرض</span>'}</td>
                <td>${u.role === 'demo' ? '—' : AP.stateBadge(todayMap[u.todayStatus] || 'absent')}</td>
                <td><span class="ltr muted">${esc(u.telegramUserId || '—')}</span></td>
                <td>${u.isActive ? AP.badge('green', 'فعال') : AP.badge('red', 'غیرفعال')}</td></tr>`).join('')
              : `<tr><td colspan="9">${emptyBox('کارمندی با این فیلتر پیدا نشد.')}</td></tr>`;
            // نمای کارتی: هر کارمند یک کارت با وضعیت امروز، نقش، دپارتمان و شیفت
            const cardsEl = $('#emp-cards', page);
            cardsEl.innerHTML = list.length ? list.map((u) => {
              const st = todayMap[u.todayStatus] || 'absent';
              const mgr = u.managerId && byId.get(u.managerId) ? byId.get(u.managerId).fullName : '—';
              return `
              <button type="button" class="emp-card ${u.isActive ? '' : 'inactive'}" data-id="${u.id}" data-state="${st}">
                <span class="emp-card-top">
                  ${AP.avatar(u.fullName, 'sm', u.id)}
                  <span class="emp-card-id"><b>${esc(u.fullName)}</b><span class="muted">${esc(u.department || 'بدون دپارتمان')}</span></span>
                  <span class="emp-card-badges">${u.role === 'demo' ? '' : AP.stateBadge(st)}${u.isActive ? '' : AP.badge('red', 'حساب غیرفعال')}</span>
                </span>
                <span class="emp-card-meta">
                  <span><em>کد پرسنلی</em><b>${esc(faD(u.personnelCode || '—'))}</b></span>
                  <span><em>نقش</em><b>${esc(AP.ROLE[u.role] || '—')}</b></span>
                  <span><em>سرپرست</em><b>${esc(mgr)}</b></span>
                  <span><em>ورود امروز</em><b>${u.todayCheckIn ? `${esc(fmt.clock(u.todayCheckIn))}${u.todayCheckOut ? ` <i>تا ${esc(fmt.clock(u.todayCheckOut))}</i>` : ''}` : '—'}</b></span>
                </span>
              </button>`;
            }).join('') : emptyBox('کارمندی با این فیلتر پیدا نشد.');
          };
          const active = users.filter((u) => u.isActive && u.role !== 'demo');
          // کاشی‌های «داخل شرکت / خارج‌شده / غایب» کلیک‌پذیرند و لیست کارمندانِ همان وضعیت را زیر کاشی‌ها باز می‌کنند
          const DRILL = { checked_in: 'داخل شرکت', checked_out: 'خارج‌شده', not_checked_in: 'غایب / نیامده' };
          const drill = $('#emp-drill', page);
          let drillSt = null;
          const closeDrill = () => {
            drillSt = null;
            drill.hidden = true;
            drill.innerHTML = '';
            $$('.pfx-t.is-link', page).forEach((b) => { b.classList.remove('is-selected'); b.setAttribute('aria-pressed', 'false'); });
          };
          const openDrill = (st) => {
            drillSt = st;
            const list = active.filter((u) => u.todayStatus === st);
            $$('.pfx-t.is-link', page).forEach((b) => {
              const on = b.dataset.go === st;
              b.classList.toggle('is-selected', on);
              b.setAttribute('aria-pressed', on ? 'true' : 'false');
            });
            drill.innerHTML = `
              <div class="emp-drill-head">
                <h3>${esc(DRILL[st])} <span class="muted">(${fmt.num(list.length)} نفر)</span></h3>
                <button type="button" class="btn ghost small" data-close>بستن ✕</button>
              </div>
              ${list.length ? `<div class="emp-drill-list">${list.map((u) => `
                <button type="button" class="emp-drill-item" data-id="${u.id}">
                  ${AP.avatar(u.fullName, 'sm', u.id)}
                  <span class="emp-drill-name"><b>${esc(u.fullName)}</b><span class="muted">${esc(u.department || '—')}${u.personnelCode ? ` · کد ${esc(faD(u.personnelCode))}` : ''}</span></span>
                  <span class="emp-drill-shift">${u.shiftName ? `${esc(u.shiftName)} <span class="ltr muted">${esc(u.shiftTime)}</span>` : '<span class="muted">شیفت پیش‌فرض</span>'}</span>
                </button>`).join('')}</div>` : emptyBox('کارمندی در این وضعیت نیست.')}`;
            drill.hidden = false;
          };
          $('.pfx-grid', page).addEventListener('click', (e) => {
            const b = e.target.closest('.pfx-t.is-link');
            if (!b) return;
            if (drillSt === b.dataset.go) closeDrill(); else openDrill(b.dataset.go);
          });
          drill.addEventListener('click', (e) => {
            if (e.target.closest('[data-close]')) { closeDrill(); return; }
            const it = e.target.closest('.emp-drill-item[data-id]');
            if (it) AP.go('profile', it.dataset.id);
          });
          draw();
          $$('.emp-toolbar input, .emp-toolbar select', page).forEach((el) => el.addEventListener('input', draw));
          body.addEventListener('click', (e) => { const tr = e.target.closest('tr[data-id]'); if (tr) AP.go('profile', tr.dataset.id); });
          $('#emp-cards', page).addEventListener('click', (e) => { const c = e.target.closest('.emp-card[data-id]'); if (c) AP.go('profile', c.dataset.id); });
          // تغییر نمای کارتی/جدولی (انتخاب کاربر در مرورگر نگه داشته می‌شود)
          const setView = (v) => {
            $('#emp-cards', page).hidden = v !== 'cards';
            $('#emp-table', page).hidden = v !== 'table';
            $$('[data-emp-view]', page).forEach((b) => b.setAttribute('aria-pressed', b.dataset.empView === v ? 'true' : 'false'));
            try { window.localStorage.setItem('emp-view', v); } catch (_) { /* ignore */ }
          };
          let savedView = 'cards';
          try { if (window.localStorage.getItem('emp-view') === 'table') savedView = 'table'; } catch (_) { /* ignore */ }
          setView(savedView);
          $$('[data-emp-view]', page).forEach((b) => b.addEventListener('click', () => setView(b.dataset.empView)));
          const add = $('#add-emp', page);
          if (add) add.addEventListener('click', () => {
            AP.modal({
              title: 'افزودن کارمند جدید',
              wide: true,
              body: `<form class="form">${employeeFormFields(null, users)}<div class="form-msg err"></div>
                <div class="modal-actions"><button class="btn primary" type="submit">افزودن</button></div></form>`,
              onMount(b, h) {
                $('form', b).addEventListener('submit', async (ev) => {
                  ev.preventDefault();
                  const f = AP.formData(ev.target);
                  try {
                    await AP.api('/admin/users', { method: 'POST', body: { ...f, managerId: f.managerId ? Number(f.managerId) : null } });
                    h.close();
                    AP.toast('کارمند اضافه شد.');
                    AP.state.users = null;
                    AP.refresh();
                  } catch (err) { $('.form-msg', b).textContent = err.message; }
                });
              },
            });
          });
        },
      };
    },
  });

  // ======================================================
  // پرونده‌ی کارمند
  // ======================================================
  const profileUi = { from: '', to: '', tab: 'attendance', demo: false }; // from/to خالی ⇒ پیش‌فرض «۳۰ روز اخیر»
  const PF_MONTHS_BACK = 12; // منوی «ماه کامل»: ماه جاری + ۱۱ ماه قبل
  // بازه‌ی انتخاب‌شده ⇒ { from, to } (از نوار بازه؛ پیش‌فرض ۳۰ روز اخیر)
  const pfRange = () => (profileUi.from && profileUi.to
    ? { from: profileUi.from, to: profileUi.to }
    : { from: fmt.daysAgo(29), to: fmt.today() });

  AP.view('profile', {
    skeleton: 'page', // شکل skeleton هنگام بارگذاری (S5-9c)
    perm: 'users.details.read',
    navId: 'employees',
    async render(param) {
      if (!param) throw new Error('کارمندی انتخاب نشده است.');
      const { from, to } = pfRange();
      const [d, users, shiftList] = await Promise.all([
        AP.api(`/admin/users/${param}/details?from=${from}&to=${to}`),
        AP.loadUsers(),
        AP.can('shifts.edit', 'shifts.read') ? AP.api('/admin/shifts').catch(() => []) : [], // S3-9e: فقط برای کارت انتساب شیفت
      ]);
      const u = d.user;
      const s = d.stats;
      const todayRec = d.todayState;
      let todayKey = 'absent';
      if (todayRec) {
        if (todayRec.status === 'leave' || todayRec.status === 'holiday' || todayRec.status === 'incomplete') todayKey = todayRec.status;
        else if (todayRec.check_out_time) todayKey = 'checked_out';
        else if (todayRec.breaks.some((b) => !b.end_time)) todayKey = 'on_break';
        else if (todayRec.check_in_time) todayKey = 'present';
      } else if (d.onLeaveToday) todayKey = 'leave';

      // کاشی‌های آمار پروفایل: عدد و واحد در یک خط؛ گروه «نیازمند توجه» وقتی صفر است کم‌رنگ و با تیک نشان داده می‌شود
      const cntHtml = (n, unit) => `<span class="prk-v">${fmt.num(n)}</span><span class="prk-u">${unit}</span>`;
      // ---- نمای یک‌نگاه بالای پرونده (.pfx): هویت + بازه + همه‌ی شاخص‌ها + روند روزانه در یک کارت فشرده ----
      const demo = profileUi.demo && AP.isOwnerMe();
      const mkSample = () => {
        const recs = [];
        for (let i = 29; i >= 0; i -= 1) {
          const iso = fmt.daysAgo(i);
          const wd = (new Date(`${iso}T12:00:00`)).getDay();
          if (wd === 5) { recs.push({ record_date: iso, status: 'holiday', eff: 0, late: 0, early: 0, ot: 0 }); continue; }
          const k = (i * 7 + 3) % 11;
          const status = i === 12 ? 'leave' : i === 9 || i === 21 ? 'late' : i === 4 ? 'incomplete' : k === 5 ? 'late' : 'normal';
          recs.push({ record_date: iso, status, eff: status === 'leave' ? 0 : status === 'incomplete' ? 210 : 470 + ((k * 23) % 90), late: status === 'late' ? 12 + k : 0, early: i === 6 ? 35 : 0, ot: k % 4 === 0 ? 30 + k * 6 : 0 });
        }
        return {
          s: { presentDays: 22, totalEffective: 11340, avgEffective: 515, avgCheckIn: '07:52', overtimeMinutes: 480, leaveDays: 1, lateCount: 4, totalLateMinutes: 74, earlyLeaveCount: 1, totalEarlyMinutes: 35, incompleteCount: 1 },
          recs, openDisputes: 1, pendingLeaves: 1, remoteCount: 4,
        };
      };
      const M = demo ? mkSample() : {
        s,
        recs: d.records.map((r) => ({ record_date: String(r.record_date || '').slice(0, 10), status: r.status, eff: r.summary && r.summary.effectiveMinutes > 0 ? r.summary.effectiveMinutes : 0, late: (r.summary && r.summary.lateMinutes) || 0, early: (r.summary && r.summary.earlyLeaveMinutes) || 0, ot: (r.summary && r.summary.overtimeMinutes) || 0 })),
        openDisputes: (d.disputes || []).filter((x) => x.status === 'open').length,
        pendingLeaves: (d.leaves || []).filter((x) => x.status === 'pending').length,
        remoteCount: (d.remoteDays || []).filter((x) => (x.sessions || []).some((z) => z.status === 'approved')).length,
      };
      const ms = M.s;
      const tile = (tone, ic, label, valueHtml, hint, zero, go, spark) => ({ tone, icon: ic, label, valueHtml, hint, zero, go, spark });
      const attnTotal = (ms.lateCount || 0) + (ms.earlyLeaveCount || 0) + (ms.incompleteCount || 0) + M.openDisputes + M.pendingLeaves;
      const sorted = [...M.recs].sort((x, y) => (x.record_date < y.record_date ? -1 : 1));
      const maxEff = Math.max(60, ...sorted.map((r) => r.eff));
      const lastN = sorted.slice(-16);
      const maxOt = Math.max(1, ...lastN.map((r) => r.ot || 0));
      const ser = {
        present: lastN.map((r) => (r.status === 'leave' || r.status === 'holiday' ? 0 : 1)),
        eff: lastN.map((r) => r.eff / maxEff),
        ot: lastN.map((r) => (r.ot || 0) / maxOt),
        leave: lastN.map((r) => (r.status === 'leave' ? 1 : 0)),
        late: lastN.map((r) => (r.late > 0 ? 1 : 0)),
        early: lastN.map((r) => (r.early > 0 ? 1 : 0)),
        inc: lastN.map((r) => (r.status === 'incomplete' ? 1 : 0)),
      };
      const grpOf = (st) => (st === 'normal' ? 'normal' : st === 'late' ? 'late' : st === 'incomplete' ? 'incomplete' : 'other');
      const cnt = { normal: 0, late: 0, incomplete: 0, other: 0 };
      sorted.forEach((r) => { cnt[grpOf(r.status)] += 1; });
      const LEG = [['normal', 'عادی'], ['late', 'با تأخیر'], ['incomplete', 'ناقص'], ['other', 'مرخصی / تعطیل']];
      const pfx = AP.glance({
        hero: {
          title: demo ? 'کارمند نمونه' : u.fullName,
          demo,
          avatarHtml: demo ? AP.avatar('کارمند نمونه', 'lg') : AP.avatar(u.fullName, 'lg', u.id),
          tagsHtml: demo ? `${AP.badge('', 'کارمند')}${AP.badge('', 'انبار')}${AP.badge('', 'کد ۱۰۱')}${AP.badge('green', 'فعال')}${AP.stateBadge('present')}${AP.badge('orange', 'تأخیر ماه: ۲ از ۳')}` : `${AP.badge(['admin', 'owner'].includes(u.role) ? 'purple' : u.role === 'manager' ? 'blue' : '', AP.ROLE[u.role])}
            ${AP.badge('', u.department || 'بدون دپارتمان')}
            ${u.personnelCode ? AP.badge('', `کد ${faD(u.personnelCode)}`) : ''}
            ${u.isActive ? AP.badge('green', 'فعال') : AP.badge('red', 'غیرفعال')}
            ${AP.stateBadge(todayKey)}
            ${d.lateLimit && d.lateLimit.limit > 0 ? AP.badge(d.lateLimit.overLimit ? 'red' : '', `تأخیر ماه: ${fmt.num(d.lateLimit.lateCount)} از ${fmt.num(d.lateLimit.limit)}${d.lateLimit.enabled ? '' : ' (اعمال خاموش)'}`) : ''}`,
          metaHtml: demo ? 'داده‌ی نمایشی برای معرفی صفحه' : `سرپرست ${esc(u.managerName || '—')} · عضو از ${esc(fmt.dateLong(u.createdAt))}`,
          actionsHtml: `${demo ? '' : `${AP.can('team.week_view') ? `<button class="btn ghost small" id="pf-week">${icon('reports')} برنامه‌ی هفتگی</button>` : ''}
            ${u.telegramUserId && AP.can('users.message') ? `<button class="btn ghost small" id="pf-msg">${icon('mail')} پیام تلگرام</button>` : ''}
            ${AP.can('records.edit') ? `<button class="btn ghost small" id="pf-rec">${icon('plus')} ثبت تردد</button>` : ''}${AP.can('leave.edit') ? `<button class="btn ghost small" id="pf-leave">${icon('leave')} ثبت مرخصی</button>` : ''}
            ${AP.can('users.write') ? `<button class="btn ghost small" id="pf-revoke" title="باطل‌کردن همه‌ی نشست‌های ورود این کاربر در پنل">پایان نشست‌ها</button>` : ''}
            ${u.role === 'demo' && AP.can('admins.manage') ? '<button class="btn primary small" id="pf-demo-link">ساخت لینک ورود دمو</button>' : ''}
            ${AP.can('users.write') && u.id !== AP.state.me.id ? `<button class="btn danger small" id="pf-del">حذف</button>` : ''}`}
            ${AP.isOwnerMe() ? `<button class="btn ${demo ? 'primary' : 'ghost'} small" id="pf-demo" title="نمایش نمونه‌ی داده برای معرفی صفحه">${demo ? 'بازگشت به داده‌ی واقعی' : 'نمونه'}</button>` : ''}`,
        },
        range: AP.rangeBar.html({ from: d.range.from, to: d.range.to, label: 'بازه', presets: ['7', '14', '30', '90'], months: PF_MONTHS_BACK }),
        groups: [
          {
            label: 'عملکرد', tone: 'green',
            tiles: [
              tile('green', 'in', 'حضور', cntHtml(ms.presentDays, 'روز'), ms.avgCheckIn ? `ورود ${faD(ms.avgCheckIn.slice(0, 5))}` : '', false, '', ser.present),
              tile('blue', 'clock', 'ساعت مفید', AP.glanceDur(ms.totalEffective), `روزانه ${AP.glanceDurText(ms.avgEffective)}`, false, '', ser.eff),
              tile('purple', 'clock', 'اضافه‌کاری', AP.glanceDur(ms.overtimeMinutes), '', !ms.overtimeMinutes, '', ser.ot),
              tile('blue', 'leave', 'مرخصی', cntHtml(ms.leaveDays, 'روز'), '', !ms.leaveDays, '', ser.leave),
              tile('purple', 'user', 'دورکاری', cntHtml(M.remoteCount, 'روز'), '', !M.remoteCount),
            ],
          },
          {
            label: 'توجه', tone: attnTotal ? 'orange' : 'gray', count: attnTotal,
            tiles: [
              tile('orange', 'alert', 'تأخیر', cntHtml(ms.lateCount, 'بار'), ms.totalLateMinutes ? AP.glanceDurText(ms.totalLateMinutes) : '', !ms.lateCount, '', ser.late),
              tile('red', 'out', 'خروج زود', cntHtml(ms.earlyLeaveCount, 'بار'), ms.totalEarlyMinutes ? AP.glanceDurText(ms.totalEarlyMinutes) : '', !ms.earlyLeaveCount, '', ser.early),
              tile('red', 'alert', 'ناقص', cntHtml(ms.incompleteCount, 'رکورد'), '', !ms.incompleteCount, '', ser.inc),
              tile('orange', 'disputes', 'اعتراض', cntHtml(M.openDisputes, 'باز'), '', !M.openDisputes, M.openDisputes && !demo ? 'disputes' : ''),
              tile('orange', 'leave', 'درخواست', cntHtml(M.pendingLeaves, 'در انتظار'), '', !M.pendingLeaves, M.pendingLeaves && !demo ? 'leave' : ''),
            ],
          },
        ],
        spark: {
          title: 'ساعت مفید روزانه',
          legend: LEG.filter(([k]) => cnt[k]).map(([k, l]) => ({ g: k, label: l, n: cnt[k] })),
          avgText: ms.avgEffective > 0 ? fmt.min(ms.avgEffective) : '',
          avg: sorted.length && ms.avgEffective > 0 ? Math.min(100, Math.round((ms.avgEffective / maxEff) * 100)) : null,
          bars: sorted.map((r) => {
            const g = grpOf(r.status);
            const j = r.record_date && window.Jalali.isoToJalali(r.record_date);
            const tip = `${j ? `${window.Jalali.weekdayName(r.record_date)} ${fmt.num(j.jd)} ${window.Jalali.MONTH_NAMES[j.jm - 1]}` : ''}${r.eff ? ` · مفید ${fmt.min(r.eff)}` : ` · ${AP.STATUS_LABEL[r.status] || ''}`}`;
            const h = r.eff ? Math.max(14, Math.round((r.eff / maxEff) * 100)) : 14;
            return { g, h, tip };
          }),
        },
      });

      const tabs = [['attendance', 'تردد'], ...((d.remoteDays || []).length ? [['remote', 'دورکاری']] : []), ['leave', 'مرخصی و مأموریت'], ['disputes', 'اعتراض‌ها'], ['info', AP.can('users.write') ? 'اطلاعات و ویرایش' : 'رزومه']];
      if (AP.scheduleTab && AP.can('schedule.read') && !(u.id === AP.state.me.id && AP.state.me.role === 'manager')) tabs.push(['schedule', 'برنامه‌ی روزبه‌روز']); // B2
      if (d.team.length) tabs.push(['team', 'اعضای تیم']);
      if (AP.can('audit.read')) tabs.push(['activity', 'سوابق و رویدادها']);
      if (!tabs.some((t) => t[0] === profileUi.tab)) profileUi.tab = 'attendance';

      const html = `
        ${AP.can('users.read') ? '<div class="view-header"><button class="btn ghost small" data-go="employees">→ بازگشت به کارمندان</button></div>' : ''}

        ${pfx}

        <div class="tabs" id="pf-tabs">${tabs.map(([k, l]) => `<button class="tab ${k === profileUi.tab ? 'active' : ''}" data-tab="${k}">${esc(l)}</button>`).join('')}</div>
        <div id="pf-panel"></div>`;

      const panels = {
        attendance() {
          if (!d.records.length) return `<div class="card">${emptyBox('در این بازه رکوردی ثبت نشده است.')}</div>`;
          // گروه‌بندی برای فیلتر سریع: عادی / تأخیر / ناقص / مرخصی و تعطیل
          const groupOf = (st) => (st === 'normal' ? 'normal' : st === 'late' ? 'late' : st === 'incomplete' ? 'incomplete' : 'other');
          const toneOf = { normal: 'green', late: 'orange', incomplete: 'red', other: 'purple' };
          const GROUP_LABEL = { normal: 'عادی', late: 'با تأخیر', incomplete: 'ناقص', other: 'مرخصی / تعطیل' };
          const counts = { normal: 0, late: 0, incomplete: 0, other: 0 };
          d.records.forEach((r) => { counts[groupOf(r.status)] += 1; });
          const maxEff = Math.max(1, ...d.records.map((r) => (r.summary.effectiveMinutes > 0 ? r.summary.effectiveMinutes : 0)));
          const cleanIp = (v) => String(v || '').replace(/^::ffff:/i, '');
          const chips = [['all', 'همه', d.records.length]].concat(Object.keys(counts).filter((k) => counts[k]).map((k) => [k, GROUP_LABEL[k], counts[k]]));
          // روزی که دورکاریِ تأییدشده دارد (حتی اگر در رکورد حضوری ادغام شده و via_remote=0 مانده، مثل ثبت دستی) تگ «دورکاری» می‌گیرد
          const remoteDates = new Set((d.remoteDays || []).filter((x) => (x.sessions || []).some((z) => z.status === 'approved')).map((x) => x.date));
          const dayCard = (r) => {
            const iso = String(r.record_date || '').slice(0, 10);
            const j = iso && window.Jalali.isoToJalali(iso);
            const g = groupOf(r.status);
            const eff = r.summary.effectiveMinutes;
            const late = r.summary.lateMinutes;
            const missingOut = r.check_in_time && !r.check_out_time;
            const ipTitle = (r.check_in_ip || r.check_out_ip) ? `IP ورود: ${cleanIp(r.check_in_ip) || '—'} · IP خروج: ${cleanIp(r.check_out_ip) || '—'}` : '';
            return `
            <button type="button" class="atd-day" data-rec="${r.id}" data-group="${g}" data-tone="${toneOf[g]}">
              <span class="atd-date" aria-hidden="true"><em>${esc(j ? window.Jalali.weekdayName(iso) : '')}</em><b>${j ? fmt.num(j.jd) : '—'}</b><small>${esc(j ? window.Jalali.MONTH_NAMES[j.jm - 1] : '')}</small></span>
              <span class="atd-times">
                <span class="atd-t"><em>ورود</em><b>${r.check_in_time ? fmt.clock(r.check_in_time) : '—'}</b></span>
                <span class="atd-arrow" aria-hidden="true">←</span>
                <span class="atd-t${missingOut ? ' is-missing' : ''}"><em>خروج</em><b>${r.check_out_time ? fmt.clock(r.check_out_time) : (missingOut ? 'ثبت نشده' : '—')}</b></span>
                ${r.segmentCount > 1 ? `<span class="atd-seg">${fmt.num(r.segmentCount)} نوبت</span>` : ''}
              </span>
              <span class="atd-metrics">
                <span class="atd-m"><em>ساعت مفید</em><b>${eff != null ? fmt.min(eff) : '—'}</b>${eff > 0 ? `<i class="atd-bar"><i data-progress="${Math.max(4, Math.round((eff / maxEff) * 100))}"></i></i>` : ''}</span>
                ${r.breaks.length ? r.breaks.map((b) => { const bs = b.start_time || b.start; const be = b.end_time || b.end; const bm = b.minutes != null ? b.minutes : null; return `<span class="atd-m atd-brk"><em>استراحت</em><b>${bs ? fmt.clock(bs) : '—'} ← ${be ? fmt.clock(be) : '…'}${bm != null ? ` · ${fmt.min(bm)}` : ''}</b></span>`; }).join('') : `<span class="atd-m atd-nobrk"><em>استراحت</em><b>بدون استراحت</b></span>`}
                ${r.idleMinutes ? `<span class="atd-m is-idle"><em>تایم پرت</em><b>${fmt.min(r.idleMinutes)}</b></span>` : ''}
                ${late ? `<span class="atd-m is-late"><em>تأخیر</em><b>${fmt.min(late)}</b></span>` : ''}
              </span>
              <span class="atd-state">
                ${AP.statusBadge(r.status)}${(r.via_remote || remoteDates.has(r.record_date)) ? ` ${AP.badge('purple', 'دورکاری')}` : ''}
                ${ipTitle ? `<span class="atd-ip" title="${esc(ipTitle)}">IP</span>` : ''}
              </span>
            </button>`;
          };
          return `
            <div class="atd-filters" role="group" aria-label="فیلتر وضعیت">
              ${chips.map(([k, l, n], i) => `<button type="button" class="atd-chip" data-att-filter="${k}" aria-pressed="${i === 0 ? 'true' : 'false'}">${l} <b>${fmt.num(n)}</b></button>`).join('')}
            </div>
            <div class="atd-list">${d.records.map(dayCard).join('')}</div>
            <div class="atd-none" hidden>${emptyBox('رکوردی با این فیلتر نیست.')}</div>`;
        },
        remote() {
          const days = d.remoteDays || [];
          if (!days.length) return `<div class="card">${emptyBox('در این بازه دورکاری ثبت نشده است.')}</div>`;
          const T = (v) => (v ? Date.parse(v) : NaN);
          const clk = (v) => (v ? fmt.clock(v) : '—');
          const KIND = {
            onsite: ['onsite', 'حضور در شرکت', 'مفید (منهای استراحت‌های حضوری)'],
            remote: ['remote', 'دورکاری', 'کامل مفید'],
            inside_remote: ['rbrk', 'استراحت داخل دورکاری', 'کامل از دورکاری کسر می‌شود (بدون سهمیه‌ی با حقوق)'],
            unclosed: ['cut', 'استراحتِ بسته‌نشده', 'کار تا شروع آن حساب شد؛ بعدش حساب نمی‌شود'],
            gap: ['gap', 'فاصله‌ی حضوری ← دورکاری', 'استراحت: از مفید کم می‌شود'],
            brk: ['brk', 'استراحت حضوری', 'طبق قاعده‌ی استراحت (با/بدون حقوق)'],
          };
          const card = (x) => {
            const t = x.totals || { effective: 0, remote: 0, onsiteEffective: 0, onsiteMinutes: 0, breakUnpaid: 0, lunchAuto: 0, idle: 0 };
            const j = window.Jalali.isoToJalali(x.date);
            const items = [];
            x.onsite.forEach((o) => items.push({ k: 'onsite', s: o.start, e: o.end, m: o.minutes }));
            x.sessions.forEach((s) => items.push({ k: 'remote', s: s.start, e: s.end, m: s.minutes, sess: s }));
            x.breaks.forEach((b) => items.push({ k: b.kind === 'onsite' ? 'brk' : b.kind, s: b.start, e: b.end, m: b.minutes, brk: b }));
            items.sort((a, b) => T(a.s) - T(b.s) || (a.k === 'remote' ? -1 : 1));
            const pts = items.flatMap((i) => [T(i.s), T(i.e)]).filter(Number.isFinite);
            const lo = Math.min(...pts); const hi = Math.max(...pts); const span = Math.max(hi - lo, 60000);
            const pos = (a, b) => { const l = ((T(a) - lo) / span) * 100; const w = Math.max(0.8, ((T(b || a) - T(a)) / span) * 100); return `data-seg="${l.toFixed(2)},${w.toFixed(2)}"`; };
            const lane = (kinds) => items.filter((i) => kinds.includes(i.k) && Number.isFinite(T(i.s)) && Number.isFinite(T(i.e))).map((i) => `<i class="rd-seg rd-k-${KIND[i.k][0]}" ${pos(i.s, i.e)} title="${esc(KIND[i.k][1])} ${clk(i.s)}–${clk(i.e)}"></i>`).join('');
            const sessCut = x.sessions.filter((s) => s.cutAt).map((s) => `<i class="rd-mark" ${pos(s.cutAt, s.cutAt)} title="پایان کار قابل‌قبول ${clk(s.cutAt)}"></i>`).join('');
            const rows = items.map((i) => {
              const [tone, label, effect] = KIND[i.k];
              let note = effect; let extra = '';
              if (i.k === 'remote') {
                const s = i.sess;
                if (s.status !== 'approved') { note = 'تأیید نشده؛ حساب نمی‌شود'; extra = AP.badge(s.status === 'rejected' ? 'red' : 'orange', s.status === 'rejected' ? 'ردشده' : 'در انتظار'); }
                else if (s.cutAt) note = `فقط تا ${clk(s.cutAt)} حساب شد (${fmt.min(s.creditedMinutes)})`;
                else note = `کل جلسه حساب شد (${fmt.min(s.creditedMinutes)}) و استراحت‌های داخلش جدا کسر می‌شود`;
                if (s.autoClosed) extra += ` ${AP.badge('gray', 'بسته‌شدن خودکار')}`;
              }
              return `<li class="rd-row rd-k-${tone}"><span class="rd-dot" aria-hidden="true"></span>
                <span class="rd-time ltr"><b>${clk(i.s)}</b> ← <b>${i.e ? clk(i.e) : 'باز'}</b></span>
                <span class="rd-what"><b>${label}${i.m != null ? ` <span class="rd-dur">${fmt.min(i.m)}</span>` : ''}</b>${extra ? `<span class="rd-x">${extra}</span>` : ''}<small>${esc(note)}</small></span></li>`;
            }).join('');
            const unpaidNote = t.breakUnpaid || t.lunchAuto || t.idle
              ? `<span class="rd-minus">کسر حضوری: استراحت بدون حقوق ${fmt.min(t.breakUnpaid)}${t.lunchAuto ? ` (شامل ناهار ثابت ${fmt.min(t.lunchAuto)})` : ''}${t.idle ? ` · بیکاری ${fmt.min(t.idle)}` : ''}</span>` : '';
            return `
            <article class="rd-day">
              <header class="rd-head">
                <span class="rd-date"><em>${esc(j ? window.Jalali.weekdayName(x.date) : '')}</em><b>${j ? fmt.num(j.jd) : '—'}</b><small>${esc(j ? window.Jalali.MONTH_NAMES[j.jm - 1] : '')}</small></span>
                <span class="rd-io"><span><em>ورود</em><b>${clk(x.checkIn)}</b></span><span><em>خروج</em><b>${x.checkOut ? clk(x.checkOut) : 'ثبت نشده'}</b></span></span>
                <span class="rd-badges">${x.status ? AP.statusBadge(x.status) : ''}${x.viaRemote ? ` ${AP.badge('purple', 'رکورد دورکاری')}` : ''}${x.checkIn && !x.checkOut ? ` ${AP.badge('red', 'خروج ثبت نشده')}` : ''}</span>
                <span class="rd-total"><em>ساعت مفید کل</em><b>${fmt.min(t.effective)}</b></span>
              </header>
              <div class="rd-eq" aria-label="محاسبه‌ی ساعت مفید">
                <span class="rd-eq-i rd-k-onsite"><em>مفید حضوری</em><b>${fmt.min(t.onsiteEffective)}</b></span><span class="rd-op">+</span>
                <span class="rd-eq-i rd-k-remote"><em>دورکاری (خالص)</em><b>${fmt.min(t.remote)}</b></span><span class="rd-op">=</span>
                <span class="rd-eq-i rd-k-total"><em>مفید کل</em><b>${fmt.min(t.effective)}</b></span>
              </div>
              ${t.remoteGross ? `<span class="rd-minus">دورکاری: ${fmt.min(t.remoteGross)} (پایان − شروع) منهای استراحت‌ها ${fmt.min(t.remoteBreak)} = ${fmt.min(t.remote)}</span>` : ''}
              ${unpaidNote}
              <div class="rd-tl" role="img" aria-label="خط زمانی روز">
                <div class="rd-lane">${lane(['onsite', 'remote'])}${sessCut}</div>
                <div class="rd-lane rd-lane-b">${lane(['brk', 'inside_remote', 'unclosed', 'gap'])}</div>
                <div class="rd-axis"><span>${clk(new Date(lo).toISOString())}</span><span>${clk(new Date(hi).toISOString())}</span></div>
              </div>
              <ol class="rd-list">${rows}</ol>
            </article>`;
          };
          const sum = days.reduce((a, x) => { const t = x.totals || {}; a.eff += t.effective || 0; a.rem += t.remote || 0; a.on += t.onsiteEffective || 0; return a; }, { eff: 0, rem: 0, on: 0 });
          return `
            <div class="rd-sum">
              <span class="rd-eq-i rd-k-onsite"><em>مفید حضوری (این روزها)</em><b>${fmt.min(sum.on)}</b></span><span class="rd-op">+</span>
              <span class="rd-eq-i rd-k-remote"><em>دورکاری (خالص)</em><b>${fmt.min(sum.rem)}</b></span><span class="rd-op">=</span>
              <span class="rd-eq-i rd-k-total"><em>مفید کل</em><b>${fmt.min(sum.eff)}</b></span>
            </div>
            <div class="rd-legend">
              <span class="rd-k-onsite"><i></i>حضور در شرکت</span><span class="rd-k-remote"><i></i>دورکاری</span><span class="rd-k-rbrk"><i></i>استراحت داخل دورکاری (کامل کسر می‌شود)</span>
              <span class="rd-k-cut"><i></i>استراحتِ بسته‌نشده (بعدش حساب نمی‌شود)</span><span class="rd-k-gap"><i></i>فاصله‌ی حضوری←دورکاری</span><span class="rd-k-brk"><i></i>استراحت حضوری</span>
            </div>
            <div class="rd-days">${days.map(card).join('')}</div>`;
        },
        leave() {
          if (!d.leaves.length) return `<div class="card">${emptyBox('درخواستی ثبت نشده است.')}</div>`;
          return `<div class="list">${d.leaves.map((l) => `
            <div class="item"><div class="grow"><div class="title">${AP.badge(l.leave_type === 'mission' ? 'mission' : 'leave', AP.LEAVE_TYPE[l.leave_type])} ${AP.badge(l.status, AP.LEAVE_STATUS[l.status])}</div>
              <div class="meta">${esc(fmt.dateLong(l.start_date))} تا ${esc(fmt.dateLong(l.end_date))} · ثبت: ${esc(fmt.dateTime(l.created_at))}</div>
              ${l.reason ? `<p class="text">${esc(l.reason)}</p>` : ''}</div>
              ${AP.can('leave.edit') ? `<button class="btn ghost small" data-leave="${l.id}">ویرایش</button>` : ''}</div>`).join('')}</div>`;
        },
        disputes() {
          if (!d.disputes.length) return `<div class="card">${emptyBox('اعتراضی ثبت نشده است.')}</div>`;
          return `<div class="list">${d.disputes.map((x) => `
            <div class="item"><div class="grow"><div class="title">${AP.badge(x.status, x.status === 'open' ? 'باز' : 'بسته‌شده')}
              <span class="muted font-regular">${esc(fmt.dateTime(x.created_at))}</span></div><p class="text">${esc(x.message)}</p></div>
              <button class="btn ghost small" data-go-disputes>مدیریت اعتراض‌ها</button></div>`).join('')}</div>`;
        },
        info() {
          const resumeHolder = AP.resume ? `<section class="inf-box"><h3 class="inf-title">رزومه</h3>${AP.resume.holder()}</section>` : '';
          // «اطلاعات پنل» (فرم تنظیمات: نرخ ساعتی، بیمه، دپارتمان، نقش، سرپرست و …) فقط مدیریتی است؛
          // کارمند، سرپرست و منابع انسانی فقط «رزومه» را می‌بینند (سرور هم PATCH/PUT این بخش را ۴۰۳ می‌کند).
          if (!AP.can('users.write')) return resumeHolder;
          const full = users.find((x) => x.id === u.id) || { ...u, managerId: u.managerId };
          return `${resumeHolder}<section class="inf-box"><h3 class="inf-title">اطلاعات پنل</h3><div class="card"><form class="form" id="pf-form">${employeeFormFields({ ...full, managerId: u.managerId, isActive: u.isActive }, users)}
            <div class="form-msg"></div>
            <div class="modal-actions"><button class="btn primary" type="submit">ذخیره تغییرات</button></div></form></div>${AP.shiftAssignCard && AP.can('shifts.edit') ? AP.shiftAssignCard(u, shiftList) : ''}</section>`;
        },
        team() {
          return `<div class="list">${d.team.map((m) => `
            <a class="item u-link-inherit" href="#/profile/${m.id}">${AP.avatar(m.fullName, 'sm', m.id)}
              <div class="grow"><div class="title">${esc(m.fullName)}</div><div class="meta">${esc(m.department || '—')}</div></div>
              ${m.isActive ? AP.badge('green', 'فعال') : AP.badge('red', 'غیرفعال')}</a>`).join('')}</div>`;
        },
        activity() {
          if (!(d.audit || []).length) return `<div class="card">${emptyBox('رویدادی ثبت نشده است.')}</div>`;
          return `<div class="card flush"><div class="table-wrap"><table>
            <thead><tr><th>زمان</th><th>انجام‌دهنده</th><th>رویداد</th><th>IP</th><th>جزئیات</th></tr></thead><tbody>
            ${(d.audit || []).map((r) => `<tr><td class="num">${esc(fmt.dateTime(r.occurred_at))}</td><td>${esc(r.userFullName || '—')}</td>
              <td>${esc(r.action)}</td><td><span class="ltr muted">${esc(String(r.ip_address || '—').replace(/^::ffff:/i, ''))}</span></td>
              <td class="wrap"><div class="details-box">${esc(r.details || '')}</div></td></tr>`).join('')}</tbody></table></div></div>`;
        },
      };

      panels.schedule = () => (AP.scheduleTab ? AP.scheduleTab.html() : '');

      return {
        html,
        mount(page) {
          const panel = $('#pf-panel', page);
          const drawTab = () => {
            panel.innerHTML = panels[profileUi.tab]();
            $$('[data-seg]', panel).forEach((el) => { const [l, w] = el.dataset.seg.split(','); el.style.setProperty('--sl', `${Number(l) || 0}%`); el.style.setProperty('--sw', `${Number(w) || 0}%`); }); // موقعیت قطعه‌های خط زمانی (بدون style درون‌خطی)
            $$('#pf-tabs .tab', page).forEach((t) => t.classList.toggle('active', t.dataset.tab === profileUi.tab));
            $$('[data-rec]', panel).forEach((el) => el.addEventListener('click', () => AP.openRecord(el.dataset.rec)));
            $$('[data-att-filter]', panel).forEach((b) => b.addEventListener('click', () => {
              const f = b.dataset.attFilter;
              $$('[data-att-filter]', panel).forEach((x) => x.setAttribute('aria-pressed', x === b ? 'true' : 'false'));
              $$('.atd-day', panel).forEach((c) => { c.hidden = !(f === 'all' || c.dataset.group === f); });
              const none = $('.atd-none', panel);
              if (none) none.hidden = $$('.atd-day:not([hidden])', panel).length > 0;
            }));
            $$('[data-leave]', panel).forEach((el) => el.addEventListener('click', () => AP.openLeaveEditor(el.dataset.leave)));
            $$('[data-go-disputes]', panel).forEach((el) => el.addEventListener('click', () => AP.go('disputes')));
            if (AP.bindShiftAssign) AP.bindShiftAssign(panel, u);
            if (profileUi.tab === 'schedule' && AP.scheduleTab) AP.scheduleTab.mount(panel, u);
            if (profileUi.tab === 'info' && AP.resume) AP.resume.mount(panel, u, { demo });
            const form = $('#pf-form', panel);
            if (form && AP.dates && AP.dates.mount) AP.dates.mount(form); // تقویم شمسی برای «اعمال از تاریخ»
            // Phase 20: نرخ ساعتی جدا از پروفایل (پاسخ عمومی کاربر آن را ندارد) بارگذاری می‌شود؛ تا بارگذاری موفق نشده فیلد غیرفعال است و در PATCH نمی‌رود (نرخ بی‌خبر پاک نمی‌شود).
            const rateInput = form ? form.querySelector('[name="hourlyRateKt"]') : null;
            if (rateInput) {
              AP.api(`/admin/users/${u.id}/hourly-rate`).then((r) => {
                rateInput.value = r && r.hourlyRateKt != null ? String(r.hourlyRateKt) : '';
                rateInput.placeholder = 'تعریف نشده';
                rateInput.disabled = false;
                rateInput.dataset.loaded = '1';
                const insInput = form.querySelector('[name="insuranceDeductionToman"]');
                if (insInput) { insInput.value = r && r.insuranceDeductionToman != null ? String(r.insuranceDeductionToman) : ''; insInput.placeholder = 'بدون کسر'; insInput.disabled = false; insInput.dataset.loaded = '1'; }
              }).catch(() => { rateInput.placeholder = 'بارگذاری نشد'; });
            }
            const didarInput = form ? form.querySelector('[name="didarEmail"]') : null;
            if (didarInput) AP.api(`/admin/users/${u.id}/didar-email`).then((r) => { didarInput.value = (r && r.email) || ''; didarInput.placeholder = 'مثلاً name@gmail.com'; didarInput.disabled = false; didarInput.dataset.loaded = '1'; didarInput.dataset.orig = didarInput.value; }).catch(() => { didarInput.placeholder = 'بارگذاری نشد'; });
            if (form) form.addEventListener('submit', async (e) => {
              e.preventDefault();
              const f = AP.formData(form);
              const rateField = rateInput && rateInput.dataset.loaded === '1' ? { hourlyRateKt: String(f.hourlyRateKt || '').replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))) } : {};
              const faToEn = (v) => String(v || '').replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/[,٬،\s]/g, '');
              const insInputEl = form.querySelector('[name="insuranceDeductionToman"]');
              const insField = insInputEl && insInputEl.dataset.loaded === '1' ? { insuranceDeductionToman: faToEn(f.insuranceDeductionToman) } : {};
              const ok = await AP.attempt(() => AP.api(`/admin/users/${u.id}`, { method: 'PATCH', body: {
                fullName: f.fullName, personnelCode: f.personnelCode, department: f.department, role: f.role,
                managerId: f.managerId ? Number(f.managerId) : null, telegramUserId: f.telegramUserId, isActive: f.isActive, ...rateField, ...insField, ...(f.rateEffectiveFrom && /^\d{4}-\d{2}-\d{2}$/.test(String(f.rateEffectiveFrom)) ? { rateEffectiveFrom: String(f.rateEffectiveFrom) } : {}) } }), 'تغییرات ذخیره شد.');
              if (ok && didarInput && didarInput.dataset.loaded === '1' && String(f.didarEmail || '').trim() !== didarInput.dataset.orig) {
                await AP.attempt(() => AP.api(`/admin/users/${u.id}/didar-email`, { method: 'PUT', body: { email: String(f.didarEmail || '').trim() } }));
              }
              if (ok) { AP.state.users = null; AP.refresh(); }
            });
          };
          drawTab();
          $('#pf-tabs', page).addEventListener('click', (e) => { const t = e.target.closest('[data-tab]'); if (t) { profileUi.tab = t.dataset.tab; drawTab(); } });
          const pfBox = $('.pfx-range', page);
          AP.dates.mount(pfBox);
          AP.rangeBar.bind(pfBox, { onApply: (from, to) => { profileUi.from = from; profileUi.to = to; AP.refresh(); } });
          $$('[data-go]', page).forEach((b) => b.addEventListener('click', () => AP.go(b.dataset.go)));
          const demoBtn = $('#pf-demo', page); if (demoBtn) demoBtn.addEventListener('click', () => { profileUi.demo = !profileUi.demo; AP.refresh(); });
          AP.glance.mount(page); // ارتفاع ستون‌های روند از طریق مؤلفه‌ی مشترک (بدون style درون‌خطی)
          const week = $('#pf-week', page); if (week) week.addEventListener('click', () => AP.go('weekly', u.id));
          const msg = $('#pf-msg', page); if (msg) msg.addEventListener('click', () => AP.openMessage(u.id));
          const rec = $('#pf-rec', page); if (rec) rec.addEventListener('click', () => AP.openCreateRecord({ userId: u.id }));
          const revoke = $('#pf-revoke', page);
          if (revoke) revoke.addEventListener('click', async () => {
            const reason = await AP.askReason({
              title: 'خروج از همه‌ی نشست‌ها', danger: true, confirmText: 'باطل‌کردن نشست‌ها',
              message: `همه‌ی نشست‌های ورود «${u.fullName}» به پنل باطل می‌شود و باید دوباره وارد شود.${u.id === AP.state.me.id ? ' (این حساب خود شماست؛ خودتان هم خارج می‌شوید.)' : ''}`,
            });
            if (reason === null) return;
            try {
              const r = await AP.api(`/admin/users/${u.id}/revoke-sessions`, { method: 'POST', body: { reason } });
              if (r.selfLoggedOut) { location.reload(); return; }
              AP.toast('نشست‌های کاربر باطل شد.');
            } catch (err) { AP.toast(err.message, true); }
          });
          const link = $('#pf-demo-link', page);
          if (link) link.addEventListener('click', async () => {
            const ok = await AP.confirmBox({ title: 'ساخت لینک ورود دمو', confirmText: 'ساخت لینک', message: 'لینک و کد قبلی و نشست‌های باز این حساب باطل می‌شوند.' });
            if (!ok) return;
            try {
              const { code } = await AP.api(`/admin/users/${u.id}/demo-code`, { method: 'POST', body: {} });
              AP.modal({
                title: 'لینک ورود دمو',
                body: `<p class="muted">همین حالا کپی کنید؛ دوباره نمایش داده نمی‌شود.</p>
                  <label class="field"><span>لینک</span><input class="ltr" readonly value="${esc(`${location.origin}/admin/#demo=${code}`)}" /></label>
                  <label class="field"><span>یا کد ورود (برای صفحه‌ی ورود)</span><input class="ltr" readonly value="${esc(code)}" /></label>`,
              });
            } catch (err) { AP.toast(err.message, true); }
          });
          const del = $('#pf-del', page);
          if (del) del.addEventListener('click', async () => {
            const first = await AP.confirmBox({
              title: 'حذف کارمند', danger: true, confirmText: 'حذف',
              message: `آیا از حذف «${u.fullName}» مطمئن هستید؟`,
            });
            if (!first) return;
            try {
              await AP.api(`/admin/users/${u.id}`, { method: 'DELETE' });
            } catch (err) {
              if (err.status === 409 && err.data && err.data.code === 'HAS_HISTORY') {
                const c = err.data.counts;
                const second = await AP.confirmBox({
                  title: 'حذف دائمی همراه با سوابق', danger: true, confirmText: 'حذف دائمی همه',
                  message: `«${u.fullName}» دارای ${fmt.num(c.attendance)} رکورد تردد، ${fmt.num(c.leave)} درخواست مرخصی/مأموریت و ${fmt.num(c.disputes)} اعتراض است. با ادامه، همه‌ی این سوابق برای همیشه پاک می‌شوند و قابل بازگشت نیست. اگر فقط می‌خواهید دسترسی او قطع شود، به‌جای حذف، در تب «اطلاعات و ویرایش» تیک «حساب فعال است» را بردارید.`,
                });
                if (!second) return;
                if (!(await AP.attempt(() => AP.api(`/admin/users/${u.id}?force=1`, { method: 'DELETE' })))) return;
              } else {
                AP.toast(err.message, true);
                return;
              }
            }
            AP.toast('کارمند حذف شد.');
            AP.state.users = null;
            AP.go('employees');
          });
          const lv = $('#pf-leave', page); if (lv) lv.addEventListener('click', () => AP.openLeaveCreate({ userId: u.id }));
        },
      };
    },
  });
})();
