// هویت بصری همه‌ی اکسل‌ها: ردیف «هوالناظر» + لوگوی فرازهنر (مطابق نمونه‌ی کارتکس)، قالب [h]:mm، و نام فایل فارسی.
// با exceljs ساختگیِ ثبت‌کننده اجرا می‌شود (بدون exceljs/DB).
const { test, describe, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const xlsx = require('../src/utils/xlsx');
const brand = require('../src/utils/xlsxBrand');
const { contentDisposition } = require('../src/utils/csv');

function makeFake({ withImages = true } = {}) {
  const rec = { images: [], sheets: [] };
  class Workbook {
    constructor() { this.xlsx = { writeBuffer: async () => Buffer.from('PKfake') }; }
    addWorksheet(name, o) {
      const ws = {
        name, views: o.views, rows: [], merges: [], images: [], autoFilter: null,
        addRow(values) {
          const cells = {};
          const row = { number: ws.rows.length + 1, values, height: null, cells, getCell: (i) => cells[i] || (cells[i] = {}), eachCell() {}, commit() {} };
          ws.rows.push(row);
          return row;
        },
        mergeCells(r1, c1, r2, c2) { ws.merges.push([r1, c1, r2, c2]); },
        getColumn: () => ({}),
      };
      if (withImages) ws.addImage = (id, range) => { ws.images.push({ id, range }); };
      rec.sheets.push(ws);
      return ws;
    }
  }
  if (withImages) Workbook.prototype.addImage = function addImage(img) { rec.images.push(img); return rec.images.length - 1; };
  return { mod: { Workbook }, rec };
}

const CARD_SHEET = () => ({
  name: 'افرا',
  headers: ['تاریخ', 'روز هفته', 'ساعت ورود', 'ساعت خروج', 'دقیقه استراحت', 'ساعت مفید', 'دقیقه تأخیر', 'وضعیت'],
  rows: [['1405/08/01', 'جمعه', '09:32', '17:30', 30, 478 / 1440, 0, 'حاضر'], ['1405/08/02', 'شنبه', '—', '—', '—', '—', '—', 'تعطیل']],
  numFmts: { 5: '[h]:mm' },
  card: { title: 'مشخصات کارمند', lines: [[['کارمند:  افرا', 3], ['کد پرسنلی:  501', 2], ['دپارتمان:  حسابداری', 3]], [[`IP:  —`, 3], ['میانگین ورود:  08:04', 2], ['میانگین خروج:  17:28', 3]]] },
  footer: { label: 'جمع کل', labelSpan: 4, values: [30, 478 / 1440, 0, '0 روز غیبت'] },
});

describe('xlsx: ردیف هوالناظر و لوگو', () => {
  afterEach(() => xlsx._setLoaderForTest(null));

  test('فایل لوگو در پروژه هست و PNG است', () => {
    const buf = fs.readFileSync(brand.LOGO_FILE);
    assert.equal(buf.slice(1, 4).toString(), 'PNG');
  });

  test('شیت عادی: ردیف ۱ هوالناظر (ادغام در همه‌ی ستون‌ها، لوگو در ستون آخر)، سرستون ردیف ۲ و فریز/فیلتر روی ردیف ۲', () => {
    const { mod, rec } = makeFake(); xlsx._setLoaderForTest(() => mod);
    xlsx.buildWorkbook({ sheets: [{ name: 'a', headers: ['x', 'y', 'z'], rows: [[1, 2, 3]] }] });
    const ws = rec.sheets[0];
    assert.deepEqual(ws.rows.map((r) => r.values), [['هوالناظر'], ['x', 'y', 'z'], [1, 2, 3]]);
    assert.deepEqual(ws.merges, [[1, 1, 1, 3]]);
    assert.equal(ws.views[0].ySplit, 2);
    assert.equal(ws.autoFilter.from.row, 2);
    assert.equal(rec.images.length, 1, 'لوگو یک‌بار در workbook ثبت می‌شود');
    assert.equal(ws.images.length, 1);
    assert.equal(ws.images[0].range.tl.nativeCol, 2, 'ستون آخر');
    assert.equal(ws.images[0].range.tl.nativeRow, 0, 'ردیف اول');
    assert.ok(ws.rows[0].height >= brand.BANNER_LOGO_PT, 'ردیف هوالناظر جای لوگو دارد');
  });

  test('شیت کارتکس: لوگو کنار مشخصات (ستون آخر، ادغام عمودی دو ردیف) و بازه‌ی آخر هر ردیف یک ستون کم می‌شود؛ سرستون ردیف ۵', () => {
    const { mod, rec } = makeFake(); xlsx._setLoaderForTest(() => mod);
    xlsx.buildWorkbook({ sheets: [CARD_SHEET()] });
    const ws = rec.sheets[0];
    assert.deepEqual(ws.rows[0].values, ['هوالناظر']);
    assert.equal(ws.rows[1].values[0], 'مشخصات کارمند');
    assert.equal(ws.rows[4].values[0], 'تاریخ', 'سرستون ردیف ۵ (هوالناظر، عنوان، دو ردیف مشخصات)');
    assert.equal(ws.views[0].ySplit, 5);
    assert.deepEqual(ws.merges, [
      [1, 1, 1, 8], [2, 1, 2, 8],
      [3, 1, 3, 3], [3, 4, 3, 5], [3, 6, 3, 7], // [3،2،۳] ⇒ [3،2،2] مثل نمونه (A:C، D:E، F:G)
      [4, 1, 4, 3], [4, 4, 4, 5], [4, 6, 4, 7],
      [3, 8, 4, 8],                              // H3:H4 برای لوگو
      [8, 1, 8, 4],                              // جمع کل
    ]);
    assert.equal(ws.images.length, 1);
    assert.equal(ws.images[0].range.tl.nativeCol, 7, 'ستون H');
    assert.equal(ws.images[0].range.tl.nativeRow, 2, 'از ردیف ۳');
    assert.equal(ws.rows[0].height, brand.BANNER_PT, 'ردیف هوالناظر در کارتکس بدون لوگوست');
    assert.equal(ws.rows[2].height, brand.CARD_LOGO_ROW_PT);
  });

  test('قالب [h]:mm روی ستون ساعت مفید در ردیف‌های داده و جمع کل؛ ستون‌های دیگر بدون قالب', () => {
    const { mod, rec } = makeFake(); xlsx._setLoaderForTest(() => mod);
    xlsx.buildWorkbook({ sheets: [CARD_SHEET()] });
    const ws = rec.sheets[0];
    assert.equal(ws.rows[5].cells[6].numFmt, '[h]:mm', 'ردیف داده');
    assert.equal((ws.rows[5].cells[5] || {}).numFmt, undefined);
    assert.equal(ws.rows[7].cells[6].numFmt, '[h]:mm', 'جمع کل');
  });

  test('بدون addImage (یا بدون فایل لوگو) فقط لوگو نمی‌آید؛ هوالناظر و ساختار سر جایش است و خطا نمی‌دهد', () => {
    const { mod, rec } = makeFake({ withImages: false }); xlsx._setLoaderForTest(() => mod);
    xlsx.buildWorkbook({ sheets: [CARD_SHEET(), { name: 'b', headers: ['x', 'y'], rows: [[1, 2]] }] });
    assert.equal(rec.images.length, 0);
    assert.deepEqual(rec.sheets[1].rows.map((r) => r.values), [['هوالناظر'], ['x', 'y'], [1, 2]]);
    assert.equal(rec.sheets[0].rows[4].values[0], 'تاریخ');
  });

  test('خطای addImage خروجی را نمی‌شکند', () => {
    const { mod, rec } = makeFake(); xlsx._setLoaderForTest(() => mod);
    mod.Workbook.prototype.addImage = () => { throw new Error('bad image'); };
    xlsx.buildWorkbook({ sheets: [{ name: 'a', headers: ['x', 'y'], rows: [[1, 2]] }] });
    assert.equal(rec.sheets[0].rows[0].values[0], 'هوالناظر');
  });
});

describe('Content-Disposition: نام فارسی (نام کارمند + بازه)', () => {
  test('نام لاتین دقیقاً مثل قبل (بدون filename*)', () => {
    assert.equal(contentDisposition('employees.xlsx'), 'attachment; filename="employees.xlsx"');
    assert.equal(contentDisposition('a b/c.csv'), 'attachment; filename="a_b_c.csv"');
  });

  test('نام فارسی با filename* (UTF-8) و نسخه‌ی لاتین‌شده؛ نویسه‌های ممنوع ویندوز و تزریق هدر حذف می‌شوند', () => {
    const h = contentDisposition('افرا آقاداود - آبان 1405.xlsx');
    assert.match(h, /^attachment; filename="[\x20-\x7e]*"; filename\*=UTF-8''/);
    const star = /filename\*=UTF-8''(.+)$/.exec(h)[1];
    assert.equal(decodeURIComponent(star), 'افرا آقاداود - آبان 1405.xlsx');
    const evil = contentDisposition('علی/..\\x:*?"<>|\r\nSet-Cookie: a=b.xlsx');
    assert.ok(!/[\r\n]/.test(evil));
    assert.ok(!/[\\/:*?"<>|]/.test(decodeURIComponent(/filename\*=UTF-8''(.+)$/.exec(evil)[1])));
  });

  test('هدر برای res.setHeader معتبر است (فقط ASCII)', () => {
    assert.match(contentDisposition('رکوردهای تردد - 1405-08-01 تا 1405-08-15.csv'), /^[\x20-\x7e]+$/);
  });
});

describe('jalaliRangeLabel (برچسب بازه‌ی نام فایل)', () => {
  let jalali = null;
  try { jalali = require('../src/utils/jalali'); } catch (_) { /* jalaali-js نصب نیست */ }
  const t = (name, fn) => test(name, { skip: jalali ? false : 'jalaali-js نصب نیست' }, fn);

  t('ماه کامل شمسی ⇒ «آبان 1405»؛ بازه‌ی دیگر و یک‌روزه با خط‌تیره', () => {
    assert.equal(jalali.jalaliRangeLabel('2026-10-23', '2026-11-21'), 'آبان 1405');
    assert.equal(jalali.jalaliRangeLabel('2026-10-23', '2026-11-06'), '1405-08-01 تا 1405-08-15');
    assert.equal(jalali.jalaliRangeLabel('2026-10-23', '2026-10-23'), '1405-08-01');
    assert.equal(jalali.jalaliRangeLabel('bad', '2026-10-23'), 'bad تا 2026-10-23');
  });
});
