// هویت بصری مشترک همه‌ی خروجی‌های xlsx: ردیف «هوالناظر» بالای هر شیت + لوگوی فرازهنر (مطابق نمونه‌ی تأییدشده‌ی کارتکس کارمند).
//   • addBanner: ردیف اول شیت (ادغام‌شده در همه‌ی ستون‌ها) و در صورت نبودن جای دیگر، لوگو در آخرین ستونِ همان ردیف.
//   • logoSlot/placeLogo: لوگو در شیت‌های کارتکس داخل ستون آخرِ مستطیل مشخصات می‌نشیند (مثل نمونه)؛ جای آن را fillSheet رزرو می‌کند.
//   • لوگو فقط ظاهر است: نبودن فایل/نبودن addImage در exceljs (مثلاً ماژول ساختگیِ تست) یا هر خطای جاگذاری، خروجی را هرگز نمی‌شکند.

const fs = require('fs');
const path = require('path');
const style = require('./xlsxStyle');

const BRAND_TEXT = 'هوالناظر';
const LOGO_FILE = path.join(__dirname, '..', 'assets', 'faraahonar-logo.png');
const LOGO_RATIO = 163 / 220; // عرض ÷ ارتفاع تصویر
const EMU_PER_PX = 9525;
const BANNER_PT = 30;       // ردیف هوالناظر بدون لوگو
const BANNER_LOGO_PT = 60;  // ردیف هوالناظر وقتی لوگو در همان ردیف است
const CARD_LOGO_ROW_PT = 38; // ارتفاع هر ردیف مشخصات وقتی ستون آخرش لوگو دارد (دو ردیف ≈ جای لوگو در نمونه)

const ptToPx = (pt) => Math.round((pt * 4) / 3);
const colPx = (chars) => Math.round(chars * 7 + 5);

let logoBuffer; // undefined = هنوز خوانده نشده؛ null = فایل نیست
function readLogo() {
  if (logoBuffer === undefined) {
    try { logoBuffer = fs.readFileSync(LOGO_FILE); } catch (_) { logoBuffer = null; }
  }
  return logoBuffer;
}

/** لوگو را در workbook ثبت می‌کند ⇒ شناسه‌ی تصویر یا null (فایل/addImage در دسترس نیست یا خطا). */
function registerLogo(wb) {
  try {
    if (!wb || typeof wb.addImage !== 'function') return null;
    const buffer = readLogo();
    if (!buffer) return null;
    const id = wb.addImage({ buffer, extension: 'png' });
    return id === undefined || id === null ? null : id;
  } catch (_) { return null; }
}

/**
 * لوگو را وسط‌چین در محدوده‌ی «ستون col، ردیف‌های از row به ارتفاع کل areaPt» می‌گذارد (لنگر oneCell با اندازه‌ی ثابت؛ مستقل از عرض ستون).
 * @returns {boolean} آیا جاگذاری شد
 */
function placeLogo(ws, logoId, { col, row, areaPt, firstRowPt, colWidthChars = 14, maxHeightPx = 96 }) {
  try {
    if (logoId === null || logoId === undefined || !ws || typeof ws.addImage !== 'function') return false;
    const areaPx = ptToPx(areaPt);
    const height = Math.max(16, Math.min(maxHeightPx, areaPx - 8));
    const width = Math.round(height * LOGO_RATIO);
    const padX = Math.max(0, Math.round((colPx(colWidthChars) - width) / 2));
    const padY = Math.min(Math.max(0, Math.round((areaPx - height) / 2)), Math.max(0, ptToPx(firstRowPt) - 2));
    ws.addImage(logoId, {
      tl: { nativeCol: col - 1, nativeColOff: padX * EMU_PER_PX, nativeRow: row - 1, nativeRowOff: padY * EMU_PER_PX },
      ext: { width, height },
      editAs: 'oneCell',
    });
    return true;
  } catch (_) { return false; }
}

/**
 * ردیف «هوالناظر» را به‌عنوان ردیف بعدیِ شیت می‌افزاید (ادغام در همه‌ی ستون‌ها).
 * @param {{ logoId?: number|null, withLogo?: boolean, commit?: boolean, lastColWidthChars?: number }} [opts]
 *   withLogo=false ⇒ لوگو در این ردیف نمی‌آید (کارتکس‌هایی که لوگو را کنار مشخصات دارند).
 * @returns row
 */
function addBanner(ws, ncols, opts = {}) {
  const { logoId = null, withLogo = true, commit = false, lastColWidthChars = 14 } = opts;
  const logo = withLogo && logoId !== null && logoId !== undefined && ncols >= 2;
  const height = logo ? BANNER_LOGO_PT : BANNER_PT;
  const row = ws.addRow([BRAND_TEXT]);
  style.styleBanner(row, ncols, height, logo && ncols < 3 ? 'right' : 'center');
  if (ncols > 1 && typeof ws.mergeCells === 'function') ws.mergeCells(row.number, 1, row.number, ncols);
  if (logo) placeLogo(ws, logoId, { col: ncols, row: row.number, areaPt: height, firstRowPt: height, colWidthChars: lastColWidthChars, maxHeightPx: 72 });
  if (commit && typeof row.commit === 'function') row.commit();
  return row;
}

module.exports = { BRAND_TEXT, BANNER_PT, BANNER_LOGO_PT, CARD_LOGO_ROW_PT, LOGO_FILE, registerLogo, placeLogo, addBanner };
