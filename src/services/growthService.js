// «رشد من»: روند ۶ ماه اخیر فروش یک کارمند نسبت به خودش (از معامله‌های موفق دیدار؛ داده‌ی دستی ندارد).
'use strict';
const commission = require('./commissionService');
const { toJalaliFromDate, MONTH_NAMES } = require('../utils/jalali');

const MONTHS = 6;

function lastMonths(n = MONTHS, now = new Date()) {
  const c = toJalaliFromDate(now); const out = [];
  let y = c.jy; let m = c.jm;
  for (let i = 0; i < n; i += 1) { out.unshift({ jy: y, jm: m }); m -= 1; if (m < 1) { m = 12; y -= 1; } }
  return out;
}

// تغییر نسبت به ماه قبل: درصد (گرد)؛ null وقتی ماه قبلی نیست؛ 'new' وقتی ماه قبل صفر بوده و حالا مقدار دارد
function delta(cur, prev) {
  if (prev == null) return null;
  if (prev === 0) return cur > 0 ? 'new' : 0;
  return Math.round(((cur - prev) / prev) * 100);
}

function myGrowth(user, { now = new Date() } = {}) {
  const email = String(user.didar_email || '').trim().toLowerCase();
  const months = lastMonths(MONTHS, now);
  const rows = months.map(({ jy, jm }) => {
    let salesToman = 0; let dealsCount = 0;
    if (email) {
      const inv = commission.dealsOfMonth(commission.rangeOf({ jy, jm }), email).filter((d) => !d.noInvoice);
      salesToman = inv.reduce((t, d) => t + d.amountToman, 0); dealsCount = inv.length;
    }
    return { jy, jm, label: MONTH_NAMES[jm - 1], salesToman, dealsCount };
  });
  const keys = { sales: 'salesToman', deals: 'dealsCount' };
  const summary = {};
  for (const [k, f] of Object.entries(keys)) {
    const cur = rows[rows.length - 1][f]; const prev = rows.length > 1 ? rows[rows.length - 2][f] : null;
    const best = Math.max(...rows.map((r) => r[f]));
    summary[k] = { current: cur, previous: prev, delta: delta(cur, prev), best, isBest: cur > 0 && cur >= best, total: rows.reduce((t, r) => t + r[f], 0) };
  }
  return { months: rows, summary, hasSales: !!email };
}

// داده‌ی نمونه برای «دموی مالک» (هیچ‌جا ذخیره نمی‌شود): ۶ ماه با رشد ملایم و یک افت
function sampleGrowth({ now = new Date() } = {}) {
  const sales = [210e6, 340e6, 295e6, 480e6, 560e6, 780e6]; const deals = [2, 3, 3, 4, 5, 6];
  const months = lastMonths(MONTHS, now).map(({ jy, jm }, i) => ({ jy, jm, label: MONTH_NAMES[jm - 1], salesToman: sales[i], dealsCount: deals[i] }));
  const summary = {};
  for (const [k, f] of Object.entries({ sales: 'salesToman', deals: 'dealsCount' })) {
    const cur = months[5][f]; const prev = months[4][f]; const best = Math.max(...months.map((r) => r[f]));
    summary[k] = { current: cur, previous: prev, delta: delta(cur, prev), best, isBest: cur >= best, total: months.reduce((t, r) => t + r[f], 0) };
  }
  return { months, summary, hasSales: true, demo: true };
}

module.exports = { sampleGrowth, myGrowth, lastMonths, delta };
