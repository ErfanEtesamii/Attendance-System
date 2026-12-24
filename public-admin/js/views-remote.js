// صفحه‌ی «دورکاری» (R6، فاز ۱۴): صف بررسی ثبت‌های دورکاریِ کارمندان بیرون از شبکه — تأیید، اصلاح ساعت، رد و تأیید دسته‌ای.
// همه‌ی قواعد (اسکوپ نقش، hr فقط‌خواندنی، خود ممنوع، ماه بسته، هم‌پوشانی با حضور حضوری، idempotent) سمت سرور است (remoteWorkAdminService)؛
// UI فقط دکمه‌ها را با canReview هر ردیف نشان می‌دهد و پیام خطای سرور را بی‌تغییر در توست می‌آورد.
// APIها: GET /admin/remote-work[?status&week&userId&limit&offset]، POST /admin/remote-work/:id/approve|reject، POST /admin/remote-work/approve-batch.
(function () {
  'use strict';
  const AP = window.AP;
  const { $, $$, esc, fmt } = AP;

  const PAGE_SIZE = 50;
  const STATUSES = [['pending', 'منتظر بررسی'], ['approved', 'تأیید شده'], ['rejected', 'رد شده'], ['cancelled', 'لغوشده'], ['all', 'همه']];
  const STATUS_BADGE = { pending: ['pending', 'منتظر بررسی'], approved: ['approved', 'تأیید شده'], rejected: ['rejected', 'رد شده'], cancelled: ['holiday', 'لغوشده'] };
  const WEEK_MODES = [['recent', 'هفته‌ی جاری و قبل'], ['all', 'همه‌ی هفته‌ها'], ['pick', 'یک هفته‌ی مشخص']];

  // وضعیت صفحه (بین رفرش‌ها می‌ماند)
  const ui = { status: 'pending', weekMode: 'recent', week: '', userId: '', offset: 0, last: null };

  const emptyBox = (text) => `<div class="empty">${AP.icon('inbox')}${esc(text)}</div>`;

  function query() {
    const q = new URLSearchParams({ status: ui.status, limit: String(PAGE_SIZE), offset: String(ui.offset) });
    if (ui.weekMode === 'all') q.set('week', 'all');
    else if (ui.weekMode === 'pick' && ui.week) q.set('week', ui.week);
    if (ui.userId) q.set('userId', ui.userId);
    return q.toString();
  }

  function timeRange(it) {
    const start = fmt.clock(it.startAt);
    if (!it.endAt) return `${esc(start)} — ${AP.badge('on_break', 'باز (خروج ثبت نشده)')}`;
    const adj = it.approvedStartAt || it.approvedEndAt;
    const base = `${esc(start)} تا ${esc(fmt.clock(it.endAt))}`;
    return adj ? `${base}<div class="muted">اصلاح‌شده: ${esc(fmt.clock(it.approvedStartAt || it.startAt))} تا ${esc(fmt.clock(it.approvedEndAt || it.endAt))}</div>` : base;
  }

  function badges(it) {
    const [cls, label] = STATUS_BADGE[it.status] || ['normal', it.status];
    const out = [AP.badge(cls, label, true)];
    if (it.source === 'bot') out.push(AP.badge('purple', 'از طریق بات'));
    if (it.autoClosed) out.push(AP.badge('holiday', 'بسته‌شده توسط سیستم'));
    if (it.overlapsOnsite) out.push(AP.badge('rejected', 'هم‌پوشانی با حضور حضوری'));
    return out.join(' ');
  }

  function actions(it) {
    if (it.canAdjust) return `<button type="button" class="btn ghost small" data-act="edit" data-id="${it.id}">اصلاح ساعت</button>`;
    if (!it.endAt) {
      return it.canCancel ? `<button type="button" class="btn ghost small" data-act="cancelOpen" data-id="${it.id}">🚫 لغو (خروج ثبت نشده)</button>` : '<span class="muted">پس از ثبت خروج قابل بررسی است</span>';
    }
    if (!it.canReview) return '';
    if (it.overlapsOnsite) {
      return `<button type="button" class="btn primary small" data-act="overlap" data-id="${it.id}">⚖️ تصمیم هم‌پوشانی</button>
        <button type="button" class="btn ghost small" data-act="adjust" data-id="${it.id}">اصلاح ساعت</button>
        <button type="button" class="btn ghost small" data-act="reject" data-id="${it.id}">رد</button>`;
    }
    return `<button type="button" class="btn primary small" data-act="approve" data-id="${it.id}">تأیید</button>
      <button type="button" class="btn ghost small" data-act="adjust" data-id="${it.id}">اصلاح ساعت</button>
      <button type="button" class="btn ghost small" data-act="reject" data-id="${it.id}">رد</button>`;
  }

  function rowHtml(it) {
    const emp = it.employee;
    const name = emp ? `${esc(emp.fullName)}<div class="muted">${esc(emp.department || '')}${emp.isActive ? '' : ' · غیرفعال'}</div>` : '—';
    const brk = it.breaks.length ? `${fmt.num(it.breakMinutes)} دقیقه استراحت` : 'بدون استراحت';
    const worked = it.workedMinutes == null ? '—' : fmt.min(it.workedMinutes);
    const note = it.reviewNote ? `<div class="muted">💬 ${esc(it.reviewNote)}</div>` : '';
    const tasks = it.tasks && it.tasks.length
      ? `<details class="rw-tasks"><summary>📋 ${fmt.num(it.tasks.length)} تسک · ${esc(fmt.min(it.tasksMinutes))}</summary><ol>${it.tasks.map((t) => `<li>${esc(t.title)} <b>${esc(fmt.min(t.minutes))}</b></li>`).join('')}</ol></details>`
      : (it.autoClosed ? '' : '<div class="muted">بدون گزارش تسک</div>');
    const startNote = it.startNote ? `<div class="muted">📝 ${esc(it.startNote)}</div>` : '';
    const req = it.requestedEndAt && it.status === 'pending'
      ? `<div class="rw-req">⏰ درخواست کارمند: خروج ${esc(fmt.clock(it.requestedEndAt))}<div class="muted">${esc(it.requestedNote || '')}</div></div>` : '';
    return `<tr><td>${name}</td><td>${esc(fmt.date(it.workDate))}</td><td dir="auto">${timeRange(it)}${startNote}${req}</td>
      <td>${esc(worked)}<div class="muted">${esc(brk)}</div>${tasks}</td><td>${badges(it)}${note}</td><td class="row-actions">${actions(it)}</td></tr>`;
  }

  // ---------- عملیات ----------
  const after = () => { AP.refresh(); AP.refreshCounts(); };

  async function approve(it) {
    const ok = await AP.confirmBox({ title: 'تأیید دورکاری', message: `ساعت‌های ${it.employee ? it.employee.fullName : 'کارمند'} در ${fmt.date(it.workDate)} (${fmt.clock(it.startAt)} تا ${fmt.clock(it.endAt)}) تأیید و در حضور و غیاب و حقوق لحاظ می‌شود.`, confirmText: 'تأیید' });
    if (!ok) return;
    const r = await AP.attempt(() => AP.api(`/admin/remote-work/${it.id}/approve`, { method: 'POST', body: {} }), 'دورکاری تأیید شد.');
    if (r) after();
  }

  async function reject(it) {
    const note = await AP.askReason({ title: 'رد دورکاری', label: 'دلیل رد (الزامی — برای کارمند ارسال می‌شود)', confirmText: 'رد کردن', danger: true });
    if (note === null || note === false) return;
    const r = await AP.attempt(() => AP.api(`/admin/remote-work/${it.id}/reject`, { method: 'POST', body: { review_note: note } }), 'دورکاری رد شد و به کارمند اطلاع داده شد.');
    if (r) after();
  }

  // لغوِ نشستِ «باز» (خروج هنوز ثبت نشده) — مثلاً ورودِ فراموش‌شده که کارمند هرگز ادامه نداده؛ یادداشت اختیاری است
  async function cancelOpen(it) {
    const note = await AP.askReason({
      title: 'لغو دورکاری', label: 'یادداشت (اختیاری)', confirmText: 'لغو کن', danger: true, required: false,
      message: `نشستِ بازِ ${it.employee ? it.employee.fullName : 'کارمند'} از ${fmt.clock(it.startAt)} (${fmt.date(it.workDate)}) لغو می‌شود؛ این نشست اصلاً ثبت نخواهد شد.`,
    });
    if (note === null) return;
    const r = await AP.attempt(() => AP.api(`/admin/remote-work/${it.id}/cancel`, { method: 'POST', body: { review_note: note || '' } }), 'نشستِ باز لغو شد.');
    if (r) after();
  }

  // اصلاح ساعت (و تأیید): ساعت‌ها «YYYY-MM-DDTHH:MM» محلی ⇒ ISO/UTC با fmt.fromLocalInput
  // در هم‌پوشانی با حضور حضوری، «اصلاح ساعت» یعنی ادغام با ساعت اصلاح‌شده (یادداشت الزامی؛ مالک معاف)
  function adjust(it) {
    const on = it.overlapsOnsite ? it.onsiteRecord : null;
    const canMerge = !it.overlapsOnsite || Boolean(on && on.checkOutTime);
    const noteRequired = it.overlapsOnsite && !AP.reasonOptional();
    const overlapInfo = !it.overlapsOnsite ? '' : `<p>حضور حضوری همان روز: ${on ? `${esc(fmt.clock(on.checkInTime))} تا ${on.checkOutTime ? esc(fmt.clock(on.checkOutTime)) : 'خروج ثبت نشده'}` : '—'}. ${canMerge ? 'دورکاری با ساعت زیر در رکورد حضوری <b>ادغام</b> می‌شود (ساعت هم‌زمان یک‌بار شمرده می‌شود).' : '<b>تا خروج حضوری ثبت نشود، ادغام ممکن نیست.</b>'}</p>`;
    AP.modal({
      title: 'اصلاح ساعت و تأیید',
      body: `<form class="form" id="rw-adjust">
        <p class="muted">ساعت ثبت‌شده‌ی کارمند: ${esc(fmt.clock(it.startAt))} تا ${esc(fmt.clock(it.endAt))}. فقط اگر لازم است تغییر دهید؛ استراحت‌ها به بازه‌ی جدید بریده می‌شوند.</p>
        ${overlapInfo}
        <div class="form-grid">
          <label class="field"><span>شروع</span><input type="datetime-local" name="start" required value="${esc(fmt.toLocalInput(it.approvedStartAt || it.startAt))}" /></label>
          <label class="field"><span>پایان</span><input type="datetime-local" name="end" required value="${esc(fmt.toLocalInput(it.approvedEndAt || it.endAt))}" /></label>
          <label class="field"><span>${noteRequired ? 'یادداشت (الزامی)' : 'یادداشت (اختیاری)'}</span><textarea name="note" rows="2" maxlength="500" ${noteRequired ? 'required' : ''}></textarea></label>
        </div>
        <div class="form-msg"></div>
        <div class="modal-actions"><button class="btn primary" type="submit" ${canMerge ? '' : 'disabled'}>اصلاح و تأیید</button><button class="btn ghost" type="button" data-cancel>انصراف</button></div>
      </form>`,
      onMount(body, m) {
        AP.dates.mount(body);
        const form = $('#rw-adjust', body);
        $('[data-cancel]', form).addEventListener('click', () => m.close());
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          const f = AP.formData(form);
          const start = fmt.fromLocalInput(f.start);
          const end = fmt.fromLocalInput(f.end);
          if (!start || !end) { $('.form-msg', form).className = 'form-msg err'; $('.form-msg', form).textContent = 'ساعت شروع و پایان را کامل وارد کنید.'; return; }
          const note = String(f.note || '').trim();
          if (noteRequired && !note) { $('.form-msg', form).className = 'form-msg err'; $('.form-msg', form).textContent = 'یادداشت الزامی است.'; return; }
          const r = await AP.attempt(() => AP.api(`/admin/remote-work/${it.id}/approve`, { method: 'POST', body: { approved_start_at: start, approved_end_at: end, ...(it.overlapsOnsite ? { overlap_decision: 'merge' } : {}), ...(note ? { review_note: note } : {}) } }), 'دورکاری با ساعت اصلاح‌شده تأیید شد.', $('button[type=submit]', form));
          if (!r) return;
          m.close();
          after();
        });
      },
    });
  }

  // اصلاح ساعتِ دورکاریِ «تأییدشده» (PATCH /admin/remote-work/:id): رکورد و استراحت‌های آن روز دوباره محاسبه می‌شود؛ دلیل الزامی (مالک معاف)
  function edit(it) {
    const eff = { s: it.approvedStartAt || it.startAt, e: it.approvedEndAt || it.endAt };
    AP.modal({
      title: 'اصلاح ساعت دورکاری',
      body: `<form class="form" id="rw-edit">
        <p class="muted">${esc(it.employee ? it.employee.fullName : 'کارمند')} — ${esc(fmt.date(it.workDate))}. ساعت ثبت‌شده‌ی کارمند: ${esc(fmt.clock(it.startAt))} تا ${esc(fmt.clock(it.endAt))}. با ذخیره، رکورد و استراحت‌های این روز دوباره محاسبه می‌شود.${it.overlapsOnsite ? ' <b>این روز حضور حضوری هم دارد؛ ساعت رکورد حضوری فقط گسترش می‌یابد و کوتاه‌کردن بازه باید از «رکوردهای تردد» دستی اصلاح شود.</b>' : ''}</p>
        <div class="form-grid">
          <label class="field"><span>شروع</span><input type="datetime-local" name="start" required value="${esc(fmt.toLocalInput(eff.s))}" /></label>
          <label class="field"><span>پایان</span><input type="datetime-local" name="end" required value="${esc(fmt.toLocalInput(eff.e))}" /></label>
          <label class="field full"><span>${AP.reasonOptional() ? 'دلیل اصلاح (اختیاری)' : 'دلیل اصلاح (الزامی)'}</span><textarea name="note" rows="2" maxlength="500" ${AP.reasonOptional() ? '' : 'required'}></textarea></label>
        </div>
        <div class="form-msg"></div>
        <div class="modal-actions"><button class="btn primary" type="submit">ذخیره اصلاح</button><button class="btn ghost" type="button" data-cancel>انصراف</button></div>
      </form>`,
      onMount(body, m) {
        AP.dates.mount(body);
        const form = $('#rw-edit', body);
        const msg = (t) => { const e = $('.form-msg', form); e.className = 'form-msg err'; e.textContent = t; };
        $('[data-cancel]', form).addEventListener('click', () => m.close());
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          const f = AP.formData(form);
          const start = fmt.fromLocalInput(f.start);
          const end = fmt.fromLocalInput(f.end);
          if (!start || !end) return msg('ساعت شروع و پایان را کامل وارد کنید.');
          if (!AP.reasonOptional() && !String(f.note || '').trim()) return msg('دلیل اصلاح را بنویسید.');
          const r = await AP.attempt(() => AP.api(`/admin/remote-work/${it.id}`, { method: 'PATCH', body: { start_at: start, end_at: end, review_note: String(f.note || '').trim() } }), 'ساعت دورکاری اصلاح شد.', $('button[type=submit]', form));
          if (!r) return;
          m.close();
          if (r.recordUnchanged) AP.toast('ساعت رکورد حضوری تغییر نکرد؛ در صورت نیاز از «رکوردهای تردد» دستی اصلاحش کنید.');
          after();
        });
      },
    });
  }

  // هم‌پوشانی با حضور حضوری: تصمیم صریح (merge | keep_onsite) با یادداشت الزامی
  function overlap(it) {
    const on = it.onsiteRecord;
    const onsite = on ? `${fmt.clock(on.checkInTime)} تا ${on.checkOutTime ? fmt.clock(on.checkOutTime) : 'خروج ثبت نشده'}` : '—';
    AP.modal({
      title: 'هم‌پوشانی با حضور حضوری',
      body: `<form class="form" id="rw-overlap">
        <p>این کارمند در ${esc(fmt.date(it.workDate))} حضور حضوری هم دارد (${esc(onsite)}) و دورکاری‌اش ${esc(fmt.clock(it.startAt))} تا ${esc(fmt.clock(it.endAt))} ثبت شده است. یکی را انتخاب کنید:</p>
        <label class="check"><input type="radio" name="decision" value="merge" checked /> <span><b>ادغام:</b> ساعت دورکاری به رکورد حضوری اضافه می‌شود (ساعت هم‌زمان یک‌بار شمرده می‌شود).${on && !on.checkOutTime ? ' <span class="muted">— خروج حضوری ثبت نشده؛ ادغام ممکن نیست.</span>' : ''}</span></label>
        <label class="check"><input type="radio" name="decision" value="keep_onsite" /> <span><b>حضوری معتبر بماند:</b> این دورکاری رد می‌شود و رکورد حضوری دست نمی‌خورد.</span></label>
        <label class="field"><span>یادداشت (الزامی)</span><textarea name="note" rows="2" maxlength="500" required></textarea></label>
        <div class="form-msg"></div>
        <div class="modal-actions"><button class="btn primary" type="submit">ثبت تصمیم</button><button class="btn ghost" type="button" data-cancel>انصراف</button></div>
      </form>`,
      onMount(body, m) {
        const form = $('#rw-overlap', body);
        $('[data-cancel]', form).addEventListener('click', () => m.close());
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          const f = AP.formData(form);
          if (!f.note || !f.note.trim()) { $('.form-msg', form).className = 'form-msg err'; $('.form-msg', form).textContent = 'یادداشت الزامی است.'; return; }
          const r = await AP.attempt(() => AP.api(`/admin/remote-work/${it.id}/approve`, { method: 'POST', body: { overlap_decision: f.decision, review_note: f.note.trim() } }), 'تصمیم ثبت شد.', $('button[type=submit]', form));
          if (!r) return;
          m.close();
          after();
        });
      },
    });
  }

  // تأیید دسته‌ای: همه‌ی pendingهای یک کارمند و/یا یک هفته‌ی مشخص؛ نتیجه (تأییدشده + ردشده‌ها با دلیل) در مودال
  async function batch() {
    const week = ui.weekMode === 'pick' && ui.week ? ui.week : '';
    if (!ui.userId && !week) { AP.toast('برای تأیید دسته‌ای ابتدا یک کارمند یا یک هفته‌ی مشخص را انتخاب کنید.', true); return; }
    const what = [ui.userId ? 'کارمند انتخاب‌شده' : '', week ? `هفته‌ی ${fmt.date(week)}` : ''].filter(Boolean).join(' در ');
    const ok = await AP.confirmBox({ title: 'تأیید دسته‌ای', message: `همه‌ی دورکاری‌های منتظرِ ${what} تأیید می‌شود (بدون اصلاح ساعت). مواردی که تصمیم جداگانه می‌خواهند، مثل هم‌پوشانی با حضور حضوری، تأیید نمی‌شوند و فهرست می‌شوند.`, confirmText: 'تأیید همه' });
    if (!ok) return;
    const r = await AP.attempt(() => AP.api('/admin/remote-work/approve-batch', { method: 'POST', body: { ...(ui.userId ? { user_id: Number(ui.userId) } : {}), ...(week ? { week } : {}) } }));
    if (!r) return;
    const skipped = r.skipped || [];
    AP.modal({
      title: 'نتیجه‌ی تأیید دسته‌ای',
      body: `<p>${fmt.num(r.approved)} دورکاری تأیید شد${skipped.length ? ` و ${fmt.num(skipped.length)} مورد تأیید نشد:` : '.'}</p>
        ${skipped.length ? `<ul class="plain">${skipped.map((s) => `<li>#${fmt.num(s.id)} — ${esc(s.error)}</li>`).join('')}</ul>` : ''}
        ${r.truncated ? '<p class="muted">تعداد موارد بیش از سقف یک اجرا بود؛ دوباره اجرا کنید.</p>' : ''}
        <div class="modal-actions"><button type="button" class="btn primary" data-close>بستن</button></div>`,
      onMount(body, m) { $('[data-close]', body).addEventListener('click', () => m.close()); },
    });
    after();
  }

  // ---------- لیست ----------
  async function load(page) {
    const box = $('#rw-result', page);
    box.innerHTML = '<div class="loading"><div class="spinner"></div>در حال بارگذاری…</div>';
    try {
      const r = await AP.api(`/admin/remote-work?${query()}`);
      ui.last = r;
      const rows = r.items.length
        ? r.items.map(rowHtml).join('')
        : `<tr><td colspan="6">${emptyBox('ثبت دورکاری‌ای با این فیلتر پیدا نشد.')}</td></tr>`;
      const from = r.total ? r.offset + 1 : 0;
      const to = r.offset + r.items.length;
      const pager = r.total > PAGE_SIZE
        ? `<div class="row-actions"><button type="button" class="btn ghost small" data-page="prev" ${r.offset <= 0 ? 'disabled' : ''}>قبلی</button>
            <span class="muted">${fmt.num(from)} تا ${fmt.num(to)} از ${fmt.num(r.total)}</span>
            <button type="button" class="btn ghost small" data-page="next" ${to >= r.total ? 'disabled' : ''}>بعدی</button></div>` : '';
      const readOnly = r.items.length && !r.items.some((i) => i.canReview) && ui.status === 'pending' ? '<p class="muted">این صف برای شما فقط‌خواندنی است.</p>' : '';
      box.innerHTML = `${readOnly}<div class="card flush"><div class="table-wrap"><table>
        <thead><tr><th>کارمند</th><th>روز</th><th>ساعت ثبت‌شده</th><th>کار خالص</th><th>وضعیت</th><th></th></tr></thead><tbody>${rows}</tbody></table></div></div>${pager}`;
      const byId = new Map(r.items.map((i) => [String(i.id), i]));
      const handlers = { approve, reject, adjust, overlap, edit, cancelOpen };
      $$('[data-act]', box).forEach((b) => b.addEventListener('click', () => handlers[b.dataset.act](byId.get(b.dataset.id))));
      $$('[data-page]', box).forEach((b) => b.addEventListener('click', () => {
        ui.offset = Math.max(0, ui.offset + (b.dataset.page === 'next' ? PAGE_SIZE : -PAGE_SIZE));
        load(page);
      }));
    } catch (err) {
      box.innerHTML = emptyBox(err.message);
    }
  }

  // ثبت دستی دورکاری (فقط remote_work.create = ادمین): نشستِ تأییدشده برای یک کارمند؛ ساعت‌ها «YYYY-MM-DDTHH:MM» محلی ⇒ ISO/UTC با fmt.fromLocalInput.
  // همه‌ی قواعد (ماه بسته، آینده، ۲۴ ساعت، هم‌پوشانی، خود ممنوع) سمت سرور است؛ پیام خطای سرور بی‌تغییر در مودال نشان داده می‌شود.
  function addManual(users) {
    const meId = AP.state.me && AP.state.me.id;
    const options = users.filter((u) => u.isActive !== false && String(u.id) !== String(meId))
      .map((u) => `<option value="${esc(u.id)}">${esc(u.full_name || u.fullName || u.id)}</option>`).join('');
    AP.modal({
      title: 'ثبت دستی دورکاری',
      body: `<form class="form" id="rw-manual">
        <p class="muted">دورکاری با همین ساعت‌ها برای کارمند «تأییدشده» ثبت می‌شود و در حضور و غیاب و گزارش‌ها حساب می‌شود؛ کارمند هم اعلان می‌گیرد. ثبت برای خودتان ممکن نیست.</p>
        <div class="form-grid">
          <label class="field full"><span>کارمند</span><select name="userId" required><option value="">انتخاب کنید…</option>${options}</select></label>
          <label class="field"><span>شروع</span><input type="datetime-local" name="start" required /></label>
          <label class="field"><span>پایان</span><input type="datetime-local" name="end" required /></label>
          <label class="field full"><span>${AP.reasonOptional() ? 'دلیل ثبت (اختیاری)' : 'دلیل ثبت (الزامی)'}</span><textarea name="note" rows="2" maxlength="500" ${AP.reasonOptional() ? '' : 'required'}></textarea></label>
          <label class="field full"><span>اگر همان روز حضور حضوری هم دارد</span><select name="decision"><option value="">خطا بده (ثبت نشود)</option><option value="merge">ادغام با رکورد حضوری</option></select></label>
        </div>
        <div class="form-msg"></div>
        <div class="modal-actions"><button class="btn primary" type="submit">ثبت دورکاری</button><button class="btn ghost" type="button" data-cancel>انصراف</button></div>
      </form>`,
      onMount(body, m) {
        AP.dates.mount(body);
        const form = $('#rw-manual', body);
        const msg = (t) => { const e = $('.form-msg', form); e.className = 'form-msg err'; e.textContent = t; };
        $('[data-cancel]', form).addEventListener('click', () => m.close());
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          const f = AP.formData(form);
          const start = fmt.fromLocalInput(f.start);
          const end = fmt.fromLocalInput(f.end);
          if (!f.userId) { msg('کارمند را انتخاب کنید.'); return; }
          if (!start || !end) { msg('ساعت شروع و پایان را کامل وارد کنید.'); return; }
          if (!AP.reasonOptional() && !String(f.note || '').trim()) { msg('دلیل ثبت را بنویسید.'); return; }
          const r = await AP.attempt(() => AP.api('/admin/remote-work', { method: 'POST', body: { user_id: Number(f.userId), start_at: start, end_at: end, review_note: String(f.note || '').trim(), ...(f.decision ? { overlap_decision: f.decision } : {}) } }), 'دورکاری ثبت و تأیید شد.');
          if (!r) return;
          m.close();
          after();
        });
      },
    });
  }

  // دورکاری‌های ردشده با دلیل ادمین (فقط‌خواندنی). اصلاح/ارسال مجدد از دکمه‌های همان پیام در ربات تلگرام است.
  function rejectedMineCard(items) {
    if (!items || !items.length) return '';
    const mins = (n) => { const h = Math.floor(n / 60); const m = n % 60; return `${h ? `${fmt.num(h)} ساعت` : ''}${h && m ? ' و ' : ''}${m || !h ? `${fmt.num(m)} دقیقه` : ''}`; };
    const row = (it) => `<li class="ms-rr-item">
      <div class="ms-rr-top"><strong>${esc(fmt.date(it.workDate))}</strong><span class="muted" dir="ltr">${esc(fmt.clock(it.startAt))} – ${esc(fmt.clock(it.endAt))}</span>${it.accepted ? AP.badge('', 'پذیرفته‌شده') : AP.badge('red', 'ردشده', true)}</div>
      <div class="ms-rr-reason"><span class="muted">دلیل ${esc(it.reviewerName || 'ادمین')}:</span> ${it.reviewNote ? esc(it.reviewNote) : '<span class="muted">بدون توضیح</span>'}</div>
      ${it.tasks.length ? `<details class="rw-tasks"><summary>${fmt.num(it.tasks.length)} تسک گزارش‌شده · ${esc(mins(it.tasksMinutes))}</summary><ol>${it.tasks.map((t) => `<li>${esc(t.title)} — ${esc(mins(t.minutes))}</li>`).join('')}</ol></details>` : ''}
      ${it.canRevise ? '<div class="muted text-xs">برای اصلاح و ارسال مجدد، در ربات تلگرام از دکمه‌های پیام «دورکاری شما رد شد» استفاده کن.</div>' : ''}
    </li>`;
    return `<section class="card ms-rr" aria-label="دورکاری‌های ردشده"><button type="button" class="ms-rr-toggle" id="rw-rr-toggle" aria-expanded="false" aria-controls="rw-rr-body"><span>❌ دورکاری‌های ردشده</span><span class="badge red">${fmt.num(items.length)}</span><span class="ms-rr-act"><span id="rw-rr-label">نمایش</span><span class="ms-rr-caret" aria-hidden="true">▾</span></span></button><div id="rw-rr-body" hidden><div class="muted text-xs">${fmt.num(items.length)} مورد در ۶۰ روز اخیر</div><ul class="plain ms-rr-list">${items.map(row).join('')}</ul></div></section>`;
  }

  AP.view('remote', {
    skeleton: 'table',
    perm: 'remote_work.read',
    nav: { icon: 'clock', label: 'دورکاری', group: 'درخواست‌ها', counter: true },
    async render() {
      const users = AP.selfOnly() ? [] : await AP.loadUsers().catch(() => []);
      const canReview = AP.can('remote_work.review');
      const canCreate = AP.can('remote_work.create');
      const html = `
        ${AP.glance({
          hero: {
            title: 'دورکاری', icon: 'clock',
            metaHtml: `ساعت‌هایی که کارمندان بیرون از شبکه ثبت کرده‌اند؛ تا تأیید شما در حضور و غیاب، گزارش‌ها و حقوق حساب نمی‌شوند.${canReview ? '' : ' (فقط‌خواندنی)'}`,
            actionsHtml: `${canCreate ? '<button type="button" class="btn ghost small" id="rw-add">ثبت دستی دورکاری</button>' : ''}${canReview ? '<button type="button" class="btn primary small" id="rw-batch">تأیید دسته‌ای</button>' : ''}`,
          },
        })}
        <div id="rw-mine-rejected"></div>
        <div class="chips" id="rw-chips">${STATUSES.map(([k, l]) => `<button type="button" class="chip ${k === ui.status ? 'active' : ''}" data-s="${k}">${l}</button>`).join('')}</div>
        <form class="filters" id="rw-filters">
          <label class="field"><span>بازه</span><select name="weekMode">${WEEK_MODES.map(([k, l]) => `<option value="${k}" ${k === ui.weekMode ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
          <label class="field"><span>هفته (هر روزِ آن)</span><input type="date" name="week" value="${esc(ui.week)}" /></label>
          ${users.length ? `<label class="field"><span>کارمند</span><select name="userId"><option value="">همه</option>${users.map((u) => `<option value="${u.id}" ${String(u.id) === String(ui.userId) ? 'selected' : ''}>${esc(u.full_name || u.fullName || u.id)}</option>`).join('')}</select></label>` : ''}
        </form>
        <div id="rw-result" aria-live="polite"></div>`;
      return {
        html,
        mount(page) {
          AP.dates.mount(page);
          AP.api('/admin/me/remote/rejected').then((r) => { const box = $('#rw-mine-rejected', page); if (!box || !r || !Array.isArray(r.items)) return; box.innerHTML = rejectedMineCard(r.items); const tg = $('#rw-rr-toggle', box); const body = $('#rw-rr-body', box); if (tg && body) tg.addEventListener('click', () => { const open = tg.getAttribute('aria-expanded') !== 'true'; tg.setAttribute('aria-expanded', String(open)); body.hidden = !open; const lb = $('#rw-rr-label', box); if (lb) lb.textContent = open ? 'بستن' : 'نمایش'; }); }).catch(() => {}); // غیرحیاتی: دورکاری‌های ردشده‌ی خودِ کاربر + دلیل ادمین
          $('#rw-chips', page).addEventListener('click', (e) => {
            const c = e.target.closest('[data-s]');
            if (c) { ui.status = c.dataset.s; ui.offset = 0; AP.refresh(); }
          });
          const form = $('#rw-filters', page);
          form.addEventListener('submit', (e) => e.preventDefault());
          $$('input, select', form).forEach((el) => el.addEventListener('change', () => {
            const f = AP.formData(form);
            ui.weekMode = f.weekMode;
            ui.week = f.week || '';
            if (ui.week && ui.weekMode === 'recent') { ui.weekMode = 'pick'; $('select[name=weekMode]', form).value = 'pick'; } // انتخاب تاریخ ⇒ «یک هفته‌ی مشخص»
            ui.userId = f.userId || '';
            ui.offset = 0;
            load(page);
          }));
          const b = $('#rw-batch', page);
          if (b) b.addEventListener('click', batch);
          const ad = $('#rw-add', page);
          if (ad) ad.addEventListener('click', () => addManual(users));
          load(page);
        },
      };
    },
  });
})();
