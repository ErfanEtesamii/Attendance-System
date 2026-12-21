// استراحتِ سیستمیِ via_remote (فاصله‌ی حضوری←دورکاری) نباید در سهمیه‌ی «استراحت با حقوق» شمرده شود.
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { computeDay } = require('../src/engine/computeDay');
const { zonedTimeToUtc } = require('../src/utils/time');

const TZ = 'Asia/Tehran';
const SETTINGS = { workDayStart: '08:00', workDayEnd: '17:00', fixedLunchDeductMinutes: 0, paidBreakCount: 3, paidBreakMinutes: 45 };
const at = (hhmm) => zonedTimeToUtc('2026-10-06', hhmm, TZ).toISOString();
const ms = (hhmm) => Date.parse(at(hhmm));

describe('via_remote و سهمیه‌ی استراحت با حقوق', () => {
  test('حضوری ۰۸–۱۲، فاصله ۱۲–۱۴، دورکاری ۱۴–۱۸ ⇒ مفید دقیقاً ۴۸۰ (نه ۵۲۵)', () => {
    const rec = { check_in_time: at('08:00'), check_out_time: at('18:00'), status: 'normal' };
    const brk = [{ break_type: 'short_break', start_time: at('12:00'), end_time: at('14:00'), via_remote: 1 }];
    const r = computeDay({ record: rec, breaks: brk, settings: SETTINGS, timezone: TZ, now: at('23:00'), remoteWindows: [{ start: ms('14:00'), end: ms('18:00') }] });
    assert.equal(r.effective, 480);
    assert.equal(r.breakPaid, 0);
    assert.equal(r.breakUnpaid, 120);
  });

  test('استراحت کوتاه حضوریِ واقعی همچنان از سهمیه‌ی با حقوق استفاده می‌کند', () => {
    const rec = { check_in_time: at('08:00'), check_out_time: at('17:00'), status: 'normal' };
    const brk = [{ break_type: 'short_break', start_time: at('10:00'), end_time: at('10:20') }];
    const r = computeDay({ record: rec, breaks: brk, settings: SETTINGS, timezone: TZ, now: at('23:00') });
    assert.equal(r.breakPaid, 20);
    assert.equal(r.breakUnpaid, 0);
    assert.equal(r.effective, 540);
  });

  test('استراحت via_remote سهمیه را از استراحت حضوریِ واقعی نمی‌گیرد', () => {
    const rec = { check_in_time: at('08:00'), check_out_time: at('18:00'), status: 'normal' };
    const brk = [
      { break_type: 'short_break', start_time: at('09:00'), end_time: at('09:30'), via_remote: 0 },
      { break_type: 'short_break', start_time: at('12:00'), end_time: at('14:00'), via_remote: 1 },
    ];
    const r = computeDay({ record: rec, breaks: brk, settings: SETTINGS, timezone: TZ, now: at('23:00'), remoteWindows: [{ start: ms('14:00'), end: ms('18:00') }] });
    assert.equal(r.breakPaid, 30); // فقط استراحت حضوری (۳۰ دقیقه، زیر سقف ۴۵)
  });
});
