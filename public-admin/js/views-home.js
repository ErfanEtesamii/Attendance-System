// صفحه‌ی «خانه»: تصویر تمام‌صفحه با سلام و تاریخ شمسی. بدون آیتم منو و بدون درخواست API.
// ظاهر در css/polish/65-home.css؛ کلاس ap-home روی <html> تصویر خانه را روشن می‌کند و با خروج از صفحه برداشته می‌شود.
(function () {
  'use strict';

  const AP = window.AP;
  const ZONE = 'Asia/Tehran';

  // تاریخ (YYYY-MM-DD) و ساعت به وقت تهران، مستقل از منطقه‌ی زمانی دستگاه
  function tehranNow(now) {
    const parts = {};
    new Intl.DateTimeFormat('en-US', { timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' })
      .formatToParts(now).forEach((p) => { parts[p.type] = p.value; });
    return { iso: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) };
  }

  // ۵ تا ۱۲ صبح، ۱۲ تا ۱۵ ظهر، ۱۵ تا ۲۰ عصر، بقیه شب
  function greeting(hour) {
    if (hour >= 5 && hour < 12) return 'صبح بخیر';
    if (hour >= 12 && hour < 15) return 'ظهر بخیر';
    if (hour >= 15 && hour < 20) return 'عصر بخیر';
    return 'شب بخیر';
  }

  // محو شدنِ نرم بعد از لود شدن تصویر شروع می‌شود؛ تا آن موقع رنگ --bg دیده می‌شود
  function revealWhenLoaded(root) {
    const ready = () => root.classList.add('ap-home-ready');
    if (!window.getComputedStyle || !window.Image) { ready(); return; }
    const m = /url\(["']?(.*?)["']?\)/.exec(window.getComputedStyle(root).getPropertyValue('--home-image'));
    if (!m) { ready(); return; }
    const img = new window.Image();
    img.onload = ready;
    img.onerror = ready;
    img.src = m[1];
  }

  function leave() {
    document.documentElement.classList.remove('ap-home', 'ap-home-ready');
    AP.rail.apply(AP.rail.read(), false); // برگشت به حالت انتخابی کاربر
  }

  function enter() {
    const root = document.documentElement;
    root.classList.add('ap-home');
    AP.rail.apply('expanded', false); // فقط در خانه؛ در localStorage ذخیره نمی‌شود
    AP.onLeave = leave;
    revealWhenLoaded(root);
  }

  AP.view('home', {
    perm: ['me.read', 'dashboard.read'],
    render() {
      const { iso, hour } = tehranNow(new Date());
      const name = (AP.state.me && AP.state.me.fullName) || '';
      return {
        html: `<section class="home-hello"><h1>${greeting(hour)}${name ? `، ${AP.esc(name)}` : ''}</h1><p>${AP.esc(AP.fmt.dateFull(iso))}</p></section>`,
        mount: enter,
      };
    },
  });

  AP.homeUi = { tehranNow, greeting };
})();
