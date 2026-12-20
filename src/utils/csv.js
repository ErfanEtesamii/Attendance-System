// تولید خروجی CSV بدون وابستگی خارجی (فاز ۶).
//
// چرا CSV و نه .xlsx واقعی: کتابخانه‌ای مثل exceljs روی این sandbox قابل نصب نیست (بدون
// دسترسی اینترنت). CSV با BOM یو‌تی‌اف-۸ در اکسل (از جمله متن فارسی/راست‌به‌چپ) درست باز
// می‌شود و برای «خروجی اکسل» سند فاز ۶ کافی‌ست. روی سرور واقعی شرکت (که اینترنت دارد)
// می‌توان بعداً با `npm install exceljs` این تابع را با خروجی .xlsx واقعی (چند شیت، فرمت
// سلول، فریز کردن هدر) جایگزین کرد؛ امضای endpoint نیازی به تغییر ندارد چون Content-Type
// و پسوند فایل مصرف‌کننده (خود اکسل) را مشخص می‌کند.
// S5-1a: هسته‌ی xlsx در utils/xlsx.js آمد (exceljs اختیاری)؛ CSV همچنان پیش‌فرض و fallback است و routeها از sendTable آن فایل استفاده می‌کنند.

const { neutralizeCell } = require('./exportSafety');

// S5-1c: هر سلول رشته‌ای که شبیه فرمول باشد (= + - @ ...) با «'» خنثی می‌شود (exportSafety)
function escapeCsvCell(value) {
  value = neutralizeCell(value);
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * @param {string[]} headers - عنوان ستون‌ها
 * @param {Array<Array<string|number|null>>} rows - ردیف‌های داده، به همان ترتیب headers
 * @returns {string} متن کامل CSV با BOM یو‌تی‌اف-۸
 */
function toCsv(headers, rows) {
  const lines = [headers.map(escapeCsvCell).join(',')];
  for (const row of rows) {
    lines.push(row.map(escapeCsvCell).join(','));
  }
  // BOM (\uFEFF) لازم است وگرنه اکسل متن فارسی UTF-8 را به‌صورت خراب/ناخوانا نمایش می‌دهد
  return `\uFEFF${lines.join('\r\n')}`;
}

/**
 * مقدار هدر Content-Disposition برای دانلود.
 * نام کاملاً لاتین مثل قبل: فقط `filename="..."` (نویسه‌های غیرمجاز ⇒ «_»).
 * نام فارسی (مثل «افرا آقاداود - آبان 1405.xlsx»): نویسه‌های ممنوع ویندوز و کنترلی حذف می‌شوند و علاوه بر نسخه‌ی لاتین‌شده‌ی `filename`
 * (برای کلاینت‌های قدیمی)، `filename*=UTF-8''...` (RFC 5987) هم می‌آید که مرورگرها و دکمه‌ی دانلود پنل همان نام فارسی را می‌گذارند.
 */
function contentDisposition(filename) {
  const raw = String(filename == null ? '' : filename);
  if (/^[\x00-\x7f]*$/.test(raw)) return `attachment; filename="${raw.replace(/[^a-zA-Z0-9._-]/g, '_')}"`;
  const clean = raw.replace(/[\u0000-\u001f\u007f\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 150) || 'export';
  const ascii = clean.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/_+/g, '_');
  const encoded = encodeURIComponent(clean).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}

/**
 * پاسخ CSV را با هدرهای مناسب برای دانلود می‌فرستد.
 * @param {import('express').Response} res
 * @param {string} filename - نام فایل؛ لاتین (حروف/عدد/خط‌تیره/نقطه) یا فارسی (به شکل filename* فرستاده می‌شود)
 */
function sendCsv(res, filename, headers, rows) {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', contentDisposition(filename));
  // S5-1c: حجم بالا ⇒ نوشتن تکه‌تکه (بدون ساخت یک رشته‌ی عظیم)؛ خروجی بایت‌به‌بایت با حالت عادی یکسان است
  const threshold = parseInt(process.env.CSV_STREAM_ROWS, 10) > 0 ? parseInt(process.env.CSV_STREAM_ROWS, 10) : 5000;
  if (rows.length > threshold && typeof res.write === 'function' && typeof res.end === 'function') {
    const BATCH = 1000;
    res.write(`\uFEFF${headers.map(escapeCsvCell).join(',')}`);
    for (let i = 0; i < rows.length; i += BATCH) {
      const chunk = rows.slice(i, i + BATCH).map((row) => `\r\n${row.map(escapeCsvCell).join(',')}`).join('');
      res.write(chunk);
    }
    return res.end();
  }
  return res.send(toCsv(headers, rows));
}

module.exports = { toCsv, sendCsv, contentDisposition };
