// نکته امنیتی حیاتی سند: هر timestamp باید از ساعت خود سرور گرفته شود، نه از کلاینت،
// تا کاربر نتواند با تغییر ساعت گوشی/سیستم خودش زمان ورود/خروج را دستکاری کند.
// در تمام لایه‌های بالاتر (repositories، routes) فقط از این تابع برای گرفتن زمان استفاده کنید؛
// هرگز زمانی که از بدنه‌ی درخواست (req.body) کلاینت می‌آید را مستقیماً ذخیره نکنید.

function nowIso() {
  return new Date().toISOString();
}

// «امروز» به وقت «شرکت» (Asia/Tehran یا TIMEZONE تنظیم‌شده) با قالب YYYY-MM-DD.
// قبلاً UTC بود: ورودِ بین ۰۰:۰۰ و ۰۳:۳۰ تهران با تاریخ «دیروز» ثبت می‌شد (تعطیلی/اضافه‌کاری و رکورد روز اشتباه).
// now: برای تست و مسیرهایی که لحظه‌ی مشخص دارند (remoteWorkGate). هر خطا (تنظیمات/ساعت نامعتبر) ⇒ فقط در این مسیر به UTC برمی‌گردد.
function todayDateString(now = new Date()) {
  try {
    const { formatDate } = require('./time');
    const tz = require('../repositories/settingsRepository').getTimezone();
    return formatDate(now instanceof Date ? now : new Date(now), tz);
  } catch (_) {
    return new Date(now).toISOString().slice(0, 10);
  }
}

module.exports = { nowIso, todayDateString };
