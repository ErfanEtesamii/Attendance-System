// مؤلفه‌ی مشترک «یک‌نگاه»: خلاصه‌ی بالای هر بخش (هویت/آیکون + بازه + شاخص‌ها + روند روزانه) در یک کارت فشرده.
// طراحی مرجع: نمای پرونده‌ی کارمند (.pfx در css/polish/53-profile-glance.css). این فایل همان مارک‌آپ را عمومی می‌کند.

(function () {
  'use strict';
  const AP = window.AP;
  const { esc, fmt } = AP;
  const icon = (n) => AP.icon(n);

  function tileHtml(t, mspan) {
    const tag = t.go ? 'button type="button"' : 'div';
    const end = t.go ? 'button' : 'div';
    const tone = t.zero ? 'gray' : (t.tone || 'brand');
    const spark = t.spark && !t.zero
      ? `<span class="pfx-ms" aria-hidden="true">${t.spark.map((v) => `<i data-h="${Math.round(Math.min(1, Math.max(0.12, v)) * 100)}"${v > 0 ? ' class="on"' : ''}></i>`).join('')}</span>`
      : '';
    const cls = `pfx-t${t.zero ? ' is-zero' : ''}${t.go ? ' is-link' : ''}${t.desk ? ' pfx-t--desk' : ''}`;
    return `<${tag} class="${cls}" data-tone="${esc(tone)}"${mspan ? ` data-mspan="${mspan}"` : ''}${t.go ? ` data-go="${esc(t.go)}"` : ''}>
      <span class="pfx-ti">${icon(t.zero ? 'check' : t.icon)}</span>
      <span class="pfx-tl">${esc(t.label)}</span>
      <span class="pfx-tv">${t.valueHtml}</span>
      <span class="pfx-th">${t.hint ? esc(t.hint) : '&nbsp;'}</span>
      ${spark}
    </${end}>`;
  }

  // روی گوشی همیشه ۳ستونه می‌شود؛ اگر باقیمانده‌ی تقسیم بر ۳ صفر نباشد، آخرین کاشی را می‌کشیم تا ردیف آخر خالی نماند
  function mobileSpanOf(n, i) {
    const rem = n % 3;
    if (!rem || i !== n - 1) return 0;
    return rem === 2 ? 2 : 3;
  }

  function groupHtml(g) {
    const tiles = g.tiles || [];
    const n = tiles.length;
    const cols = n > 5 ? 5 : Math.max(2, Math.min(5, n));
    const rows = Math.max(1, Math.ceil(n / 5));
    return `<div class="pfx-grp" data-cols="${cols}" data-rows="${rows}" aria-label="${esc(g.label || '')}">
      <div class="pfx-cap" data-tone="${esc(g.tone || 'gray')}"><b>${esc(g.label || '')}</b>${g.count ? `<span>${fmt.num(g.count)}</span>` : ''}</div>
      ${tiles.map((t, i) => tileHtml(t, mobileSpanOf(n, i))).join('')}
    </div>`;
  }

  function sparkHtml(sp) {
    if (!sp) return '';
    const legend = (sp.legend || []).filter((l) => l.n).map((l) => `<span data-g="${esc(l.g)}"><i></i>${esc(l.label)} <b>${fmt.num(l.n)}</b></span>`).join('');
    const avgLeg = sp.avgText ? `<span class="pfx-avgleg"><i></i>${esc(sp.avgLabel || 'میانگین')} <b>${esc(sp.avgText)}</b></span>` : '';
    const bars = (sp.bars || []).map((b) => `<i class="pfx-bar" data-g="${esc(b.g)}" data-h="${Math.max(2, Math.min(100, Math.round(b.h)))}" title="${esc(b.tip || '')}"></i>`).join('');
    const avgBar = sp.avg != null ? `<span class="pfx-avg" data-h="${Math.max(0, Math.min(100, Math.round(sp.avg)))}"></span>` : '';
    return `<div class="pfx-spark">
      <div class="pfx-sp-head">
        <b>${esc(sp.title || '')}</b>
        <span class="pfx-leg">${legend}${avgLeg}</span>
      </div>
      <div class="pfx-bars" role="img" aria-label="${esc(sp.title || 'نمودار روند')}">${bars ? avgBar + bars : `<span class="pfx-nodata">${esc(sp.emptyText || 'در این بازه رکوردی ثبت نشده است.')}</span>`}</div>
    </div>`;
  }

  function heroHtml(h) {
    const avatar = h.avatarHtml || (h.icon ? `<span class="avatar lg pfx-icon-tile" aria-hidden="true">${icon(h.icon)}</span>` : '');
    return `<header class="pfx-id pfx-hero">
      ${avatar}
      <div class="pfx-who">
        <h2>${esc(h.title || '')}${h.demo ? ' <span class="pfx-demo">پیش‌نمایش نمونه</span>' : ''}</h2>
        ${h.tagsHtml ? `<div class="tags">${h.tagsHtml}</div>` : ''}
        ${h.metaHtml ? `<div class="pfx-meta">${h.metaHtml}</div>` : ''}
      </div>
      <div class="pfx-actions">${h.actionsHtml || ''}</div>
    </header>`;
  }

  function glance(opts) {
    const o = opts || {};
    const demo = !!(o.hero && o.hero.demo);
    const groups = (o.groups || []).slice(0, 3).map(groupHtml).join('');
    return `<section class="card pfx${demo ? ' is-demo' : ''}" aria-label="خلاصه‌ی وضعیت">
      ${heroHtml(o.hero || {})}
      ${o.range ? `<div class="pfx-range">${o.range}</div>` : ''}
      ${groups ? `<div class="pfx-grid">${groups}</div>` : ''}
      ${sparkHtml(o.spark)}
    </section>`;
  }

  // فقط شبکه‌ی کاشی‌ها (برای به‌روزرسانی زنده‌ی کارت) و کارت مستقل بدون هیرو
  glance.grid = (groups) => `<div class="pfx-grid">${(groups || []).slice(0, 3).map(groupHtml).join('')}</div>`;
  glance.solo = (groups) => `<section class="card pfx pfx--solo">${glance.grid(groups)}</section>`;

  glance.mount = function mount(page) {
    AP.$$('.pfx-bar, .pfx-avg, .pfx-ms i', page).forEach((b) => {
      if (b.dataset.h != null) b.style.setProperty('--h', `${b.dataset.h}%`);
    });
  };

  // مدت فشرده برای کاشی‌ها: «۲۳۴:۱۹ ساعت» (یک عدد + یک واحد)؛ زیر یک ساعت «۳۵ دقیقه»
  AP.glanceDur = (m) => {
    if (m == null || Number.isNaN(m)) return '<span class="prk-v">—</span>';
    const abs = Math.abs(Math.round(m)); const h = Math.floor(abs / 60); const r = abs % 60;
    if (!h) return `<span class="prk-v">${fmt.num(r)}</span><span class="prk-u">دقیقه</span>`;
    return `<span class="prk-v">${window.Jalali.toFaDigits(`${h}:${String(r).padStart(2, '0')}`)}</span><span class="prk-u">ساعت</span>`;
  };
  // پول فشرده: از یک میلیون به بالا «۱۷۱٫۴ میلیون تومان»، کمتر از آن عدد کامل + «تومان»
  AP.glanceMoney = (n) => {
    if (n == null || Number.isNaN(n)) return '<span class="prk-v">—</span>';
    if (Math.abs(n) >= 1e6) {
      const v = (Math.round(n / 1e5) / 10).toFixed(1).replace(/\.0$/, '').replace('.', '٫');
      return `<span class="prk-v">${window.Jalali.toFaDigits(v)}</span><span class="prk-u">میلیون تومان</span>`;
    }
    return `<span class="prk-v">${fmt.num(Math.round(n))}</span><span class="prk-u">تومان</span>`;
  };
  // همان مدت به‌صورت متن کوتاه برای توضیح زیر عدد
  AP.glanceDurText = (m) => {
    const abs = Math.abs(Math.round(m || 0)); const h = Math.floor(abs / 60);
    return h ? `${window.Jalali.toFaDigits(`${h}:${String(abs % 60).padStart(2, '0')}`)} ساعت` : `${fmt.num(abs)} دقیقه`;
  };
  AP.glance = glance;
}());
