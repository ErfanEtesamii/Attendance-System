// صفحه‌ی «خانه»: تصویر تمام‌صفحه با سلام و تاریخ شمسی. بدون آیتم منو و بدون درخواست API.
// تصویر روز/شب با طلوع و غروب آفتاب تهران انتخاب می‌شود (نه با تم).
// ظاهر در css/polish/65-home.css؛ کلاس ap-home روی <html> تصویر خانه را روشن می‌کند و با خروج از صفحه برداشته می‌شود.
(function () {
  'use strict';

  const AP = window.AP;
  const ZONE = 'Asia/Tehran';
  const LAT = 35.69; // تهران
  const LON = 51.39;
  const RAD = Math.PI / 180;

  // روز است؟ ارتفاع خورشید در تهران بالاتر از افق (-۰٫۸۳ درجه = لحظه‌ی طلوع/غروب). فرمول تقریبی NOAA؛ خطا حدود یک دقیقه.
  function isDaylight(now) {
    const d = now.getTime() / 86400000 + 2440587.5 - 2451545; // روز از J2000
    const g = (357.529 + 0.98560028 * d) * RAD;
    const q = 280.459 + 0.98564736 * d;
    const l = (q + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * RAD;
    const e = (23.439 - 0.00000036 * d) * RAD;
    const dec = Math.asin(Math.sin(e) * Math.sin(l));
    const ra = Math.atan2(Math.cos(e) * Math.sin(l), Math.cos(l));
    const sidereal = (280.46061837 + 360.98564736629 * d + LON) * RAD;
    const alt = Math.asin(Math.sin(LAT * RAD) * Math.sin(dec) + Math.cos(LAT * RAD) * Math.cos(dec) * Math.cos(sidereal - ra));
    return alt > -0.833 * RAD;
  }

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

  let timer = null;

  // کلاس ap-home-night تصویر شب را روشن می‌کند؛ اگر عوض شد دوباره محو‌به‌ظاهر می‌شود
  function paint(root) {
    const night = !isDaylight(new Date());
    if (root.classList.contains('ap-home-night') === night && root.classList.contains('ap-home-ready')) return;
    root.classList.remove('ap-home-ready');
    root.classList.toggle('ap-home-night', night);
    revealWhenLoaded(root);
  }

  function leave() {
    clearInterval(timer);
    document.documentElement.classList.remove('ap-home', 'ap-home-night', 'ap-home-ready');
    AP.rail.apply(AP.rail.read(), false); // برگشت به حالت انتخابی کاربر
  }

  function enter() {
    const root = document.documentElement;
    root.classList.add('ap-home');
    AP.rail.apply('expanded', false); // فقط در خانه؛ در localStorage ذخیره نمی‌شود
    AP.onLeave = leave;
    paint(root);
    timer = setInterval(() => paint(root), 60000); // اگر صفحه باز بماند، هنگام طلوع/غروب تصویر عوض شود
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

  AP.homeUi = { tehranNow, greeting, isDaylight };
})();
