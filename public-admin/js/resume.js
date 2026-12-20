// رزومه‌ی کارمند (تب «اطلاعات و ویرایش» در پروفایل) + آزمون MBTI.
// نمایش: کارت دوستونه (ستون کناری: هویت/تماس/مهارت نرم/زبان/مهارت فنی؛ ستون اصلی: درباره‌ی من/تحصیلات/سوابق شغلی).
// ویرایش: مودال؛ خودِ کارمند یا ادمین. فیلد خالی ⇒ «پر نشده» تا کارمند تکمیلش کند.
(function () {
  'use strict';
  const AP = window.AP;
  const { $, $$, esc } = AP;
  const faD = (v) => window.Jalali.toFaDigits(String(v == null ? '' : v));
  const EMPTY = '<span class="rs-empty">پر نشده</span>';
  const val = (v) => (v ? esc(faD(v)) : EMPTY);
  const LEVELS = ['مقدماتی', 'متوسط', 'پیشرفته', 'مسلط', 'زبان‌مادری'];
  // [حرف اول، حرف دوم، برچسب اول، برچسب دوم، عنوان عامل] — همان ترتیب و جفت‌های سرور (E/I, S/N, F/T, J/P)
  const AXES = [['E', 'I', 'برون‌گرا', 'درون‌گرا', 'ذهن'], ['S', 'N', 'حسی', 'شهودی', 'انرژی'], ['F', 'T', 'احساسی', 'منطقی', 'ماهیت'], ['J', 'P', 'اهل برنامه', 'منعطف', 'تاکتیک']];

  const ISO = /^\d{4}-\d{2}-\d{2}$/;
  const birthText = (v) => {
    if (!v) return '';
    if (!ISO.test(v)) return v;
    const j = window.Jalali.isoToJalali(v);
    return j ? `${j.jy}/${String(j.jm).padStart(2, '0')}/${String(j.jd).padStart(2, '0')}` : v;
  };
  // «فقط آیدی» ⇒ linkedin.com/in/<آیدی>
  const normLink = (raw) => {
    let v = String(raw || '').trim().replace(/^https?:\/\//i, '').replace(/^www\./i, '').replace(/^@/, '').replace(/\/+$/, '');
    if (!v) return '';
    if (/^linkedin\.com/i.test(v)) return v.replace(/^linkedin\.com/i, 'linkedin.com');
    if (/^in\//i.test(v)) return `linkedin.com/${v}`;
    if (/^[^/.\s]+$/.test(v)) return `linkedin.com/in/${v}`;
    return v;
  };

  const LAT = (v) => String(v == null ? '' : v).replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
  const normPhone = (v) => { let p = LAT(v).replace(/[\s\-()]/g, '').replace(/^\+98/, '0').replace(/^0098/, '0'); if (/^9\d{9}$/.test(p)) p = `0${p}`; return p; };
  const thisYear = () => window.Jalali.isoToJalali(new Date().toISOString().slice(0, 10)).jy;
  const yearSel = (name, label, v, nowLabel) => {
    const cur = LAT(v); const y = thisYear(); const opts = ['<option value="">—</option>'];
    if (nowLabel) opts.push(`<option value="${nowLabel}"${cur === nowLabel ? ' selected' : ''}>${nowLabel}</option>`);
    for (let i = y; i >= 1340; i -= 1) opts.push(`<option value="${i}"${cur === String(i) ? ' selected' : ''}>${faD(i)}</option>`);
    return `<label class="rs-f sm"><span>${label}</span><select name="${name}">${opts.join('')}</select></label>`;
  };

  const blank = () => ({
    about: '', birth: '',
    contact: { phone: '', email: '', city: '', address: '', link: '' },
    emergency: { name: '', relation: '', phone: '' },
    education: [], jobs: [], softSkills: [], languages: [], techSkills: [],
  });

  const sample = () => ({
    editable: false,
    mbti: { type: 'ENFJ', title: 'مربی', scores: { E: 62, I: 38, S: 44, N: 56, T: 31, F: 69, J: 81, P: 19 } },
    data: {
      about: 'کارمند منظم و اهل کار تیمی؛ علاقه‌مند به بهبود فرایندها و یادگیری ابزارهای تازه.', birth: '۱۳۷۹/۰۴/۱۲',
      contact: { phone: '۰۹۱۲۱۲۳۴۵۶۷', email: 'sample@example.com', city: 'اصفهان', address: '', link: '' },
      emergency: { name: 'نمونه', relation: 'برادر', phone: '۰۹۱۳۱۲۳۴۵۶۷' },
      education: [{ degree: 'کارشناسی علوم کامپیوتر', school: 'دانشگاه اصفهان', from: '۱۳۹۸', to: '۱۴۰۲' }],
      jobs: [{ title: 'کارشناس انبار', org: 'فرازهنر', desc: 'مدیریت ورود و خروج کالا و کنترل موجودی', from: '۱۴۰۳', to: 'اکنون' }],
      softSkills: ['کار تیمی', 'حل مسئله', 'مدیریت زمان'],
      languages: [{ name: 'انگلیسی', level: 'پیشرفته' }],
      techSkills: [{ name: 'Excel', level: 4 }, { name: 'Python', level: 3 }],
    },
  });

  // درصد هر جفت: A/(A+B)؛ برای نتیجه‌های ذخیره‌شده با درصد (جمع ۱۰۰) همان مقدار است
  const axisPct = (sc, a, b) => { const A = Number(sc[a]) || 0; const B = Number(sc[b]) || 0; const t = A + B; return t ? Math.round((A / t) * 100) : 50; };
  function mbtiBlock(m) {
    if (!m) return `<div class="rs-mbti is-none"><b>MBTI</b><span>آزمون هنوز انجام نشده</span></div>`;
    const s = m.scores || {};
    const letters = String(m.type || '').split('').map((ch, i) => `<u class="ax${i}">${esc(ch)}</u>`).join('');
    const bars = !m.scores ? '' : AXES.map(([a, b, la, lb, title], i) => {
      const pa = axisPct(s, a, b); const pb = 100 - pa;
      return `<div class="rs-axw ax${i}"><div class="rs-axt"><span>${title}</span><em class="ltr">${b} / ${a}</em></div><div class="rs-ax"><span class="${pa >= pb ? 'is-win' : ''}"><b>${faD(pa)}٪</b>${la}</span><i class="rs-axbar" data-pa="${pa}" data-win="${pa >= pb ? 'a' : 'b'}"><i></i></i><span class="${pb > pa ? 'is-win' : ''}"><b>${faD(pb)}٪</b>${lb}</span></div></div>`;
    }).join('');
    return `<div class="rs-mbti"><div class="rs-mbti-head"><div class="rs-mbti-letters" aria-label="${esc(m.type)}">${letters}</div><span class="rs-mbti-title">${esc(m.title || '')}</span></div>${bars}</div>`;
  }

  // آیکن‌های خطی کوچک برای ردیف‌های اطلاعات تماس
  const svg = (d) => `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const ICO = {
    phone: svg('<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"/>'),
    mail: svg('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>'),
    pin: svg('<path d="M12 21s7-6.2 7-11a7 7 0 0 0-14 0c0 4.8 7 11 7 11z"/><circle cx="12" cy="10" r="2.5"/>'),
    home: svg('<path d="M3 11 12 4l9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-5h4v5"/>'),
    link: svg('<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3A4 4 0 0 0 11 18.7l1-1"/>'),
    cake: svg('<path d="M4 21h16v-7a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2z"/><path d="M4 16c2 1.5 4 1.5 6 0s4-1.5 6 0 3 1 4 0"/><path d="M12 12V8"/><path d="M12 4c1 1 1 2 0 3-1-1-1-2 0-3z"/>'),
    sos: svg('<path d="M12 3 3 19h18z"/><path d="M12 10v4"/><path d="M12 17h.01"/>'),
  };
  const ci = (ic, label, html, cls = '') => `<div class="rs-ci-i ${cls}"><span class="rs-ci-ic" aria-hidden="true">${ICO[ic]}</span><div class="rs-ci-t"><em>${label}</em><b>${html}</b></div></div>`;

  function sideHtml(u, d, mbti) {
    const c = d.contact || {};
    const e = d.emergency || {};
    const hasSos = !!(e.name || e.phone);
    return `<aside class="rs-side">
      <div class="rs-id">${u.avatarHtml || AP.avatar(u.fullName, 'lg', u.id)}<h3>${esc(u.fullName)}</h3><p>${esc([AP.ROLE[u.role], u.department].filter(Boolean).join(' · '))}</p></div>
      ${mbtiBlock(mbti)}
      <h4>اطلاعات تماس</h4>
      <div class="rs-ci">
        ${ci('phone', 'تلفن', c.phone ? `<a class="rs-link ltr" href="tel:${esc(c.phone)}">${esc(faD(c.phone))}</a>` : EMPTY)}
        ${ci('mail', 'ایمیل', c.email ? `<a class="rs-link ltr" href="mailto:${esc(c.email)}">${esc(c.email)}</a>` : EMPTY)}
        ${ci('pin', 'شهر', val(c.city))}
        ${ci('home', 'آدرس', val(c.address), 'wide')}
        ${ci('link', 'لینک', c.link ? `<a class="rs-link ltr" href="https://${esc(c.link)}" target="_blank" rel="noopener noreferrer">${esc(c.link)}</a>` : EMPTY, 'wide')}
        ${ci('cake', 'تاریخ تولد', d.birth ? esc(faD(birthText(d.birth))) : EMPTY, 'wide')}
      </div>
      <h4>تماس اضطراری</h4>
      <div class="rs-sos">${hasSos
        ? `<span class="rs-sos-ic" aria-hidden="true">${ICO.sos}</span><div><b>${esc([e.name, e.relation && `(${e.relation})`].filter(Boolean).join(' '))}</b>${e.phone ? `<a class="rs-link ltr" href="tel:${esc(e.phone)}">${esc(faD(e.phone))}</a>` : ''}</div>`
        : `<span class="rs-sos-ic" aria-hidden="true">${ICO.sos}</span><div>${EMPTY}</div>`}</div>
    </aside>`;
  }

  function skillsHtml(d) {
    const chips = (d.softSkills || []).length ? `<div class="rs-chips">${d.softSkills.map((x) => `<span>${esc(x)}</span>`).join('')}</div>` : EMPTY;
    const dots = (n) => `<i class="rs-dots" data-lv="${n}"><u></u><u></u><u></u><u></u><u></u></i>`;
    const langs = (d.languages || []).length ? d.languages.map((l) => `<div class="rs-tech rs-lang"><span>${esc(l.name)}<small>${esc(l.level || '')}</small></span>${dots(Math.max(1, LEVELS.indexOf(l.level) + 1))}</div>`).join('') : EMPTY;
    const tech = (d.techSkills || []).length ? `<div class="rs-techs">${d.techSkills.map((t) => `<div class="rs-tech"><span><b class="ltr">${esc(t.name)}</b><small>سطح ${faD(t.level)} از ${faD(5)}</small></span><i class="rs-dots" data-lv="${t.level}"><u></u><u></u><u></u><u></u><u></u></i></div>`).join('')}</div>` : EMPTY;
    return `<section class="rs-skills"><h4>مهارت‌ها</h4><div class="rs-sk3"><div><h5>نرم</h5>${chips}</div><div><h5>زبان‌ها</h5>${langs}</div><div><h5>فنی</h5>${tech}</div></div></section>`;
  }

  const range = (r) => [r.from, r.to].filter(Boolean).map(faD).join(' – ');
  function mainHtml(d) {
    const edu = (d.education || []).length ? d.education.map((e) => `<div class="rs-tl"><div class="rs-tl-t"><b>${esc(e.degree || '')}</b><span>${esc(range(e))}</span></div><p>${esc(e.school || '')}</p></div>`).join('') : EMPTY;
    const jobs = (d.jobs || []).length ? d.jobs.map((j) => `<div class="rs-tl"><div class="rs-tl-t"><b>${esc(j.title || '')}</b><span>${esc(range(j))}</span></div><p>${esc([j.org, j.desc].filter(Boolean).join(' — '))}</p></div>`).join('') : EMPTY;
    return `<div class="rs-main">
      <section><h4>درباره‌ی من</h4><p class="rs-about">${d.about ? esc(d.about) : EMPTY}</p></section>
      <div class="rs-duo"><section><h4>سوابق تحصیلی</h4>${edu}</section><section><h4>سوابق شغلی</h4>${jobs}</section></div>
      ${skillsHtml(d)}
    </div>`;
  }

  function paint(root) {
    $$('.rs-axbar', root).forEach((el) => el.style.setProperty('--pa', `${el.dataset.pa}%`));
    $$('.rs-dots', root).forEach((el) => $$('u', el).forEach((dot, i) => dot.classList.toggle('on', i < Number(el.dataset.lv))));
  }

  // ---------- ویرایش ----------
  const inp = (name, label, v, cls = '') => `<label class="rs-f ${cls}"><span>${label}</span><input name="${name}" value="${esc(v || '')}" maxlength="120" autocomplete="off"></label>`;
  const rowEdu = (e = {}) => `<div class="rs-row" data-row="education">${inp('degree', 'مقطع و رشته', e.degree)}${inp('school', 'دانشگاه', e.school)}${yearSel('from', 'از سال', e.from)}${yearSel('to', 'تا سال', e.to, 'در حال تحصیل')}<button type="button" class="icon-btn" data-del aria-label="حذف">${AP.icon('x')}</button></div>`;
  const rowJob = (j = {}) => `<div class="rs-row" data-row="jobs">${inp('title', 'عنوان شغلی', j.title)}${inp('org', 'شرکت', j.org)}${yearSel('from', 'از سال', j.from)}${yearSel('to', 'تا سال', j.to, 'اکنون')}${inp('desc', 'توضیح کوتاه', j.desc, 'wide')}<button type="button" class="icon-btn" data-del aria-label="حذف">${AP.icon('x')}</button></div>`;
  const rowLang = (l = {}) => `<div class="rs-row" data-row="languages">${inp('name', 'زبان', l.name)}<label class="rs-f"><span>سطح</span><select name="level"><option value="">—</option>${LEVELS.map((x) => `<option${x === l.level ? ' selected' : ''}>${x}</option>`).join('')}</select></label><button type="button" class="icon-btn" data-del aria-label="حذف">${AP.icon('x')}</button></div>`;
  const rowTech = (t = {}) => `<div class="rs-row" data-row="techSkills">${inp('name', 'مهارت', t.name)}<label class="rs-f sm"><span>سطح (۱ تا ۵)</span><select name="level">${[1, 2, 3, 4, 5].map((n) => `<option value="${n}"${Number(t.level || 3) === n ? ' selected' : ''}>${faD(n)}</option>`).join('')}</select></label><button type="button" class="icon-btn" data-del aria-label="حذف">${AP.icon('x')}</button></div>`;

  function editBody(d) {
    const c = d.contact || {}; const e = d.emergency || {};
    return `<form class="rs-form" novalidate>
      <label class="rs-f wide"><span>درباره‌ی من</span><textarea name="about" rows="3" maxlength="900">${esc(d.about || '')}</textarea></label>
      <div class="rs-grid">${inp('phone', 'تلفن', c.phone)}${inp('email', 'ایمیل', c.email)}${inp('city', 'شهر', c.city)}<label class="rs-f"><span>تاریخ تولد (تایپ هم می‌شود)</span><input type="date" name="birth" value="${ISO.test(d.birth || '') ? d.birth : ''}" max="${new Date().toISOString().slice(0, 10)}" min="1930-01-01" autocomplete="off"></label>${inp('address', 'آدرس', c.address, 'wide')}${inp('link', 'لینکدین (فقط آیدی هم کافی است)', c.link, 'wide')}</div>
      <h5>تماس اضطراری</h5>
      <div class="rs-grid">${inp('emName', 'نام', e.name)}${inp('emRel', 'نسبت', e.relation)}${inp('emPhone', 'تلفن', e.phone)}</div>
      <h5>سوابق تحصیلی</h5><div data-list="education">${(d.education || []).map(rowEdu).join('')}</div><button type="button" class="btn ghost small" data-add="education">+ افزودن</button>
      <h5>سوابق شغلی</h5><div data-list="jobs">${(d.jobs || []).map(rowJob).join('')}</div><button type="button" class="btn ghost small" data-add="jobs">+ افزودن</button>
      <label class="rs-f wide"><span>مهارت‌های نرم (با ویرگول جدا کنید)</span><input name="softSkills" value="${esc((d.softSkills || []).join('، '))}" maxlength="300"></label>
      <h5>زبان‌ها</h5><div data-list="languages">${(d.languages || []).map(rowLang).join('')}</div><button type="button" class="btn ghost small" data-add="languages">+ افزودن</button>
      <h5>مهارت‌های فنی</h5><div data-list="techSkills">${(d.techSkills || []).map(rowTech).join('')}</div><button type="button" class="btn ghost small" data-add="techSkills">+ افزودن</button>
      <div class="form-msg"></div>
      <div class="modal-actions"><button class="btn primary" type="submit">ذخیره</button></div>
    </form>`;
  }

  const ROWS = { education: rowEdu, jobs: rowJob, languages: rowLang, techSkills: rowTech };
  // ---------- اعتبارسنجی (سرور هم همین قواعد را دارد) ----------
  const NAMEISH = /^[\u0600-\u06FF\u200Ca-zA-Z][\u0600-\u06FF\u200Ca-zA-Z\s.\-']*$/;
  const HASLETTER = /[\u0600-\u06FFa-zA-Z]/;
  const spammy = (t) => /(.)\1{5,}/.test(t) || /[<>]/.test(t);
  const MAIL = /^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/;
  const HOST = /^[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/i;
  const yv = (v) => { const n = Number(LAT(v)); return Number.isInteger(n) ? n : null; };
  function validate(form, d) {
    const by = (sel, i) => (i == null ? form.querySelector(sel) : $$(sel, form)[i]);
    const bad = (sel, msg, i) => ({ el: by(sel, i), msg });
    const rowEl = (k, i, n) => { const r = $$(`[data-row="${k}"]`, form)[i]; return r ? r.querySelector(`[name="${n}"]`) : null; };
    const rowBad = (k, i, n, msg) => ({ el: rowEl(k, i, n), msg });
    if (d.about && (d.about.length < 10 || !HASLETTER.test(d.about) || spammy(d.about))) return bad('[name="about"]', 'درباره‌ی من باید حداقل ۱۰ حرف و متنِ معنادار باشد.');
    if (d.birth) {
      const y = Number(d.birth.slice(0, 4)); const ny = new Date().getFullYear();
      if (!ISO.test(d.birth) || y < 1930 || y > ny - 15) return bad('[name="birth"]', 'تاریخ تولد معتبر نیست (سن باید حداقل ۱۵ سال باشد).');
    }
    const c = d.contact;
    if (c.phone && !/^0\d{10}$/.test(c.phone)) return bad('[name="phone"]', 'تلفن معتبر نیست؛ مثل ۰۹۱۲۱۲۳۴۵۶۷ بنویسید.');
    if (c.email && (!MAIL.test(c.email) || c.email.length > 80)) return bad('[name="email"]', 'ایمیل معتبر نیست.');
    if (c.city && (!NAMEISH.test(c.city) || c.city.length < 2)) return bad('[name="city"]', 'نام شهر باید فقط حرف باشد.');
    if (c.address && (c.address.length < 8 || !HASLETTER.test(c.address) || spammy(c.address))) return bad('[name="address"]', 'آدرس کوتاه یا نامعتبر است.');
    if (c.link) {
      const L = c.link.toLowerCase();
      if (!HOST.test(c.link)) return bad('[name="link"]', 'لینک معتبر نیست؛ فقط آیدی لینکدین هم کافی است.');
      if (/^linkedin\.com/.test(L) && !/^linkedin\.com\/(in|company)\/[A-Za-z0-9_%\-]{3,100}$/i.test(c.link)) return bad('[name="link"]', 'آیدی لینکدین معتبر نیست (حداقل ۳ حرف انگلیسی/عدد).');
    }
    const e = d.emergency;
    if (e.name || e.phone || e.relation) {
      if (!NAMEISH.test(e.name || '') || e.name.length < 2) return bad('[name="emName"]', 'نام تماس اضطراری را فقط با حرف بنویسید.');
      if (e.relation && !NAMEISH.test(e.relation)) return bad('[name="emRel"]', 'نسبت باید فقط حرف باشد.');
      if (!/^0\d{10}$/.test(e.phone || '')) return bad('[name="emPhone"]', 'تلفن تماس اضطراری معتبر نیست.');
    }
    const yr = thisYear();
    for (let i = 0; i < d.education.length; i += 1) {
      const r = d.education[i];
      if (!r.degree || !HASLETTER.test(r.degree) || spammy(r.degree)) return rowBad('education', i, 'degree', 'مقطع و رشته را بنویسید.');
      if (!r.school || !NAMEISH.test(r.school) || spammy(r.school)) return rowBad('education', i, 'school', 'نام دانشگاه/مؤسسه را بنویسید.');
      if (!yv(r.from)) return rowBad('education', i, 'from', 'سال شروع تحصیل را انتخاب کنید.');
      if (!r.to) return rowBad('education', i, 'to', 'سال پایان یا «در حال تحصیل» را انتخاب کنید.');
      if (yv(r.to) && yv(r.to) < yv(r.from)) return rowBad('education', i, 'to', 'سال پایان نمی‌تواند قبل از شروع باشد.');
      if (yv(r.from) > yr) return rowBad('education', i, 'from', 'سال شروع در آینده است.');
    }
    for (let i = 0; i < d.jobs.length; i += 1) {
      const r = d.jobs[i];
      if (!r.title || !HASLETTER.test(r.title) || spammy(r.title)) return rowBad('jobs', i, 'title', 'عنوان شغلی را بنویسید.');
      if (!r.org || !HASLETTER.test(r.org) || spammy(r.org)) return rowBad('jobs', i, 'org', 'نام شرکت را بنویسید.');
      if (!yv(r.from)) return rowBad('jobs', i, 'from', 'سال شروع کار را انتخاب کنید.');
      if (!r.to) return rowBad('jobs', i, 'to', 'سال پایان یا «اکنون» را انتخاب کنید.');
      if (yv(r.to) && yv(r.to) < yv(r.from)) return rowBad('jobs', i, 'to', 'سال پایان نمی‌تواند قبل از شروع باشد.');
      if (r.desc && (r.desc.length < 5 || spammy(r.desc))) return rowBad('jobs', i, 'desc', 'توضیح کوتاه نامعتبر است.');
    }
    for (let i = 0; i < d.languages.length; i += 1) {
      if (!NAMEISH.test(d.languages[i].name) || d.languages[i].name.length < 2) return rowBad('languages', i, 'name', 'نام زبان را فقط با حرف بنویسید.');
      if (!d.languages[i].level) return rowBad('languages', i, 'level', 'سطح زبان را انتخاب کنید.');
    }
    for (let i = 0; i < d.techSkills.length; i += 1) if (!HASLETTER.test(d.techSkills[i].name) || spammy(d.techSkills[i].name)) return rowBad('techSkills', i, 'name', 'نام مهارت نامعتبر است.');
    for (const sk of d.softSkills) if (sk.length < 2 || !HASLETTER.test(sk) || spammy(sk)) return bad('[name="softSkills"]', `مهارت نرم «${sk}» نامعتبر است.`);
    return null;
  }

  function collect(form) {
    const g = (n) => (form.querySelector(`[name="${n}"]`) || { value: '' }).value.trim();
    const rows = (k) => $$(`[data-row="${k}"]`, form).map((r) => {
      const o = {}; $$('input,select', r).forEach((i) => { o[i.name] = i.value.trim(); }); return o;
    });
    return {
      about: g('about'), birth: g('birth'),
      contact: { phone: normPhone(g('phone')), email: g('email'), city: g('city'), address: g('address'), link: normLink(g('link')) },
      emergency: { name: g('emName'), relation: g('emRel'), phone: normPhone(g('emPhone')) },
      education: rows('education'), jobs: rows('jobs'), languages: rows('languages'), techSkills: rows('techSkills'),
      softSkills: g('softSkills').split(/[,،]/).map((x) => x.trim()).filter(Boolean),
    };
  }

  function openEditor(u, state, done) {
    const self = u.id === AP.state.me.id;
    AP.modal({
      title: 'ویرایش رزومه', wide: true, body: editBody(state.data),
      onMount(body, m) {
        const form = $('form', body);
        if (AP.dates && AP.dates.mount) AP.dates.mount(form); // تقویم شمسی برای تاریخ تولد
        form.addEventListener('click', (ev) => {
          const add = ev.target.closest('[data-add]'); const del = ev.target.closest('[data-del]');
          if (add) { const k = add.dataset.add; $(`[data-list="${k}"]`, form).insertAdjacentHTML('beforeend', ROWS[k]()); }
          if (del) del.closest('.rs-row').remove();
        });
        form.addEventListener('input', (ev) => { if (ev.target.removeAttribute) ev.target.removeAttribute('aria-invalid'); });
        form.addEventListener('submit', async (ev) => {
          ev.preventDefault();
          $$('[aria-invalid]', form).forEach((x) => x.removeAttribute('aria-invalid'));
          const body = collect(form);
          const bad = validate(form, body);
          if (bad) {
            if (bad.el) { bad.el.setAttribute('aria-invalid', 'true'); bad.el.scrollIntoView({ block: 'center', behavior: 'smooth' }); bad.el.focus({ preventScroll: true }); }
            AP.toast(bad.msg, true);
            return;
          }
          const btn = $('button[type=submit]', form);
          const r = await AP.attempt(() => AP.api(self ? '/admin/me/resume' : `/admin/users/${u.id}/resume`, { method: 'PUT', body }), 'رزومه ذخیره شد.', btn);
          if (r && r !== true) { m.close(); done(r); }
        });
      },
    });
  }

  // ---------- نتیجه‌ی MBTI (ثبت دستی) ----------
  const mbtiUrl = (u) => (u.id === AP.state.me.id ? '/admin/me/mbti' : `/admin/users/${u.id}/mbti`);

  // ثبت دستی نتیجه‌ی آزمونی که بیرون از پنل انجام شده: برای هر عامل، سمتِ غالب + درصدِ آن (۵۰ تا ۱۰۰)
  function openManual(u, done, cur) {
    const sc = (cur && cur.scores) || {};
    const row = ([a, b, la, lb, title], i) => {
      const pa = cur && cur.scores ? axisPct(sc, a, b) : null; // null = هنوز ثبت نشده
      const side = pa === null ? '' : (pa >= 50 ? a : b);
      const pv = pa === null ? '' : Math.max(pa, 100 - pa);
      return `<div class="rs-man" data-i="${i}"><b class="rs-man-t">${title}</b>
        <div class="rs-man-sides"><label class="rs-pick"><input type="radio" name="side${i}" value="${a}"${side === a ? ' checked' : ''}><span>${la}</span></label><label class="rs-pick"><input type="radio" name="side${i}" value="${b}"${side === b ? ' checked' : ''}><span>${lb}</span></label></div>
        <label class="rs-f sm"><span>درصد (۵۰ تا ۱۰۰)</span><input name="pct${i}" class="ltr" inputmode="numeric" maxlength="3" autocomplete="off" value="${pv === '' ? '' : esc(faD(pv))}"></label></div>`;
    };
    const body = `<form class="rs-test" novalidate><p class="rs-test-hint">آزمون را بیرون از سایت بدهید و نتیجه‌ی آن را اینجا وارد کنید: برای هر چهار عامل، سمتی را که غالب بوده انتخاب کنید و درصدش را بنویسید (مثلاً درون‌گرا ۸۳٪). درصدِ سمت دیگر خودکار حساب می‌شود.</p>
      ${AXES.map(row).join('')}
      <div class="form-msg"></div><div class="modal-actions"><button class="btn primary" type="submit">ثبت</button></div></form>`;
    AP.modal({ title: 'ثبت نتیجه‌ی MBTI', body, onMount(el, m) {
      const form = $('form', el);
      form.addEventListener('input', (ev) => { if (ev.target.removeAttribute) ev.target.removeAttribute('aria-invalid'); });
      form.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const axes = [];
        for (let i = 0; i < AXES.length; i += 1) {
          const c = form.querySelector(`[name="side${i}"]:checked`);
          const inpEl = form.querySelector(`[name="pct${i}"]`);
          const p = Number(LAT(inpEl.value).replace(/[٪%\s]/g, ''));
          if (!c) { AP.toast(`برای «${AXES[i][4]}» یک سمت را انتخاب کنید.`, true); return; }
          if (!Number.isInteger(p) || p < 50 || p > 100) { inpEl.setAttribute('aria-invalid', 'true'); inpEl.focus(); AP.toast(`درصد «${AXES[i][4]}» باید عددی صحیح بین ۵۰ تا ۱۰۰ باشد.`, true); return; }
          axes.push({ letter: c.value, pct: p });
        }
        const r = await AP.attempt(() => AP.api(mbtiUrl(u), { method: 'POST', body: { axes } }), 'نتیجه ثبت شد.', $('button[type=submit]', form));
        if (r && r !== true) { m.close(); done(r); }
      });
    } });
  }

  // ---------- نمایش ----------
  function render(slot, u, state, opts) {
    const self = u.id === AP.state.me.id;
    const actions = opts.demo ? '' : `<div class="rs-actions">
      ${state.editable ? '<button type="button" class="btn primary small" data-rs-edit>ویرایش رزومه</button>' : ''}
      ${self || state.editable ? `<button type="button" class="btn ghost small" data-rs-manual>${state.mbti ? 'ویرایش نتیجه‌ی MBTI' : 'ثبت نتیجه‌ی MBTI'}</button>` : ''}</div>`;
    slot.innerHTML = `<section class="rs">${actions}<div class="rs-body">${sideHtml(u, state.data, state.mbti)}${mainHtml(state.data)}</div></section>`;
    paint(slot);
    const upd = (r) => { state.data = r.data; state.mbti = r.mbti; render(slot, u, state, opts); };
    const e = $('[data-rs-edit]', slot); if (e) e.addEventListener('click', () => openEditor(u, state, upd));
    const mn = $('[data-rs-manual]', slot); if (mn) mn.addEventListener('click', () => openManual(u, upd, state.mbti));
      }

  AP.resume = {
    holder: () => '<div id="resume-slot"><div class="rs-loading">در حال بارگذاری رزومه…</div></div>',
    async mount(panel, u, opts = {}) {
      const slot = $('#resume-slot', panel);
      if (!slot) return;
      if (opts.demo) { render(slot, { ...u, fullName: 'کارمند نمونه', id: -1 }, sample(), opts); return; }
      try {
        const r = await AP.api(`/admin/users/${u.id}/resume`);
        if (!slot.isConnected) return;
        render(slot, u, { data: { ...blank(), ...r.data }, mbti: r.mbti, editable: r.editable }, opts);
      } catch (err) { slot.innerHTML = `<div class="card"><div class="empty">${esc(err.message)}</div></div>`; }
    },
  };
})();
