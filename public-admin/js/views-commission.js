// صفحه‌ی «پورسانت من» و کارت پورسانت «وضعیت من» (طراحی). داده از GET /admin/me/commission می‌آید؛ تا آماده‌شدن سرور، حالت «بدون داده» نشان داده می‌شود.
(function () {
  'use strict';
  const AP = window.AP;
  const { $, $$, esc, fmt } = AP;

  const RULES_DISCOUNT = [['۰٪ تخفیف', '۵٪'], ['۱ تا ۷٪', '۴٪'], ['۸ تا ۱۵٪', '۳٪'], ['۱۶ تا ۲۳٪', '۲٪'], ['۲۴ تا ۳۰٪', '۱٪'], ['بیش از ۳۰٪', 'بدون پورسانت']];
  const RULES_AMOUNT = [['تا ۱۵۰ میلیون', '۱٪'], ['تا ۲۵۰ میلیون', '۲٪'], ['تا ۳۵۰ میلیون', '۳٪'], ['تا ۴۵۰ میلیون', '۴٪'], ['بالاتر از ۴۵۰ میلیون', '۵٪']];
  // مبلغ خوانا: زیر ۱ میلیارد «۹۵۰٫۲ میلیون»؛ از ۱ میلیارد به بالا «۴ میلیارد و ۷۲۷ میلیون»
  const million = (t) => {
    const v = Math.max(0, Number(t) || 0);
    if (v >= 1e9) {
      let b = Math.floor(v / 1e9); let m = Math.round((v - b * 1e9) / 1e6);
      if (m >= 1000) { b += 1; m = 0; }
      return m ? `${fmt.num(b)} میلیارد و ${fmt.num(m)} میلیون` : `${fmt.num(b)} میلیارد`;
    }
    const mm = Math.round(v / 1e5) / 10;
    return mm >= 1000 ? `${fmt.num(1)} میلیارد` : `${fmt.num(mm)} میلیون`;
  };

  function rulesHtml() {
    const table = (title, rows) => `<div class="cm-rule"><h4>${title}</h4>${rows.map(([a, b]) => `<div class="cm-rule-row"><span>${a}</span><b>${b}</b></div>`).join('')}</div>`;
    return `<details class="card cm-rules"><summary>آیین‌نامه‌ی پورسانت<span class="cm-rules-hint">درصد نهایی = جمع دو جدول</span></summary>
      <div class="cm-rule-grid">${table('بر اساس درصد تخفیف', RULES_DISCOUNT)}${table('بر اساس مبلغ فاکتور', RULES_AMOUNT)}</div>
      <p class="cm-rules-note">تخفیف بیش از ۳۰٪ پورسانت عادی ندارد؛ پاداش ویژه فقط با تأیید مدیریت پرداخت می‌شود.</p></details>`;
  }

  function dealRow(x) {
    const chips = x.eligible
      ? `<span class="cm-chip" title="سهم تخفیف">تخفیف ${fmt.num(x.discountRate)}٪</span><span class="cm-chip" title="سهم مبلغ فاکتور">مبلغ ${fmt.num(x.amountRate)}٪</span>`
      : '<span class="cm-chip cm-chip--off">تخفیف بیش از ۳۰٪</span>';
    return `<li class="cm-deal${x.eligible ? '' : ' is-off'}">
      <span class="cm-badge" aria-label="درصد پورسانت">${x.eligible ? `${fmt.num(x.ratePercent)}٪` : '۰٪'}</span>
      <div class="cm-deal-main"><b class="cm-deal-title">${esc(x.title)}</b><span class="cm-deal-sub">${esc(x.customer)} · ${esc(x.dateLabel)}</span></div>
      <div class="cm-deal-num"><em>مبلغ فاکتور</em><b>${fmt.num(x.amountToman)}</b></div>
      <div class="cm-deal-num"><em>تخفیف</em><b>${fmt.num(x.discountPercent)}٪</b></div>
      <div class="cm-deal-rate">${chips}</div>
      <div class="cm-deal-com"><em>پورسانت</em><b>${x.eligible ? fmt.num(x.commissionToman) : '—'}</b></div></li>`;
  }

  // حلقه‌ی پیشرفت تا پله‌ی بعدی مبلغ فاکتور (ویژگی SVG؛ بدون style درون‌خطی)
  function ring(pct, centerTop, centerBottom) {
    const C = 414.69; const dash = Math.round((Math.max(0, Math.min(100, pct)) / 100) * C * 10) / 10; // محیط دایره‌ی r=66
    return `<svg class="cm-ring" viewBox="0 0 180 180" role="img" aria-label="پیشرفت تا پله‌ی بعد">
      <defs><linearGradient id="cmg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" class="cm-g1"/><stop offset="1" class="cm-g2"/></linearGradient></defs>
      <circle class="cm-ring-dots" cx="90" cy="90" r="82"/>
      <circle class="cm-ring-disc" cx="90" cy="90" r="56"/>
      <circle class="cm-ring-bg" cx="90" cy="90" r="66"/>
      <circle class="cm-ring-fg" cx="90" cy="90" r="66" stroke="url(#cmg)" stroke-dasharray="${dash} ${C}" transform="rotate(-90 90 90)"/>
      <text class="cm-ring-top" x="90" y="92" text-anchor="middle">${centerTop}</text><text class="cm-ring-bot" x="90" y="112" text-anchor="middle">${centerBottom}</text></svg>`;
  }

  // فرم تعیین هدف ماهانه (فقط برای ادمین/مالک و مدیر مستقیم؛ سرور هم بررسی می‌کند)
  const digitsOnly = (v) => String(v || '').replace(/[۰-۹]/g, (x) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(x))).replace(/[٠-٩]/g, (x) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(x))).replace(/[^0-9]/g, '');
  function targetPanel(d) {
    const g = d.target;
    const field = (name, label, val, hint) => `<label class="cm-tf"><span>${label}</span><input type="text" inputmode="numeric" autocomplete="off" name="${name}" value="${val ? Number(val).toLocaleString('en-US') : ''}" data-money><small data-money-hint>${hint || ''}</small></label>`;
    return `<section class="card cm-target" data-target-panel hidden aria-label="تعیین هدف ماهانه"><form data-target-form novalidate>
      <h3>هدف فروش ${esc(d.targetMonth.label)}</h3>
      <div class="cm-tf-grid">
        ${field('targetToman', 'مبلغ هدف فروش (تومان)', g ? g.targetToman : '', g ? million(g.targetToman) : '')}
        ${field('rewardToman', 'مبلغ تشویقی در صورت رسیدن به هدف (تومان)', g && g.rewardToman ? g.rewardToman : '', g && g.rewardToman ? million(g.rewardToman) : '')}
        <label class="cm-tf cm-tf--wide"><span>جمله‌ی انگیزشی برای کارمند (اختیاری)</span><input type="text" name="rewardNote" maxlength="160" value="${g ? esc(g.rewardNote) : ''}" placeholder="خالی بگذارید تا هر ماه یک جمله‌ی انگیزشی متفاوت خودکار نشان داده شود"></label>
      </div>
      <p class="cm-tf-note">هدف بر اساس جمع مبلغ فاکتورهای موفق همین ماه شمسی حساب می‌شود. با رسیدن کارمند به هدف، خودش و شما پیام می‌گیرید.</p>
      <div class="cm-tf-actions"><button type="submit" class="btn btn-primary">ذخیره‌ی هدف</button>${g ? '<button type="button" class="btn btn-secondary" data-target-del>حذف هدف</button>' : ''}<button type="button" class="btn btn-secondary" data-target-cancel>انصراف</button></div></form></section>`;
  }

  function commissionHtml(d, title, opts = {}) {
    const t = d.totals;
    const tg = d.target;
    const rewardLine = (g) => `${g.rewardToman > 0 ? `<p class="cm-reward"><span aria-hidden="true">🎁</span> تشویقی هدف: <b>${million(g.rewardToman)} تومان</b></p>` : ''}${g.rewardText ? `<p class="cm-reward"><span aria-hidden="true">💬</span> <b>${esc(g.rewardText)}</b></p>` : ''}`;
    const editBtn = opts.canSetTarget && d.targetMonth ? `<button type="button" class="btn btn-secondary cm-target-btn" data-target-edit>${tg ? 'ویرایش هدف' : 'تعیین هدف'}</button>` : '';
    let next = '';
    if (tg) {
      next = `<div class="cm-hero-ring">${ring(tg.progress, tg.achieved ? '🎯' : `${fmt.num(tg.progress)}٪`, tg.achieved ? 'به هدف رسید' : 'تا هدف ماه')}<p class="cm-ring-cap">${tg.achieved ? `هدف <b>${million(tg.targetToman)}</b> تومان کامل شد` : `${million(tg.remainingToman)} دیگر تا هدف <b>${million(tg.targetToman)}</b> تومان`}</p>${rewardLine(tg)}${editBtn}</div>`;
    } else if (d.targetMonth) {
      next = `<div class="cm-hero-ring">${ring(0, '—', 'بدون هدف')}<p class="cm-ring-cap">برای ${esc(d.targetMonth.label)} هنوز هدفی تعیین نشده است</p>${editBtn}</div>`;
    }
    return `${AP.glance({
      hero: { title: title || 'پورسانت من', icon: 'wallet', metaHtml: `معامله‌های موفق ${esc(d.monthLabel)} در دیدار` },
      groups: [{
        label: 'این ماه', tone: 'green',
        tiles: [
          { tone: 'green', icon: 'check', label: 'معامله', valueHtml: `<span class="prk-v">${fmt.num(t.dealsCount)}</span>`, hint: 'موفق' },
          { tone: 'blue', icon: 'trend', label: 'جمع فروش', valueHtml: AP.glanceMoney(t.salesToman), zero: !t.salesToman },
          { tone: 'orange', icon: 'wallet', label: 'درصد پورسانت', valueHtml: `<span class="prk-v">${fmt.num(t.avgRatePercent)}٪</span>`, hint: 'میانگین' },
          { tone: 'purple', icon: 'info', label: 'تخفیف', valueHtml: `<span class="prk-v">${fmt.num(t.avgDiscountPercent)}٪</span>`, hint: 'میانگین' },
        ],
      }],
    })}
      <section class="card cm-hero"><div class="cm-hero-main"><div class="cm-hero-head"><span class="cm-hero-chip" aria-hidden="true">${AP.icon('wallet')}</span><h3>پورسانت ${esc(d.monthLabel)}</h3></div><p class="cm-hero-intro">${fmt.num(t.dealsCount)} معامله‌ی موفق در دیدار</p>
        <p class="cm-hero-amount"><span>${fmt.num(t.commissionToman)}</span><small>تومان</small></p>
        <div class="cm-hero-foot">${t.targetRewardToman > 0 ? `<span class="cm-season cm-season--reward"><span aria-hidden="true">🎁</span> شامل تشویقی هدف: <b>${fmt.num(t.targetRewardToman)}</b> تومان</span>` : ''}${d.season ? `<span class="cm-season">${esc(d.season.label)}: <b>${fmt.num(d.season.commissionToman)}</b> تومان از ${fmt.num(d.season.dealsCount)} فاکتور</span>` : ''}<span class="cm-note"><span aria-hidden="true">ⓘ</span> تخمینی؛ مبلغ نهایی با تأیید حسابداری است</span></div></div>${next}</section>
      ${opts.canSetTarget && d.targetMonth ? targetPanel(d) : ''}
      <section class="card cm-deals"><h3>معامله‌های موفق</h3>${d.deals.length ? `<ul class="cm-deal-list">${d.deals.map(dealRow).join('')}</ul>` : '<div class="empty">هنوز معامله‌ی موفقی در این ماه ثبت نشده است.</div>'}</section>
      ${rulesHtml()}`;
  }

  // کارت فشرده برای «وضعیت من» (کنار کارت کارکرد)
  // داده‌ی نمونه فقط برای مالک (ببیند کارت چه شکلی است)؛ هیچ‌جا ذخیره یا به سرور فرستاده نمی‌شود
  function sampleData() {
    const mk = (title, customer, dateLabel, amountToman, discountPercent, discountRate, amountRate) => {
      const eligible = discountPercent <= 30; const ratePercent = eligible ? discountRate + amountRate : 0;
      return { title, customer, dateLabel, amountToman, discountPercent, eligible, discountRate: eligible ? discountRate : 0, amountRate: eligible ? amountRate : 0, ratePercent, commissionToman: Math.round(amountToman * ratePercent / 100) };
    };
    const deals = [mk('معامله‌ی نمونه ۱', 'مشتری نمونه', '۱۴۰۵/۰۸/۲۰', 510000000, 0, 5, 5), mk('معامله‌ی نمونه ۲', 'مشتری نمونه', '۱۴۰۵/۰۸/۱۴', 380300000, 6, 4, 4), mk('معامله‌ی نمونه ۳', 'مشتری نمونه', '۱۴۰۵/۰۸/۰۷', 33700000, 12, 3, 1), mk('معامله‌ی نمونه ۴', 'مشتری نمونه', '۱۴۰۵/۰۸/۰۲', 26200000, 35, 0, 0)];
    const sum = (k) => deals.reduce((t, x) => t + x[k], 0);
    const targetToman = 1200000000; const salesToman = sum('amountToman');
    const target = { jy: 1405, jm: 8, monthLabel: 'آبان ۱۴۰۵', targetToman, rewardToman: 10000000, rewardNote: '', rewardText: 'هر فروشِ بزرگ، با یک تماسِ کوچک شروع شده؛ امروز همان تماس را بگیر.', salesToman, remainingToman: Math.max(0, targetToman - salesToman), progress: Math.min(100, Math.floor((salesToman / targetToman) * 100)), achieved: salesToman >= targetToman };
    return { monthLabel: 'آبان ۱۴۰۵', target, targetMonth: { jy: 1405, jm: 8, label: 'آبان ۱۴۰۵' }, season: { label: 'پاییز ۱۴۰۵', dealsCount: 9, commissionToman: 61250000 },
      totals: { commissionToman: sum('commissionToman'), dealsCommissionToman: sum('commissionToman'), targetRewardToman: 0, dealsCount: deals.length, noInvoiceCount: 0, salesToman, avgRatePercent: 6.2, avgDiscountPercent: 13.2, nextTier: { rate: 5, remainingToman: 31200000, progress: 79 } }, deals };
  }
  const demoTag = '<span class="cm-demo">نمونه</span>';

  function commissionCard(d, demo) {
    const nt = d.totals.nextTier; const tg = d.target;
    const tgBar = tg ? `<div class="cm-card-next"><div class="hbar-track tb-bar"><div class="hbar-fill" data-progress="${tg.progress}"></div></div><span>${tg.achieved ? '🎯 به هدف این ماه رسیدی' : `${million(tg.remainingToman)} دیگر تا هدف <b>${million(tg.targetToman)}</b>`}${tg.rewardToman > 0 ? ` · 🎁 ${million(tg.rewardToman)}` : ''}</span></div>` : '';
    const next = tgBar || (nt ? `<div class="cm-card-next"><div class="hbar-track tb-bar"><div class="hbar-fill" data-progress="${Math.max(0, Math.min(100, Number(nt.progress) || 0))}"></div></div><span>${million(nt.remainingToman)} دیگر تا پله‌ی <b>${fmt.num(nt.rate)}٪</b> مبلغ</span></div>` : '');
    return `<section class="card cm-card" aria-label="پورسانت این ماه">
      <div class="cm-card-head"><span class="cm-card-chip" aria-hidden="true">${AP.icon('wallet')}</span><h3>پورسانت ${esc(d.monthLabel)}</h3>${demo ? demoTag : ''}<a class="cm-card-link" href="#/commission">جزئیات ←</a></div>
      <p class="cm-card-sub">${fmt.num(d.totals.dealsCount)} معامله‌ی موفق در دیدار</p>
      <p class="cm-card-amount"><span>${fmt.num(d.totals.commissionToman)}</span><small>تومان</small></p>
      ${next}
      <div class="cm-card-foot">${d.totals.targetRewardToman > 0 ? `<span class="cm-card-pill alt">🎁 شامل تشویقی ${million(d.totals.targetRewardToman)}</span>` : ''}<span class="cm-card-pill">میانگین ${fmt.num(d.totals.avgRatePercent)}٪</span>${d.season ? `<span class="cm-card-pill alt">${esc(d.season.label)}: ${million(d.season.commissionToman)}</span>` : ''}</div></section>`;
  }

  // ---------- وضعیت تیمی فروش: دو لیدربرد (تعداد فاکتور / مبلغ فاکتور)؛ مبلغ فقط برای ردیف خودِ شخص ----------
  const MEDAL = ['🥇', '🥈', '🥉'];
  const initial = (n) => (AP.initials ? AP.initials(n) : String(n).slice(0, 1));
  // دایره‌ی آواتار: عکس پروفایل (در صورت وجود) از سازوکار مشترک avatar.js؛ سابق‌ها (userId رشته‌ای) فقط حرف اول
  const av = (x, cls) => (Number.isInteger(x.userId) && AP.avatar ? AP.avatar(x.name, cls, x.userId) : `<span class="avatar ${cls}">${esc(initial(x.name))}</span>`);
  const formerTag = (x) => (x.isFormer ? '<i class="tb-former">سابق</i>' : '');
  const HIDDEN = '<span class="tb-val--hidden" aria-label="مبلغ برای شما نمایش داده نمی‌شود">••••</span>';
  const chip = (label, val) => `<span class="tb-chip"><i>${label}</i><b>${val}</b></span>`;

  // سکوی سه نفر اول (ترتیب بصری: ۲، ۱، ۳)
  function podium(rows, valueHtml, subHtml) {
    const top = rows.filter((x) => x.rank <= 3); if (!top.length) return '';
    const order = [2, 1, 3].map((r) => top.find((x) => x.rank === r)).filter(Boolean);
    return `<div class="tb-podium">${order.map((x) => `<div class="tb-pod tb-pod--${x.rank}${x.isMe ? ' is-me' : ''}">
      ${x.rank === 1 ? '<span class="tb-crown" aria-hidden="true">👑</span>' : ''}<span class="tb-pod-avwrap">${av(x, 'tb-pod-av')}<i class="tb-pod-medal" aria-hidden="true">${MEDAL[x.rank - 1]}</i></span>
      <b class="tb-pod-name">${esc(x.name)}${formerTag(x)}${x.isMe ? '<i class="tb-me">شما</i>' : ''}</b><span class="tb-pod-sub">${subHtml(x)}</span>
      <div class="tb-pod-step"><span class="tb-pod-val">${valueHtml(x)}</span><span class="tb-pod-no">${fmt.num(x.rank)}</span></div></div>`).join('')}</div>`;
  }

  // فهرست جزئیاتِ همه‌ی رتبه‌ها (ردیف: رتبه | نام + چیپ‌های جزئیات | مقدار اصلی + نوار)
  function detailRow(x, mainHtml, barPct, chips) {
    return `<li class="tb-row${x.isMe ? ' is-me' : ''}"><span class="tb-rank${x.rank <= 3 ? ` tb-rank--${x.rank}` : ''}">${x.rank <= 3 ? MEDAL[x.rank - 1] : fmt.num(x.rank)}</span>
      <div class="tb-row-main"><span class="tb-name">${esc(x.name)}${formerTag(x)}${x.isMe ? '<i class="tb-me">شما</i>' : ''}</span><div class="tb-chips">${chips}</div></div>
      <div class="tb-row-val">${mainHtml}${barPct != null ? `<div class="hbar-track tb-bar"><div class="hbar-fill" data-progress="${barPct}"></div></div>` : ''}</div></li>`;
  }

  function countView(p) {
    const max = Math.max(1, ...p.byCount.map((x) => x.count));
    const rows = p.byCount.map((x) => detailRow(x, `<span class="tb-val"><b>${fmt.num(x.count)}</b> فاکتور</span>`, Math.max(4, Math.round((x.count / max) * 100)),
      chip('سهم از کل', `${fmt.num(x.sharePercent)}٪`) + (x.noInvoiceCount ? chip('معامله‌ی بدون فاکتور', fmt.num(x.noInvoiceCount)) : '') + (x.gapToPrev != null ? chip('فاصله تا نفر بالاتر', `${fmt.num(x.gapToPrev)} فاکتور`) : chip('', '👑 پیشتاز')))).join('');
    return `${podium(p.byCount, (x) => `${fmt.num(x.count)}`, (x) => `فاکتور · سهم ${fmt.num(x.sharePercent)}٪`)}
      <section class="card tb-card"><h3>🏆 جدول تعداد فاکتور فروش</h3><ol class="tb-list">${rows}</ol></section>`;
  }
  function amountView(p) {
    const vis = p.byAmount.filter((x) => x.amountToman != null);
    const max = Math.max(1, ...vis.map((x) => x.amountToman));
    const hidesOthers = p.byAmount.some((x) => x.amountToman == null);
    const rows = p.byAmount.map((x) => (x.amountToman == null
      ? detailRow(x, `<span class="tb-val">${HIDDEN}</span>`, null, chip('تعداد', `${fmt.num(x.count)} فاکتور`))
      : detailRow(x, `<span class="tb-val"><b>${million(x.amountToman)}</b> تومان</span>`, Math.max(4, Math.round((x.amountToman / max) * 100)),
        chip('تعداد', `${fmt.num(x.count)} فاکتور`) + chip('میانگین فاکتور', million(x.avgInvoiceToman)) + chip('بزرگ‌ترین فاکتور', million(x.maxInvoiceToman)) + chip('میانگین تخفیف', `${fmt.num(x.avgDiscountPercent)}٪`) + chip('پورسانت', `${fmt.num(x.commissionToman)}`)))).join('');
    return `${podium(p.byAmount, (x) => (x.amountToman != null ? million(x.amountToman) : HIDDEN), (x) => (x.amountToman != null ? `تومان · ${fmt.num(x.count)} فاکتور` : `${fmt.num(x.count)} فاکتور`))}
      <section class="card tb-card"><h3>💎 جدول مبلغ فاکتور فروش</h3><ol class="tb-list">${rows}</ol>${hidesOthers ? '<p class="tb-note"><span aria-hidden="true">🔒</span> فقط رتبه‌ی همکاران دیده می‌شود؛ مبلغ شما مخصوص خودتان است.</p>' : ''}</section>`;
  }

  // نوار خلاصه‌ی بازه (تعداد فاکتور برای همه؛ مبلغ و پورسانت کل فقط ادمین/مالک)
  function summaryStrip(sm) {
    if (!sm) return '';
    const tiles = [
      { tone: 'blue', icon: 'trend', label: 'فاکتور', valueHtml: `<span class="prk-v">${fmt.num(sm.count)}</span>`, hint: 'فروش تیم' },
      { tone: 'green', icon: 'employees', label: 'فروشنده‌ی فعال', valueHtml: `<span class="prk-v">${fmt.num(sm.activeMembers)}</span><span class="prk-u">از ${fmt.num(sm.members)}</span>` },
    ];
    if (sm.amountToman != null) tiles.push({ tone: 'purple', icon: 'wallet', label: 'جمع فروش', valueHtml: AP.glanceMoney(sm.amountToman) }, { tone: 'orange', icon: 'wallet', label: 'جمع پورسانت', valueHtml: AP.glanceMoney(sm.commissionToman) });
    return `<div data-sum-src hidden>${AP.glance.grid([{ label: 'تیم', tone: 'blue', tiles }])}</div>`;
  }

  function boardPanel(id, p, active) {
    return `<div class="tb-panel${active ? ' is-active' : ''}" data-tb-panel="${id}"><div class="tb-period">${esc(p.label)}</div>${summaryStrip(p.summary)}
      <div class="tb-tabs tb-tabs--metric" role="tablist" aria-label="نوع رتبه‌بندی"><button type="button" class="tb-tab is-active" role="tab" aria-selected="true" data-tb-metric="count">🏆 تعداد فاکتور</button><button type="button" class="tb-tab" role="tab" aria-selected="false" data-tb-metric="amount">💎 مبلغ فاکتور</button></div>
      <div class="tb-metric is-active" data-tb-metric-panel="count">${countView(p)}</div>
      <div class="tb-metric" data-tb-metric-panel="amount">${amountView(p)}</div></div>`;
  }
  function teamBoardHtml(d) {
    const tabs = [['month', 'ماهانه', d.month], ['season', 'فصلی', d.season], ['all', 'کل زمان', d.all]].filter((t) => t[2]);
    return `<div class="view-header"><div><h2>وضعیت تیمی فروش</h2><div class="sub">رتبه‌ی تیم فروش · مبلغ فاکتور هر نفر فقط برای خودش (و سرپرست/مدیریت) نمایش داده می‌شود</div></div></div>
      <div class="tb-tabs" role="tablist">${tabs.map(([id, label], k) => `<button type="button" class="tb-tab${k === 0 ? ' is-active' : ''}" role="tab" aria-selected="${k === 0}" data-tb-tab="${id}">${label}</button>`).join('')}</div>
      ${tabs.map(([id, , p], k) => boardPanel(id, p, k === 0)).join('')}`;
  }
  // کارت پورسانت اعضا (ادمین/مالک/سرپرست)؛ هر کارت به جزئیات همان همکار می‌رود
  function membersHtml(m) {
    if (!m || !m.members || !m.members.length) return '';
    return `<section class="tb-members"><h3 class="tb-members-title">کارت پورسانت اعضا <span>${esc(m.monthLabel)}</span></h3>
      <div class="tb-members-grid">${m.members.map((x) => `<a class="card tb-member${x.isFormer ? ' is-former' : ''}" href="#/salesmember/${encodeURIComponent(x.userId)}">${av(x, 'tb-pod-av')}
        <div class="tb-member-main"><b>${esc(x.name)}${formerTag(x)}</b><span>${fmt.num(x.dealsCount || 0)} معامله · ${million(x.salesToman)} فروش</span></div>
        <div class="tb-member-com"><em>پورسانت ماه</em><b>${fmt.num(x.commissionToman || 0)}</b></div></a>`).join('')}</div></section>`;
  }
  function mountBoard(page) {
    page.addEventListener('click', (e) => {
      const m = e.target.closest('[data-tb-metric]');
      if (m) {
        const panel = m.closest('.tb-panel');
        panel.querySelectorAll('[data-tb-metric]').forEach((b) => { const on = b === m; b.classList.toggle('is-active', on); b.setAttribute('aria-selected', String(on)); });
        panel.querySelectorAll('[data-tb-metric-panel]').forEach((p) => p.classList.toggle('is-active', p.dataset.tbMetricPanel === m.dataset.tbMetric));
        return;
      }
      const t = e.target.closest('[data-tb-tab]'); if (!t) return;
      page.querySelectorAll('[data-tb-tab]').forEach((b) => { const on = b === t; b.classList.toggle('is-active', on); b.setAttribute('aria-selected', String(on)); });
      page.querySelectorAll('[data-tb-panel]').forEach((p) => p.classList.toggle('is-active', p.dataset.tbPanel === t.dataset.tbTab));
    });
  }

  // بعد از ورود: اگر کاربر به دیدار نگاشت شده، دو آیتم «پورسانت من» و «وضعیت تیمی فروش» به منو اضافه می‌شود (خطا ⇒ بی‌صدا، منو دست‌نخورده)
  AP.probeSales = async function probeSales() {
    try {
      const r = await AP.api('/admin/me/commission');
      if (!r) return;
      AP.state.sales = !!r.commission; AP.state.salesTeam = !!r.canViewTeam; AP.state.salesDemo = !r.commission && AP.isOwnerMe();
      if (!AP.state.sales && !AP.state.salesTeam && !AP.state.salesDemo) return;
      AP.rebuildNav();
      const key = (String(location.hash).match(/^#\/([^/?]+)/) || [])[1] || 'dashboard';
      if (AP.setActiveNav) AP.setActiveNav(key);
    } catch (_) { /* غیرحیاتی */ }
  };
  AP.commissionUi = { sampleData, membersHtml, commissionHtml, commissionCard, teamBoardHtml };
  // ---------- نوار بازه‌ی زمانی (این ماه / ماه قبل / این فصل / کل زمان / بازه‌ی دلخواه) ----------
  const J = window.Jalali;
  const defaultRange = () => {
    if (AP.state.salesRange) return AP.state.salesRange;
    const to = fmt.today(); const j = J.isoToJalali(to);
    return { from: J.jalaliToIso(j.jy, j.jm, 1), to };
  };
  // «کل زمان» و بازه‌ی دلخواهِ آزاد فقط برای ادمین/مالک/سرپرست؛ بقیه فقط چیپ‌های ماه/ماه قبل/فصل (سرور هم کف می‌گذارد)
  const rangeShell = (priv, presets, inHero) => {
    const r = defaultRange();
    return `<div class="${inHero ? '' : 'cm-range'}" data-sales-range>${AP.rangeBar.html({ from: r.from, to: r.to, label: inHero ? 'بازه' : 'بازه‌ی زمانی', presets: presets && !priv ? presets : (priv ? ['month', 'lastMonth', 'season', 'all'] : ['month', 'lastMonth', 'season']), fields: priv })}</div>`;
  };
  // mount مشترک: با هر تغییر بازه، body را از load(from, to) دوباره می‌سازد
  // خلاصه‌ی بازه داخل کارت بالا (کنار هیرو و نوار بازه) می‌نشیند؛ بدنه فقط منبع آن را می‌سازد
  function syncSummary(page) {
    const slot = page.querySelector('[data-sum-slot]'); if (!slot) return;
    const src = page.querySelector('[data-sum-src]');
    slot.innerHTML = src ? src.innerHTML : '';
    if (src) src.remove();
    AP.glance.mount(page);
  }
  function mountRange(page, load, after) {
    const root = page.querySelector('[data-sales-range]'); const body = page.querySelector('[data-sales-body]');
    if (!root || !body) return;
    if (AP.dates && AP.dates.mount) AP.dates.mount(root);
    let seq = 0;
    AP.rangeBar.bind(root, {
      onApply: async (from, to) => {
        AP.state.salesRange = { from, to }; const me = (seq += 1);
        const ex = page.querySelector('[data-sales-export]'); if (ex) ex.innerHTML = exportBtn(from, to);
        body.setAttribute('aria-busy', 'true');
        const html = await load(from, to).catch(() => '<div class="card"><div class="empty">بارگذاری انجام نشد؛ دوباره تلاش کنید.</div></div>');
        if (me !== seq) return;
        body.innerHTML = html; body.removeAttribute('aria-busy');
        if (after) after(page);
        body.querySelectorAll('[data-progress]').forEach((el) => el.style.setProperty('--progress', `${Math.max(0, Math.min(100, Number(el.dataset.progress) || 0))}%`));
      },
    });
  }
  const exportBtn = (from, to) => AP.exportBar({ path: '/api/admin/sales-team/export', params: { from, to }, formats: [['xlsx', 'اکسل برای حسابداری']], print: false });
  const qs = (from, to) => `from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;
  const EMPTY_TEAM = '<div class="card"><div class="empty">در این بازه فاکتور فروشی ثبت نشده است.</div></div>';
  const clampNote = (lb) => (lb && lb.range && lb.range.clamped ? `<p class="tb-note cm-clamp">برای شما بازه از ${esc(fmt.dateLong ? fmt.dateLong(lb.range.from) : lb.range.from)} محدود شد.</p>` : '');
  async function teamBody(from, to) {
    const [data, members] = await Promise.all([AP.api(`/admin/sales-team/leaderboard?${qs(from, to)}`).then((r) => r && r.leaderboard).catch(() => null), AP.api(`/admin/sales-team/members?${qs(from, to)}`).catch(() => null)]);
    const mem = membersHtml(members);
    if (!data || !data.range || !data.byCount || !data.byCount.some((x) => x.count > 0)) return EMPTY_TEAM + mem;
    return `${clampNote(data)}${boardPanel('range', data, true)}${mem}`;
  }

  // رویدادهای فرم هدف (delegation روی صفحه؛ بدنه با تغییر بازه دوباره ساخته می‌شود)
  function bindTarget(page, { userId, url, title }) {
    const reload = async () => {
      const rg = defaultRange(); const x = await AP.api(url(rg.from, rg.to)).catch(() => null);
      const body = page.querySelector('[data-sales-body]');
      if (!x || !x.commission || !body) return;
      body.innerHTML = commissionHtml(x.commission, title, { canSetTarget: x.canSetTarget });
      body.querySelectorAll('[data-progress]').forEach((el) => el.style.setProperty('--progress', `${Math.max(0, Math.min(100, Number(el.dataset.progress) || 0))}%`));
    };
    const monthOf = () => { const j = J.isoToJalali(defaultRange().from); return { year: j.jy, month: j.jm }; };
    page.addEventListener('click', async (e) => {
      const t = e.target.closest('[data-target-edit], [data-target-cancel], [data-target-del]'); if (!t) return;
      const panel = page.querySelector('[data-target-panel]');
      if (t.matches('[data-target-edit]')) { if (panel) { panel.hidden = false; const f = panel.querySelector('input'); if (f) f.focus(); panel.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } return; }
      if (t.matches('[data-target-cancel]')) { if (panel) panel.hidden = true; return; }
      const yes = await AP.confirmBox({ title: 'حذف هدف ماهانه', message: 'هدف و تشویقیِ این ماه حذف شود؟', confirmText: 'حذف', danger: true });
      if (!yes) return;
      try { await AP.api(`/admin/sales-team/members/${encodeURIComponent(userId)}/target`, { method: 'DELETE', body: monthOf() }); AP.toast('هدف حذف شد.'); await reload(); } catch (err) { AP.toast((err && err.message) || 'حذف انجام نشد.', true); }
    });
    page.addEventListener('input', (e) => {
      const inp = e.target.closest('[data-money]'); if (!inp) return;
      const raw = digitsOnly(inp.value); inp.value = raw ? Number(raw).toLocaleString('en-US') : '';
      const h = inp.parentElement.querySelector('[data-money-hint]'); if (h) h.textContent = raw ? `${million(Number(raw))} تومان` : '';
    });
    page.addEventListener('submit', async (e) => {
      const f = e.target.closest('[data-target-form]'); if (!f) return;
      e.preventDefault();
      const targetToman = Number(digitsOnly(f.elements.targetToman.value)); const rewardToman = Number(digitsOnly(f.elements.rewardToman.value) || 0);
      if (!(targetToman > 0)) { AP.toast('مبلغ هدف را وارد کنید.', true); f.elements.targetToman.focus(); return; }
      const btn = f.querySelector('[type="submit"]'); if (btn) btn.disabled = true;
      try {
        await AP.api(`/admin/sales-team/members/${encodeURIComponent(userId)}/target`, { method: 'PUT', body: { ...monthOf(), targetToman, rewardToman, rewardNote: f.elements.rewardNote.value.trim() } });
        AP.toast('هدف ذخیره شد.'); await reload();
      } catch (err) { AP.toast((err && err.message) || 'ذخیره انجام نشد.', true); if (btn) btn.disabled = false; }
    });
  }

  // ---------- «رشد من»: روند ۶ ماه اخیر نسبت به خودِ کاربر ----------
  const GR_TABS = [
    { id: 'sales', label: 'فروش', unit: 'تومان', field: 'salesToman', auto: true },
    { id: 'deals', label: 'معامله‌ی موفق', unit: 'معامله', field: 'dealsCount', auto: true },
  ];
  const grFull = (tab, v) => (tab.id === 'sales' ? `${million(v)} <small>تومان</small>` : `${fmt.num(v)} <small>${tab.unit}</small>`);
  const grShort = (tab, v) => (tab.id === 'sales' ? (v >= 1e6 ? fmt.num(Math.round(v / 1e5) / 10) : fmt.num(v)) : fmt.num(v));
  // نمودار مساحتی نرم (SVG فقط برای شکل؛ برچسب‌ها HTML تا تیز بمانند). جدیدترین ماه سمت راست (RTL).
  const delta = (cur, prev) => (prev === 0 ? (cur > 0 ? 'new' : 0) : Math.round(((cur - prev) / prev) * 100));
  function grChart(rows, tab) {
    const W = 600; const H = 190; const top = 20; const bot = 10; const n = rows.length; const vals = rows.map((r) => r[tab.field]); const max = Math.max(1, ...vals);
    const X = (i) => Math.round(W - ((i + 0.5) * W) / n); const Y = (v) => Math.round(H - bot - ((H - top - bot) * v) / max);
    const pts = vals.map((v, i) => [X(i), Y(v)]).reverse(); // چپ → راست برای مسیر
    let d = `M${pts[0][0]},${pts[0][1]}`;
    for (let i = 1; i < pts.length; i += 1) { const mx = Math.round((pts[i - 1][0] + pts[i][0]) / 2); d += ` C${mx},${pts[i - 1][1]} ${mx},${pts[i][1]} ${pts[i][0]},${pts[i][1]}`; }
    const area = `${d} L${pts[pts.length - 1][0]},${H} L${pts[0][0]},${H} Z`;
    const grid = [0, 0.5, 1].map((f) => { const y = Math.round(top + (H - top - bot) * f); const v = Math.round(max * (1 - f)); return `<line class="gr-grid" x1="0" x2="${W}" y1="${y}" y2="${y}"/>${f < 1 ? `<text class="gr-yl" x="6" y="${y - 6}">${grShort(tab, v)}</text>` : ''}`; }).join('');
    const pk = vals.indexOf(max); const peak = max > 0 && pk !== n - 1 ? `<text class="gr-peak" x="${X(pk)}" y="${Y(max) - 14}" text-anchor="middle">🏆 اوج</text>` : '';
    const dots = vals.map((v, i) => `<circle class="gr-dot${i === n - 1 ? ' is-cur' : ''}" cx="${X(i)}" cy="${Y(v)}" r="${i === n - 1 ? 7 : 4.5}"><title>${esc(rows[i].label)}: ${grShort(tab, v)}${tab.id === 'sales' ? ' میلیون تومان' : ` ${tab.unit}`}</title></circle>`).join('');
    const avg = vals.reduce((t, v) => t + v, 0) / n; const ay = Y(avg); const cx = X(n - 1); const cy = Y(vals[n - 1]);
    const guide = `<line class="gr-guide" x1="${cx}" x2="${cx}" y1="${cy}" y2="${H}"/><line class="gr-avg" x1="0" x2="${W}" y1="${ay}" y2="${ay}"/><circle class="gr-halo" cx="${cx}" cy="${cy}" r="16"/>`;
    const svg = `<svg class="gr-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="نمودار ${esc(tab.label)} در ۶ ماه اخیر"><defs><linearGradient id="grline" x1="0" y1="0" x2="1" y2="0"><stop offset="0" class="gr-l1"/><stop offset="1" class="gr-l2"/></linearGradient><linearGradient id="grfill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" class="gr-s1"/><stop offset="1" class="gr-s2"/></linearGradient></defs>${grid}<path class="gr-area" d="${area}"/>${guide}<path class="gr-line" pathLength="1" d="${d}"/>${dots}${peak}</svg>`;
    const axis = rows.map((r, i) => {
      const dl = i > 0 ? delta(vals[i], vals[i - 1]) : null; const cur = i === n - 1;
      const tag = dl === null ? '' : (dl === 'new' ? '<i class="gr-tag is-up">جدید</i>' : (dl === 0 ? '' : `<i class="gr-tag ${dl > 0 ? 'is-up' : 'is-down'}">${dl > 0 ? '▲' : '▼'} ${fmt.num(Math.abs(dl))}٪</i>`));
      return `<li class="gr-ax${cur ? ' is-cur' : ''}"><b class="gr-val">${grShort(tab, vals[i])}</b><span class="gr-mon">${esc(r.label)}</span>${tag}</li>`;
    }).reverse().join('');
    return `<div class="gr-plot">${svg}<ol class="gr-axis">${axis}</ol><div class="gr-legend"><span><i class="gr-lg gr-lg--avg"></i>میانگین ۶ ماه</span><span><i class="gr-lg gr-lg--cur"></i>ماه جاری</span></div></div>`;
  }
  function grDelta(d) {
    if (d === null) return '<span class="gr-delta is-flat">ماه قبلی برای مقایسه نیست</span>';
    if (d === 'new') return '<span class="gr-delta is-up">▲ شروع رشد؛ ماه قبل صفر بود</span>';
    if (d === 0) return '<span class="gr-delta is-flat">بدون تغییر نسبت به ماه قبل</span>';
    return `<span class="gr-delta ${d > 0 ? 'is-up' : 'is-down'}">${d > 0 ? '▲' : '▼'} ${fmt.num(Math.abs(d))}٪ ${d > 0 ? 'رشد' : 'کاهش'} نسبت به ماه قبل</span>`;
  }
  function growthHtml(g, tabId) {
    const tabs = GR_TABS.filter((t) => !t.auto || g.hasSales);
    const tab = tabs.find((t) => t.id === tabId) || tabs[0];
    const sm = g.summary[tab.id]; const cur = g.months[g.months.length - 1]; const vv = g.months.map((r) => r[tab.field]); const first = vv[0]; const last = vv[vv.length - 1];
    const tot = first > 0 ? Math.round(((last - first) / first) * 100) : null;
    const trendRow = tot === null ? '' : `<div><em>رشد از ${esc(g.months[0].label)}</em><b class="gr-trend ${tot >= 0 ? 'is-up' : 'is-down'}">${tot >= 0 ? '▲' : '▼'} ${fmt.num(Math.abs(tot))}٪</b></div>`;
    let jb = null; vv.forEach((v, i) => { if (i > 0 && v > vv[i - 1] && (jb === null || v - vv[i - 1] > vv[jb] - vv[jb - 1])) jb = i; });
    const jumpRow = jb === null ? '' : `<div><em>بیشترین جهش</em><b>${esc(g.months[jb].label)}</b></div>`;
    const bestRow = g.months.reduce((m, r) => (r[tab.field] >= m[tab.field] ? r : m), g.months[0]);
    const curTxt = tab.id === 'sales' ? `${million(sm.current)} <small>تومان</small>` : `${fmt.num(sm.current)} <small>${tab.unit}</small>`;
    return `<section class="card gr-card" data-growth-card aria-label="رشد من">
      <header class="gr-head"><div><h3>رشد من</h3><div class="sub">خودت را با ماه‌های قبلِ خودت مقایسه کن · ۶ ماه اخیر</div></div></header>
      <div class="gr-tabs" role="tablist">${tabs.map((t) => `<button type="button" role="tab" class="gr-tab${t.id === tab.id ? ' is-on' : ''}" aria-selected="${t.id === tab.id}" data-gr-tab="${t.id}">${t.label}</button>`).join('')}</div>
      <div class="gr-body"><div class="gr-stats">
        <div class="gr-now"><em>${esc(cur.label)}</em><b>${curTxt}</b>${grDelta(sm.delta)}${sm.isBest ? '<span class="gr-best">🏆 بهترین ماه ۶ ماه اخیر</span>' : ''}</div>
        <div class="gr-mini"><div><em>میانگین ماهانه</em><b>${grFull(tab, Math.round(sm.total / g.months.length))}</b></div><div><em>بهترین ماه</em><b>${esc(bestRow.label)}</b></div><div><em>مجموع ۶ ماه</em><b>${grFull(tab, sm.total)}</b></div>${jumpRow}${trendRow}</div>
      </div>
      ${grChart(g.months, tab)}</div></section>`;
  }
  async function mountGrowth(host, url = '/admin/me/growth') {
    if (!host) return;
    let g; try { g = await AP.api(url); } catch (_) { return; }
    if (!g || !g.hasSales) return; // بدون ایمیل دیدار داده‌ای برای نمودار نیست
    let tabId = null;
    const draw = () => {
      host.innerHTML = growthHtml(g, tabId);
      $$('[data-gr-tab]', host).forEach((b) => b.addEventListener('click', () => { tabId = b.dataset.grTab; draw(); }));
    };
    draw();
  }
  AP.view('commission', {
    skeleton: 'plan',
    perm: 'me.read',
    async render() {
      const r0 = defaultRange();
      const mine = await AP.api(`/admin/me/commission?${qs(r0.from, r0.to)}`).catch(() => null);
      let data = mine && mine.commission;
      const demo = !data && AP.isOwnerMe(); if (demo) data = sampleData();
      if (!data) return { html: `${AP.glance({ hero: { title: 'پورسانت من', icon: 'wallet' } })}<div class="card"><div class="empty">پورسانت فقط برای تیم فروش است (یا ایمیل دیدار شما هنوز ثبت نشده).</div></div>`, mount() {} };
      if (demo) return { html: `<div class="cm-demo-banner">${demoTag} این صفحه فقط یک نمونه برای دیدن ظاهر است؛ داده‌ی واقعی نیست.</div>${commissionHtml(data)}<div data-growth></div>`, mount(page) { mountGrowth(page.querySelector('[data-growth]'), '/admin/me/growth?demo=1'); } };
      return {
        html: `${rangeShell(['admin', 'owner'].includes(AP.state.me.role) || !!AP.state.salesTeam, ['month', 'lastMonth', 'season'])}<div data-sales-body>${commissionHtml(data, undefined, { canSetTarget: mine.canSetTarget })}</div><div data-growth></div>`,
        mount(page) { mountGrowth(page.querySelector('[data-growth]')); if (mine.canSetTarget) bindTarget(page, { userId: mine.userId, url: (f, t) => `/admin/me/commission?${qs(f, t)}`, title: undefined }); mountRange(page, async (from, to) => { const x = await AP.api(`/admin/me/commission?${qs(from, to)}`); return x && x.commission ? commissionHtml(x.commission, undefined, { canSetTarget: x.canSetTarget }) : EMPTY_TEAM; }); },
      };
    },
  });
  AP.view('salesteam', {
    skeleton: 'plan',
    perm: 'me.read',
    async render() {
      if (!AP.state.sales && !AP.state.salesTeam && !AP.isOwnerMe()) return { html: `${AP.glance({ hero: { title: 'وضعیت تیمی فروش', icon: 'trend' } })}<div class="card"><div class="empty">این بخش مخصوص تیم فروش است.</div></div>`, mount() {} };
      const r0 = defaultRange();
      const body = await teamBody(r0.from, r0.to);
      return {
        html: `${AP.glance({
          hero: {
            title: 'وضعیت تیمی فروش', icon: 'trend',
            metaHtml: 'رتبه‌ی تیم فروش · مبلغ فاکتور هر نفر فقط برای خودش (و سرپرست/مدیریت) نمایش داده می‌شود',
            actionsHtml: AP.state.salesTeam ? `<span data-sales-export>${exportBtn(r0.from, r0.to)}</span>` : '',
          },
          range: rangeShell(!!AP.state.salesTeam, null, true),
        }).replace(/<\/section>\s*$/, '<div data-sum-slot></div></section>')}<div data-sales-body>${body || '<div class="card"><div class="empty">در این بازه فاکتور فروشی ثبت نشده است.</div></div>'}</div>`,
        mount(page) { mountBoard(page); syncSummary(page); mountRange(page, teamBody, syncSummary); },
      };
    },
  });
  // کارت پورسانتِ یک همکار برای ادمین/مالک/سرپرست (دسترسی در سرور)
  AP.view('salesmember', {
    skeleton: 'plan',
    perm: 'me.read',
    navId: 'salesteam',
    async render(param) {
      let pid = String(param); try { pid = decodeURIComponent(pid); } catch (_) { /* همان مقدار */ }
      const r0 = defaultRange(); const url = (f, t) => `/admin/sales-team/members/${encodeURIComponent(pid)}?${qs(f, t)}`;
      const r = await AP.api(url(r0.from, r0.to)).catch(() => null);
      const back = '<a class="tb-back" href="#/salesteam">← وضعیت تیمی فروش</a>';
      if (!r || !r.commission) return { html: `${back}<div class="card"><div class="empty">این همکار پیدا نشد یا اجازه‌ی دیدنش را ندارید.</div></div>`, mount() {} };
      const title = `پورسانت ${r.name}${r.isFormer ? ' (سابق)' : ''}`;
      return {
        html: `${back}${rangeShell(true)}<div data-sales-body>${commissionHtml(r.commission, title, { canSetTarget: r.canSetTarget })}</div><div data-growth></div>`,
        mount(page) {
          mountGrowth(page.querySelector('[data-growth]'), `/admin/sales-team/members/${encodeURIComponent(pid)}/growth`);
          mountRange(page, async (from, to) => { const x = await AP.api(url(from, to)); return x && x.commission ? commissionHtml(x.commission, title, { canSetTarget: x.canSetTarget }) : EMPTY_TEAM; });
          if (r.canSetTarget) bindTarget(page, { userId: r.userId, url, title });
        },
      };
    },
  });
})();
