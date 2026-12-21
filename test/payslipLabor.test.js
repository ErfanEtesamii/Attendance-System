// فیش بر اساس اداره‌ی کار: روزهای کارکرد از مبلغ پرداختی ÷ حقوق روزانه‌ی اداره‌ی کار، مزد/بن/مسکن متناسب، باقی‌مانده = بن کالا، بیمه ۷٪.
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const PS = require('../public-admin/js/payslip.js');

describe('فیش بر اساس اداره‌ی کار', () => {
  test('ثابت‌های ۱۴۰۵ با حقوق ماهانه‌ی اداره‌ی کار (۲۱٬۸۲۵٬۵۵۰ تومان) هم‌خوان‌اند', () => {
    assert.equal(PS.LABOR.monthly, 21825550);
    assert.equal(Math.round(PS.LABOR.dailyTotal), 727518);
  });

  test('نمونه‌ی فیش واقعی: ۱۷٬۷۹۰٬۵۰۰ ⇒ ۲۴ روز، مزد ۱۳٬۳۰۰٬۴۴۰، بن ۱٬۷۶۰٬۰۰۰، مسکن ۲٬۴۰۰٬۰۰۰، باقی ۳۳۰٬۰۶۰، بیمه ۱٬۲۴۵٬۳۳۵', () => {
    const b = PS.laborBreakdown(17790500);
    assert.deepEqual(b, { days: 24, wage: 13300440, bon: 1760000, housing: 2400000, other: 330060, gross: 17790500, insurance: 1245335 });
  });

  test('جمع اجزا همیشه برابر مبلغ پرداختی است؛ بالاتر از حقوق ماهانه حداکثر ۳۰ روز و باقی‌مانده بیشتر', () => {
    for (const g of [0, 1, 500000, 727518, 727519, 12345678, 21825550, 30000000]) {
      const b = PS.laborBreakdown(g);
      assert.equal(b.wage + b.bon + b.housing + b.other, g, String(g));
      assert.ok(b.days >= 0 && b.days <= 30);
    }
    const hi = PS.laborBreakdown(30000000);
    assert.equal(hi.days, 30);
    assert.equal(hi.wage, 16625550);
    assert.equal(hi.other, 30000000 - 21825550);
  });

  test('ویرایش دستی روز: اجزا متناسب می‌شود و باقی‌مانده منفی نمی‌شود', () => {
    const b = PS.laborBreakdown(5000000, 30);
    assert.equal(b.days, 30);
    assert.equal(b.other, 0);
    assert.equal(b.gross, 21825550);
  });

  test('گزینه‌ی فیش اداره‌ی کار در صفحه هست و به‌صورت پیش‌فرض خاموش است', () => {
    const html = fs.readFileSync(path.join(__dirname, '..', 'public-admin', 'payslip.html'), 'utf8');
    assert.match(html, /name="tpl" value="labor"/);
    assert.equal(PS.DEFAULTS.labor, false);
  });
});
