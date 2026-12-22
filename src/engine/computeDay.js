// S3-2b: موتور خالص محاسبه‌ی یک روز کاری.
// computeDay({ record, breaks, settings, now, timezone }) دقیقاً همان منطق فعلی workHours.summarizeRecord را می‌دهد
// (بدون تغییر عددی)، با این تفاوت که «ساعت دیواری» با timezone صریح (src/utils/time.js) حساب می‌شود، نه ساعت سیستم‌عامل.
//
// خالص است: هیچ دسترسی به DB/repository/settings/ساعت سیستم ندارد (now و timezone ورودی‌اند) و ورودی‌ها را تغییر نمی‌دهد.
// هنوز هیچ مصرف‌کننده‌ای به این فایل وصل نیست (مهاجرت در S3-2c؛ تطبیق با workHours قدیمی در S3-2d).
//
// ورودی:
//   record   : ردیف attendance_records (check_in_time/check_out_time به‌صورت ISO UTC و status) یا null
//   breaks   : ردیف‌های break_records ({ start_time, end_time })؛ فقط استراحت‌های «بسته‌شده» حساب می‌شوند (مثل قبل)
//   settings : { workDayStart, workDayEnd } با قالب HH:MM؛ اختیاری (S3-3a): lateGraceMinutes (عدد ≥ ۰، پیش‌فرض ۰)،
//              lateCountsFrom ('shift_start' | 'after_grace'، پیش‌فرض 'shift_start')؛ (S3-3b) earlyGraceMinutes (عدد ≥ ۰، پیش‌فرض ۰)؛
//              (S3-4a) maxLunchMinutes (حداکثر ناهار مجاز؛ عدد ≥ ۰، پیش‌فرض ۰ = بدون سقف)،
//              fixedLunchDeductMinutes (کسر ثابت ناهار وقتی ناهار ثبت نشده؛ عدد ≥ ۰، پیش‌فرض ۴۵، ۰ = خاموش)،
//              fixedLunchMinPresenceMinutes (حداقل حضور ناخالص برای اعمال کسر ثابت؛ عدد ≥ ۰، پیش‌فرض ۲۴۰، ۰ = بدون آستانه)؛
//              شرط حضور در بازه‌ی ناهار: fixedLunchMode ('present_in_window' | 'always'؛ نبودن = 'always' = رفتار قبلی)، lunchWindowStart/lunchWindowEnd (HH:MM؛ پیش‌فرض ۱۲:۰۰/۱۴:۰۰)،
//              fixedLunchMinOverlapMinutes (حداقل حضور در بازه؛ پیش‌فرض ۱) و fixedLunchProRate (کسر ≤ مدت حضور در بازه؛ پیش‌فرض روشن)؛
//              (S3-4b) longOpenBreakMinutes (آستانه‌ی استراحتِ بازِ طولانی؛ عدد > ۰، پیش‌فرض ۱۲۰)،
//              outsideShiftMarginMinutes (حاشیه‌ی مجاز ورود/خروج دور از شیفت؛ عدد ≥ ۰، پیش‌فرض ۱۲۰)؛
//              (S3-5a) اضافه‌کاری قابل‌پرداخت: overtimeEnabled (boolean، پیش‌فرض false)، overtimeMinMinutes (حداقل آستانه، ≥ ۰، پیش‌فرض ۰)،
//              overtimeDailyCapMinutes (سقف روزانه، ≥ ۰، پیش‌فرض ۰ = بدون سقف)، overtimeFactor / overtimeHolidayFactor (ضریب، ≥ ۰، پیش‌فرض ۱)،
//              overtimeRoundStep (گام گرد‌کردن به دقیقه، > ۰، پیش‌فرض ۱)، overtimeRounding ('down' | 'nearest' | 'up'، پیش‌فرض 'down')
//   shift    : (S3-6b) اختیاری؛ شیفت کاربر به شکل خروجی shiftsRepository ({ startTime, endTime, graceLateMinutes, graceEarlyMinutes,
//              overnight, maxLunchMinutes, fixedLunchDeductMinutes, ... }). null/undefined ⇒ «شیفت پیش‌فرض» = همان settings (رفتار قبلی، بدون تغییر).
//              با شیفت، این شش مقدار از شیفت می‌آیند و جایگزین (نه جمع با) تنظیمات سراسری می‌شوند: شروع/پایان (workDayStart/End)،
//              مهلت تأخیر/زودتر رفتن (lateGraceMinutes/earlyGraceMinutes) و قاعده‌ی ناهار (maxLunchMinutes/fixedLunchDeductMinutes)؛ ۰ در شیفت
//              یعنی «خاموش/بدون مهلت»، نه «از تنظیمات بگیر». بقیه‌ی تنظیمات (lateCountsFrom، اضافه‌کاری، آستانه‌ها، حاشیه‌ی خارج از شیفت) سراسری می‌مانند.
//              شیفت ناسازگار (overnight با پایان ≥ شروع، یا پایان < شروع بدون overnight، ساعت نامعتبر) ⇒ RangeError.
//   calendar : (S3-7c) اختیاری؛ خروجی getCalendarDay همان روز ({ isWorkingDay, kind, expectedEnd, ... }). null/undefined ⇒ رفتار قبلی (بدون تقویم).
//              فقط سه چیز را عوض می‌کند (بقیه‌ی قواعد دست‌نخورده):
//              • روز کاری نیم‌روز (kind='half' و شیفت غیرشب): پایانِ مؤثر = calendar.expectedEnd (در صورتی که بین شروع و پایان عادی باشد، وگرنه نادیده)؛
//                پس expected کوتاه‌تر می‌شود و زودتر رفتن/اضافه‌کاری نسبت به همین پایان سنجیده می‌شود.
//              • روز غیرکاری (isWorkingDay=false: آخر هفته، تعطیلی کامل، روز غیرکاری شیفت): expected = ۰، late = ۰، earlyLeave = ۰ و «کل کار» اضافه‌کاری است:
//                overtime = workedGross (برای رکورد بسته‌شده؛ مثل اضافه‌کاری عادی استراحت از آن کم نمی‌شود). ضریب اضافه‌کاری = overtimeHolidayFactor.
//                پرچم outside_shift برای چنین روزی داده نمی‌شود (پنجره‌ی کاری وجود ندارد).
//              • calendar.isWorkingDay باید boolean باشد (وگرنه RangeError)؛ ساخت calendar با خود فراخواننده است (dayService.computeRecordDay).
//   approvedLeaves : (S4-8b-1) اختیاری؛ آرایه‌ی پنجره‌های مرخصی/مأموریتِ «تأییدشده‌ی همین روز» به شکل [{ start, end }] بر پایه‌ی همان «دقیقه از نیمه‌شب»
//              که شروع/پایان کار با آن حساب می‌شود (شیفت شب: روز بعد = ۱۴۴۰+). ساخت پنجره‌ها با فراخواننده است (leaveUnits.leaveWindowsOnDate)؛ موتور DB نمی‌خواند.
//              null/undefined/[] ⇒ رفتار قبلی بدون هیچ تغییر. هر پنجره به [شروع، پایانِ] روز بریده و پنجره‌های هم‌پوشان/چسبیده ادغام می‌شوند (دوبار شمرده نمی‌شوند).
//              • expected = (پایان − شروع) − مجموع پنجره‌ها (حداقل ۰)؛ روز غیرکاری همچنان ۰ است و پنجره در آن بی‌اثر است.
//              • «شروعِ مؤثر» = شروع کار پس از رد شدن از پنجره‌های چسبیده به آن (مرخصی صبح/ساعتیِ اول وقت)؛ «پایانِ مؤثر» به همین ترتیب از انتها.
//                late از شروعِ مؤثر (و مهلت از همان) سنجیده می‌شود و دقیقه‌های داخل هر پنجره‌ی مرخصی از آن کم می‌شود؛ earlyLeave نسبت به پایانِ مؤثر سنجیده می‌شود
//                و دقیقه‌های داخل پنجره از آن کم می‌شود. خروج داخل پنجره‌ی انتهاییِ مرخصی (پیش از پایان کار، پس از پایانِ مؤثر) نه زودتر رفتن است نه اضافه‌کاری.
//              • روز کاملاً در مرخصی (مجموع پنجره‌ها ≥ طول روز) ⇒ expected = ۰، late = ۰، earlyLeave = ۰. overtime (خروج پس از پایانِ کار) و پرچم‌ها بدون تغییر می‌مانند.
//              • پنجره‌ی نامعتبر (غیر شیء، start/end غیرعدد/غیرمتناهی، start < ۰ یا end ≤ start) ⇒ RangeError.
//   now      : لحظه‌ی «الان» برای رکورد باز (Date یا ISO)؛ پیش‌فرض new Date()
//   timezone : نام IANA؛ پیش‌فرض Asia/Tehran
// خروجی (همه دقیقه، عدد صحیح مگر null):
//   expected    : طول روز کاری رسمی = پایان − شروع (حداقل ۰)
//   workedGross : مدت بین ورود و خروج (یا now برای رکورد باز)، گرد شده؛ بدون ورود ⇒ null
//   break       : مجموع استراحت‌های بسته‌شده (همه‌ی نوع‌ها؛ جمع میلی‌ثانیه‌ها، سپس گرد) + breakAuto (کسر ثابت ناهار، پایین)
//   breakPaid   : (U2) بخش «با حقوق» استراحت‌ها: حداکثر paidBreakCount استراحت کوتاه، به ترتیب شروع، از استخر روزانه‌ی paidBreakMinutes سهم می‌گیرند؛
//                 مازاد استخر، استراحت‌های بعد از تعداد مجاز و همه‌ی ناهارها کاملاً بدون حقوق‌اند. paidBreakCount/paidBreakMinutes از شیفت
//                 (null/نبودن ⇒ تنظیمات سراسری؛ پیش‌فرض هر دو ۰ = خاموش ⇒ breakPaid = ۰ و همه‌چیز مثل قبل)
//   breakUnpaid : (C1) break − breakPaid (شامل کسر ثابت ناهار). همیشه break = breakPaid + breakUnpaid
//   breakAuto   : (U1) کسر ثابت ناهار برای روزی که «ناهار ثبت نشده». فقط وقتی fixedLunchDeductMinutes > ۰، حضور ناخالص به
//                 fixedLunchMinPresenceMinutes رسیده باشد (۰ = بدون آستانه)، رکورد خروج داشته باشد (رکورد باز هنوز به ناهار نرسیده
//                 فرض می‌شود) و هیچ ردیف استراحتی از نوع lunch (بسته یا باز) نداشته باشد. مقدار =
//                 min(کسر ثابت، workedGross) تا استراحت از مدت کار بیشتر نشود. استراحت کوتاه (short_break) «ناهار ثبت‌شده» نیست
//   breakExcess : (S3-4a) مازاد ناهارِ ثبت‌شده بر maxLunchMinutes = max(0، جمع ناهارهای بسته‌شده − سقف)؛ سقف ۰ ⇒ ۰. فقط اطلاعاتی است:
//                 مازاد همچنان از ساعت مفید کم می‌شود (زمان واقعاً بیرون بوده)؛ پرچم‌گذاری آن در S3-4b. استراحت کوتاه شامل سقف نیست
//   effective   : max(0, round(workedGross خام − breakUnpaid))؛ استراحت با حقوق از ساعت کاری کم نمی‌شود (breakPaid = ۰ ⇒ دقیقاً مثل قبل)؛ بدون ورود ⇒ null
//   late        : تأخیر ورود. ورود تا «شروع + مهلت» (شامل خودِ مرز) ⇒ ۰؛ بعد از آن: shift_start ⇒ ورود − شروع (کل تأخیر)،
//                 after_grace ⇒ ورود − (شروع + مهلت). مهلت ۰ (پیش‌فرض) ⇒ هر دو حالت دقیقاً مثل قبل
//   earlyLeave  : زودتر رفتن. خروج تا «پایان − مهلت» (شامل خودِ مرز) ⇒ ۰؛ زودتر از آن ⇒ پایان − خروج (کل دقیقه‌ها، نه فقط مازاد بر مهلت).
//                 مهلت ۰ (پیش‌فرض) ⇒ دقیقاً مثل قبل
//   overtime    : خروج از پایان کار به بعد (خروج دقیقاً روی پایان ⇒ ۰). خروج داخل مهلت (پیش از پایان) نه زودتر رفتن است نه اضافه‌کاری
//   overtimePayable : (S3-5a) اضافه‌کاری قابل‌پرداخت (دقیقه‌ی معادل، عدد صحیح). overtimeEnabled=false (پیش‌فرض) ⇒ ۰ و `overtime` خام دست‌نخورده.
//                 مراحل: overtime خام ⇒ زیر حداقل آستانه ۰ (روی آستانه و بالاتر: کامل) ⇒ برش با سقف روزانه ⇒ گرد‌کردن به گام (down/nearest/up؛
//                 nearest نیم‌گام را به بالا) ⇒ ضرب در ضریب (رکورد با status = holiday: overtimeHolidayFactor، وگرنه overtimeFactor) و گرد به عدد صحیح.
//                 رکورد با خروج پیش از ورود یا زمان خراب ⇒ ۰. در روز غیرکاری (calendar، S3-7c) `overtime` خام = کل مدت کار و ضریب همیشه overtimeHolidayFactor است
//   isOpen      : ورود دارد ولی خروج ندارد
//   flags       : (S3-4b) آرایه‌ی کدهای هشدار، به این ترتیب ثابت و بدون تکرار؛ هرگز exception نمی‌دهند و اعداد را عوض نمی‌کنند (جز invalid_time):
//                 invalid_time            زمان رکورد/استراحت قابل‌خواندن نیست. زمان خراب رکورد ⇒ هیچ عددی محاسبه نمی‌شود (workedGross/effective = null،
//                                         late/earlyLeave/overtime = ۰، isOpen = false)؛ استراحتِ خراب نادیده گرفته می‌شود
//                 checkout_before_checkin خروج پیش از ورود (ساعت مفید ۰ می‌ماند، مثل قبل)
//                 missing_checkout        ورود بدون خروج وقتی روز تمام شده: status = incomplete (autoCloseIncomplete) یا روز ورود (به وقت شرکت) قبل از «امروز» است
//                 long_open_break         استراحتِ بسته‌نشده بیش از longOpenBreakMinutes (تا خروج، یا now برای رکورد باز) طول کشیده
//                 break_outside_range     استراحت پیش از ورود، پس از خروج، یا پایانش پیش از شروعش است (عدد استراحت مثل قبل حساب می‌شود)
//                 outside_shift           ورود یا خروج بیش از outsideShiftMarginMinutes بیرون از [شروع، پایان] کار، یا خروج در روزی غیر از روز ورود
//   status      : status ذخیره‌شده‌ی رکورد (normal|late|incomplete|leave|holiday) بدون تغییر؛ بدون رکورد null
// ورودی نامعتبر (زمان خراب، settings ناقص/نامعتبر، timezone ناشناخته) ⇒ RangeError/TypeError.
//
// ⚠️ رفتار موروثی عمداً حفظ شده (روز/شیفت عادی): late/earlyLeave/overtime فقط بر پایه‌ی «دقیقه‌ی ساعت دیواری» است و تاریخ را نمی‌بیند
// (خروج بعد از نیمه‌شب «زودتر رفتن» حساب می‌شود).
//
// شیفت شب (S3-6c؛ فقط وقتی shift.overnight=true و پایان < شروع): record.record_date = روزِ شروع شیفت (به وقت شرکت) و همه‌ی زمان‌ها به
// «دقیقه از نیمه‌شبِ record_date» تبدیل می‌شوند (روز بعد = ۱۴۴۰ + دقیقه)؛ پس پایان = پایان + ۱۴۴۰ و expected = ۱۴۴۰ − شروع + پایان.
// ورود پیش از شروع (مثلاً ۲۱:۳۰ برای شیفت ۲۲:۰۰) تأخیر نیست؛ ورود ۰۰:۳۰ روز بعد ۱۵۰ دقیقه تأخیر است؛ خروج ۰۶:۱۰ روز بعد برای پایان ۰۶:۰۰
// ۱۰ دقیقه اضافه‌کاری است. بدون record_date معتبر، تاریخ ورود مبنا می‌شود. پرچم‌ها هم روی همین مبنا سنجیده می‌شوند: outside_shift با دقیقه‌ی
// نسبت‌به‌روزِ شروع (بدون شرط «خروج در روز دیگر» که برای شیفت شب عادی است)، و missing_checkout وقتی «پایان + حاشیه» گذشته (نه عوض‌شدن تاریخ تقویمی).

const { DEFAULT_TIMEZONE, normalizeTimezone, minutesSinceMidnight, formatDate } = require('../utils/time');
const { dayNumber, dayDiff } = require('../utils/shiftDay');

const LATE_COUNTS_FROM = ['shift_start', 'after_grace'];
const OVERTIME_ROUNDING = ['down', 'nearest', 'up'];
const FLAG_ORDER = ['invalid_time', 'checkout_before_checkin', 'missing_checkout', 're_entry', 'long_open_break', 'break_outside_range', 'outside_shift'];
const DEFAULT_LONG_OPEN_BREAK = 120;
const DEFAULT_OUTSIDE_SHIFT_MARGIN = 120;

// مهلت (دقیقه): نبودن ⇒ ۰؛ باید عدد متناهی ≥ ۰ باشد
function graceMinutes(value, name, prefix = 'settings.') {
  const v = value === undefined ? 0 : value;
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) throw new RangeError(`${prefix}${name} باید عدد ≥ ۰ باشد.`);
  return v;
}

function hhmmToMinutes(value, name, prefix = 'settings.') {
  const m = typeof value === 'string' ? /^\s*(\d{1,2}):(\d{2})\s*$/.exec(value) : null;
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) throw new RangeError(`${prefix}${name} باید HH:MM معتبر باشد.`);
  return Number(m[1]) * 60 + Number(m[2]);
}

// استراحت با حقوق (C1): مقدار شیفت (null/undefined ⇒ تنظیمات سراسری؛ آن هم نبود ⇒ ۰). عدد متناهی ≥ ۰ وگرنه RangeError.
function paidBreakParams(settings, shift) {
  const pick = (shiftValue, settingValue, name, prefix) => {
    const v = shiftValue !== undefined && shiftValue !== null ? shiftValue : settingValue;
    return graceMinutes(v === null ? undefined : v, name, shiftValue !== undefined && shiftValue !== null ? prefix : 'settings.');
  };
  return {
    paidCountUnlimited: settings.paidBreakCountUnlimited === true || settings.paidBreakCountUnlimited === 'true' || settings.paidBreakCountUnlimited === 1, // سراسری؛ سقف تعداد را (حتی روی شیفت) نادیده می‌گیرد؛ استخر دقیقه سر جایش است
    paidCount: pick(shift ? shift.paidBreakCount : undefined, settings.paidBreakCount, 'paidBreakCount', 'shift.'),
    paidMinutes: pick(shift ? shift.paidBreakMinutes : undefined, settings.paidBreakMinutes, 'paidBreakMinutes', 'shift.'),
  };
}

// پارامترهای مؤثرِ روز (S3-6b): shift خالی ⇒ تنظیمات سراسری (رفتار قبلی)؛ وگرنه شش مقدار از شیفت (در کامنت سرفایل).
// خروجی: { workStart, workEnd, lateGrace, earlyGrace, maxLunch, fixedLunch, overnight } — برای شیفت شب workEnd = پایان + ۱۴۴۰.
function resolveShiftParams(settings, shift) {
  if (shift === null || shift === undefined) {
    return {
      workStart: hhmmToMinutes(settings.workDayStart, 'workDayStart'),
      workEnd: hhmmToMinutes(settings.workDayEnd, 'workDayEnd'),
      lateGrace: graceMinutes(settings.lateGraceMinutes, 'lateGraceMinutes'),
      earlyGrace: graceMinutes(settings.earlyGraceMinutes, 'earlyGraceMinutes'),
      maxLunch: graceMinutes(settings.maxLunchMinutes, 'maxLunchMinutes'),
      fixedLunch: graceMinutes(settings.fixedLunchDeductMinutes, 'fixedLunchDeductMinutes'),
      overnight: false,
      ...paidBreakParams(settings, null),
    };
  }
  if (typeof shift !== 'object') throw new TypeError('shift باید شیء یا null باشد.');
  const start = hhmmToMinutes(shift.startTime, 'startTime', 'shift.');
  const end = hhmmToMinutes(shift.endTime, 'endTime', 'shift.');
  if (shift.overnight !== undefined && typeof shift.overnight !== 'boolean') throw new RangeError('shift.overnight باید boolean باشد.');
  const overnight = shift.overnight === true;
  if (overnight && end >= start) throw new RangeError('shift.overnight فقط با پایان پیش از شروع معنا دارد.');
  if (!overnight && end < start) throw new RangeError('shift: پایان پیش از شروع بدون overnight نامعتبر است.');
  return {
    workStart: start,
    workEnd: overnight ? end + 1440 : end,
    lateGrace: graceMinutes(shift.graceLateMinutes, 'graceLateMinutes', 'shift.'),
    earlyGrace: graceMinutes(shift.graceEarlyMinutes, 'graceEarlyMinutes', 'shift.'),
    // قاعده‌ی ناهار مستقل از شیفت است: همیشه از تنظیمات سراسری (شیفت چرخشی و عادی یکسان).
    maxLunch: graceMinutes(settings.maxLunchMinutes, 'maxLunchMinutes'),
    fixedLunch: graceMinutes(settings.fixedLunchDeductMinutes, 'fixedLunchDeductMinutes'),
    ...paidBreakParams(settings, shift),
    overnight,
  };
}

// مبنای دقیقهٔ خالصِ روز: تابع خالصِ جدا برای جلوگیری از پراکندگی منطق عبور از نیمه‌شب.
// در حالت legacy دقیقاً همان ساعت دیواریِ قبل برمی‌گردد.
function resolveDayPosition({ recordDate, checkIn, timezone, overnight, crossMidnightMode }) {
  const shiftDayPositions = overnight || crossMidnightMode === 'by_shift_day';
  const refDate = shiftDayPositions ? (dayNumber(recordDate) !== null ? recordDate : formatDate(checkIn, timezone)) : null;
  return {
    shiftDayPositions,
    posOf: shiftDayPositions
      ? (instant) => dayDiff(formatDate(instant, timezone), refDate) * 1440 + minutesSinceMidnight(instant, timezone)
      : (instant) => minutesSinceMidnight(instant, timezone),
  };
}

function toDate(value, name) {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) throw new RangeError(`${name} زمان معتبر نیست.`);
  return d;
}

// آستانه: نبودن ⇒ پیش‌فرض؛ باید عدد متناهی ≥ min باشد
function thresholdMinutes(value, name, dflt, min) {
  const v = value === undefined ? dflt : value;
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min) throw new RangeError(`settings.${name} باید عدد ≥ ${min} باشد.`);
  return v;
}

// ضریب: نبودن ⇒ ۱؛ باید عدد متناهی ≥ ۰ باشد (اعشار مجاز)
function factorValue(value, name) {
  const v = value === undefined ? 1 : value;
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) throw new RangeError(`settings.${name} باید عدد ≥ ۰ باشد.`);
  return v;
}

// اضافه‌کاری قابل‌پرداخت از روی اضافه‌کاری خام (دقیقه). ترتیب مراحل در کامنت سرفایل
function payableOvertime(raw, ot, factor) {
  if (!ot.enabled || raw <= 0 || raw < ot.minMinutes) return 0;
  const capped = ot.dailyCap > 0 ? Math.min(raw, ot.dailyCap) : raw;
  const q = capped / ot.step;
  const steps = ot.rounding === 'up' ? Math.ceil(q) : ot.rounding === 'nearest' ? Math.floor(q + 0.5) : Math.floor(q);
  return Math.round(steps * ot.step * factor);
}

// نوع استراحت: ردیف بدون break_type مثل پیش‌فرض ستون/repository ناهار حساب می‌شود (فقط 'short_break' کوتاه است)
const isLunch = (b) => !(b && b.break_type === 'short_break');

// خواندن تحمل‌پذیر استراحت‌ها (S3-4b): استراحت با زمان نامعتبر نادیده گرفته و invalid=true می‌شود (exception نه).
// هر آیتم: { lunch, startMs, endMs } (endMs = null برای استراحت باز)
function readBreaks(breaks) {
  const items = [];
  let invalid = false;
  for (const b of breaks || []) {
    if (!b) continue;
    const startMs = new Date(b.start_time).getTime();
    const endMs = b.end_time ? new Date(b.end_time).getTime() : null;
    if (Number.isNaN(startMs) || Number.isNaN(endMs)) { invalid = true; continue; }
    items.push({ lunch: isLunch(b), startMs, endMs, viaRemote: b.via_remote === 1 || b.via_remote === true });
  }
  return { items, invalid };
}

// مجموع استراحت‌های بسته‌شده: مثل breakRepository.totalBreakMinutes (جمع ms سپس گرد؛ بدون clamp).
// onlyLunch ⇒ فقط ناهارها (برای سقف ناهار S3-4a)
function sumItems(items, { onlyLunch = false } = {}) {
  let totalMs = 0;
  for (const b of items) {
    if (b.endMs === null || (onlyLunch && !b.lunch)) continue;
    totalMs += b.endMs - b.startMs;
  }
  return Math.round(totalMs / 60000);
}

// نسخه‌ی سازگار با قبل (خروجی صادرشده)؛ اکنون استراحت خراب را نادیده می‌گیرد
function sumBreakMinutes(breaks, opts) {
  return sumItems(readBreaks(breaks).items, opts);
}

// پنجره‌های مرخصی (S4-8b-1): اعتبارسنجی، برش به [workStart, workEnd]، مرتب‌سازی و ادغام هم‌پوشان/چسبیده. ورودی تغییر نمی‌کند.
// پنجره‌ی کاملاً بیرون از بازه حذف می‌شود (نه خطا). خروجی: آرایه‌ی [{ start, end }] مرتب و بدون هم‌پوشانی.
function normalizeLeaveWindows(approvedLeaves, workStart, workEnd) {
  if (approvedLeaves === undefined || approvedLeaves === null) return [];
  if (!Array.isArray(approvedLeaves)) throw new TypeError('approvedLeaves باید آرایه یا null باشد.');
  const clipped = [];
  for (const w of approvedLeaves) {
    if (!w || typeof w !== 'object') throw new RangeError('approvedLeaves: هر پنجره باید شیء { start, end } باشد.');
    if (typeof w.start !== 'number' || typeof w.end !== 'number' || !Number.isFinite(w.start) || !Number.isFinite(w.end) || w.start < 0 || w.end <= w.start) {
      throw new RangeError('approvedLeaves: start و end باید عدد متناهی با 0 ≤ start < end باشند.');
    }
    const start = Math.max(w.start, workStart);
    const end = Math.min(w.end, workEnd);
    if (end > start) clipped.push({ start, end });
  }
  clipped.sort((a, b) => a.start - b.start || a.end - b.end);
  const merged = [];
  for (const w of clipped) {
    const last = merged[merged.length - 1];
    if (last && w.start <= last.end) last.end = Math.max(last.end, w.end);
    else merged.push({ ...w });
  }
  return merged;
}

// تقسیم استراحت‌های کوتاهِ بسته‌شده به «با حقوق/بدون حقوق» (U2، خالص). به ترتیب شروع؛ حداکثر count نوبت از استخر روزانه‌ی minutes سهم می‌گیرند.
// ناهار و استراحت باز هرگز با حقوق نیست. مدت منفی (پایان قبل از شروع) سهمی ندارد. خروجی: Map(آیتم ⇒ ms با حقوق) فقط برای آیتم‌های با سهم > ۰.
function paidBreakSplit(items, count, minutes, countUnlimited = false) {
  const paid = new Map();
  if (!(minutes > 0) || (!countUnlimited && !(count > 0))) return paid;
  // استراحتِ سیستمیِ via_remote (فاصله‌ی حضوری←دورکاری، بیرون از شرکت) هرگز با حقوق نیست و از سهمیه‌ی استراحت کم نمی‌کند
  const shorts = items.filter((b) => !b.lunch && !b.viaRemote && b.endMs !== null).sort((a, b) => a.startMs - b.startMs);
  let remaining = minutes * 60000;
  (countUnlimited ? shorts : shorts.slice(0, Math.floor(count))).forEach((b) => { // countUnlimited: بدون سقف تعداد؛ فقط استخر دقیقه
    const ms = Math.max(0, Math.min(b.endMs - b.startMs, remaining));
    if (ms > 0) paid.set(b, ms);
    remaining -= ms;
  });
  return paid;
}

// مقدار کسر ثابت ناهار با شرط «حضور در بازه‌ی ناهار» (خالص). خروجی: دقیقه‌ای که باید کسر شود (۰ ⇒ کسر نمی‌شود).
// settings.fixedLunchMode: 'present_in_window' ⇒ فقط اگر مجموع حضور واقعی (نوبت‌های ورود/خروج) داخل [lunchWindowStart, lunchWindowEnd]
// به fixedLunchMinOverlapMinutes (پیش‌فرض ۱) برسد کسر می‌شود؛ fixedLunchProRate (پیش‌فرض روشن) کسر را به همان مقدار حضور محدود می‌کند.
// هر مقدار دیگر یا نبودن تنظیم یا بازه‌ی نامعتبر (پایان ≤ شروع، ساعت خراب) ⇒ همان کسر کامل قبلی.
function fixedLunchDeductFor({ settings, segments, posOf, end, workStart, overnight, reversed, fixedLunch }) {
  if (settings.fixedLunchMode !== 'present_in_window') return fixedLunch;
  let ws; let we;
  try {
    ws = hhmmToMinutes(settings.lunchWindowStart === undefined ? '12:00' : settings.lunchWindowStart, 'lunchWindowStart');
    we = hhmmToMinutes(settings.lunchWindowEnd === undefined ? '14:00' : settings.lunchWindowEnd, 'lunchWindowEnd');
  } catch (_) { return fixedLunch; }
  if (we <= ws) return fixedLunch;
  if (overnight && ws < workStart) { ws += 1440; we += 1440; } // شیفت شب: بازه‌ی ناهار بعد از نیمه‌شب است
  if (reversed) return fixedLunch; // زمان‌های ناسازگار؛ بدون قضاوت، مثل قبل
  let overlap = 0;
  segments.forEach((segment, index) => {
    const segmentEnd = segment.out || (index === segments.length - 1 ? end : segment.in);
    const s = posOf(segment.in);
    const e = posOf(segmentEnd);
    if (e < s) return;
    overlap += Math.max(0, Math.min(e, we) - Math.max(s, ws));
  });
  const minOverlap = thresholdMinutes(settings.fixedLunchMinOverlapMinutes, 'fixedLunchMinOverlapMinutes', 1, 0);
  if (overlap <= 0 || overlap < minOverlap) return 0;
  const proRate = settings.fixedLunchProRate === undefined ? true : settings.fixedLunchProRate === true || settings.fixedLunchProRate === 'true' || settings.fixedLunchProRate === 1;
  return proRate ? Math.min(fixedLunch, Math.round(overlap)) : fixedLunch;
}

function computeDayCore({ record, breaks, settings, now, timezone, shift, calendar, approvedLeaves, segments, lunchExclude } = {}) {
  if (!settings || typeof settings !== 'object') throw new TypeError('settings الزامی است.');
  const params = resolveShiftParams(settings, shift);
  const { workStart, lateGrace, earlyGrace, maxLunch, fixedLunch, overnight, paidCount, paidMinutes, paidCountUnlimited } = params;
  // این آستانه عمداً سراسری است؛ شیفت فقط مقدار کسر ثابت را تعیین می‌کند.
  // نبودن آن در فراخوانی مستقیم computeDay معادل ۰ است تا سازگاری فراخوانی‌های قدیمی حفظ شود.
  const fixedLunchMinPresence = graceMinutes(settings.fixedLunchMinPresenceMinutes, 'fixedLunchMinPresenceMinutes');
  let { workEnd } = params;
  // تقویم روز (S3-7c): روز غیرکاری یا پایانِ نیم‌روز. بدون calendar همه‌چیز مثل قبل
  let dayOff = false;
  const untimed = Boolean(calendar) && calendar.isTimed === false;
  if (calendar !== undefined && calendar !== null) {
    if (typeof calendar !== 'object') throw new TypeError('calendar باید شیء یا null باشد.');
    if (typeof calendar.isWorkingDay !== 'boolean') throw new RangeError('calendar.isWorkingDay باید boolean باشد.');
    dayOff = !calendar.isWorkingDay;
    if (!dayOff && calendar.kind === 'half' && !overnight) {
      const halfEnd = typeof calendar.expectedEnd === 'string' ? /^\s*(\d{1,2}):(\d{2})\s*$/.exec(calendar.expectedEnd) : null;
      const halfEndMin = halfEnd && Number(halfEnd[1]) <= 23 && Number(halfEnd[2]) <= 59 ? Number(halfEnd[1]) * 60 + Number(halfEnd[2]) : null;
      if (halfEndMin !== null && halfEndMin > workStart && halfEndMin < workEnd) workEnd = halfEndMin; // نامعتبر/بیرون از بازه ⇒ روز کامل (مثل calendarService)
    }
  }
  // مرخصی تأییدشده (S4-8b-1): پنجره‌ها پس از اعمال پایانِ نیم‌روز بریده می‌شوند؛ روز غیرکاری ⇒ بی‌اثر. بدون پنجره ⇒ effStart/effEnd = شروع/پایان کار (رفتار قبلی)
  const leaves = normalizeLeaveWindows(approvedLeaves, workStart, workEnd);
  const leaveTotal = dayOff ? 0 : leaves.reduce((t, w) => t + (w.end - w.start), 0);
  const fullyOnLeave = leaveTotal > 0 && leaveTotal >= workEnd - workStart;
  let effStart = workStart;
  let effEnd = workEnd;
  if (!dayOff) {
    for (const w of leaves) if (w.start <= effStart) effStart = Math.max(effStart, w.end);
    for (let i = leaves.length - 1; i >= 0; i -= 1) if (leaves[i].end >= effEnd) effEnd = Math.min(effEnd, leaves[i].start);
  }
  const leaveOverlap = (a, b) => (dayOff ? 0 : leaves.reduce((t, w) => t + Math.max(0, Math.min(w.end, b) - Math.max(w.start, a)), 0));
  if (settings.overtimeEnabled !== undefined && typeof settings.overtimeEnabled !== 'boolean') throw new RangeError('settings.overtimeEnabled باید boolean باشد.');
  const overtimeRounding = settings.overtimeRounding === undefined ? 'down' : settings.overtimeRounding;
  if (!OVERTIME_ROUNDING.includes(overtimeRounding)) throw new RangeError(`settings.overtimeRounding باید یکی از ${OVERTIME_ROUNDING.join('، ')} باشد.`);
  const ot = {
    enabled: settings.overtimeEnabled === true,
    minMinutes: graceMinutes(settings.overtimeMinMinutes, 'overtimeMinMinutes'),
    dailyCap: graceMinutes(settings.overtimeDailyCapMinutes, 'overtimeDailyCapMinutes'),
    step: thresholdMinutes(settings.overtimeRoundStep, 'overtimeRoundStep', 1, 1),
    rounding: overtimeRounding,
  };
  const overtimeFactor = factorValue(settings.overtimeFactor, 'overtimeFactor');
  const overtimeHolidayFactor = factorValue(settings.overtimeHolidayFactor, 'overtimeHolidayFactor');
  const longOpenBreak = thresholdMinutes(settings.longOpenBreakMinutes, 'longOpenBreakMinutes', DEFAULT_LONG_OPEN_BREAK, 1);
  const shiftMargin = thresholdMinutes(settings.outsideShiftMarginMinutes, 'outsideShiftMarginMinutes', DEFAULT_OUTSIDE_SHIFT_MARGIN, 0);
  const lateCountsFrom = settings.lateCountsFrom === undefined ? 'shift_start' : settings.lateCountsFrom;
  if (!LATE_COUNTS_FROM.includes(lateCountsFrom)) throw new RangeError(`settings.lateCountsFrom باید یکی از ${LATE_COUNTS_FROM.join('، ')} باشد.`);
  const crossMidnightMode = settings.crossMidnightMode === undefined ? 'legacy' : settings.crossMidnightMode;
  if (!['legacy', 'by_shift_day'].includes(crossMidnightMode)) throw new RangeError('settings.crossMidnightMode باید legacy یا by_shift_day باشد.');
  const tz = timezone === undefined ? DEFAULT_TIMEZONE : normalizeTimezone(timezone);
  if (!tz) throw new RangeError('timezone نامعتبر است.');

  const result = {
    expected: dayOff || untimed ? 0 : Math.max(0, workEnd - workStart - leaveTotal), // شیفت چرخشیِ بدون ساعت: انتظار ساعتی ندارد، ولی ساعت مفیدِ ثبت‌شده حساب می‌شود
    workedGross: null,
    break: 0,
    breakAuto: 0,
    breakPaid: 0,
    breakUnpaid: 0,
    breakExcess: 0,
    effective: null,
    late: 0,
    earlyLeave: 0,
    overtime: 0,
    overtimePayable: 0,
    isOpen: false,
    missionMinutes: 0,
    effectiveWithMission: null,
    flags: [],
    status: record && record.status !== undefined ? record.status : null,
  };

  const read = readBreaks(breaks);
  const flagSet = new Set();
  if (read.invalid) flagSet.add('invalid_time');
  const emit = () => { result.flags = FLAG_ORDER.filter((f) => flagSet.has(f)); return result; };

  result.break = sumItems(read.items);
  const paidMsOf = paidBreakSplit(read.items, paidCount, paidMinutes, paidCountUnlimited); // C1: Map(آیتم ⇒ میلی‌ثانیه‌ی با حقوق)
  let paidTotalMs = 0;
  for (const ms of paidMsOf.values()) paidTotalMs += ms;
  result.breakPaid = Math.round(paidTotalMs / 60000);
  result.breakUnpaid = result.break - result.breakPaid; // بدون clamp: با استراحتِ «پایان قبل از شروع» (مدت منفی) باید دقیقاً همان رفتار قبلی بماند (parity با workHours)
  if (maxLunch > 0) result.breakExcess = Math.max(0, sumItems(read.items, { onlyLunch: true }) - maxLunch);
  // C3: ماموریتِ تأییدشده (پنجره‌های kind='mission' که به بازه‌ی کاری بریده شده‌اند). فقط در روز کاری؛ pending/rejected هرگز به اینجا نمی‌رسد
  const missionWins = dayOff ? [] : normalizeLeaveWindows((approvedLeaves || []).filter((w) => w && w.kind === 'mission'), workStart, workEnd);
  result.missionMinutes = missionWins.reduce((t, w) => t + (w.end - w.start), 0);
  if (result.missionMinutes > 0) result.effectiveWithMission = result.missionMinutes;
  if (!record || !record.check_in_time) return emit();

  // زمان خراب رکورد = داده‌ی خراب: پرچم، نه exception؛ هیچ عددی از رکورد حساب نمی‌شود
  const rawSegments = Array.isArray(segments) && segments.length ? segments : [{ in: record.check_in_time, out: record.check_out_time }];
  const normalizedSegments = rawSegments.map((s) => ({ in: new Date(s.in || s.check_in_time), out: (s.out || s.check_out_time) ? new Date(s.out || s.check_out_time) : null }));
  const checkIn = normalizedSegments[0].in;
  const checkOut = normalizedSegments[normalizedSegments.length - 1].out;
  if (normalizedSegments.some((s) => Number.isNaN(s.in.getTime()) || (s.out && Number.isNaN(s.out.getTime())))) {
    flagSet.add('invalid_time');
    return emit();
  }

  // مبنای زمان (S3-6c): شیفت شب ⇒ دقیقه از نیمه‌شبِ record_date (روز بعد = ۱۴۴۰+)؛ وگرنه دقیقه‌ی ساعت دیواری مثل قبل
  const { shiftDayPositions, posOf } = resolveDayPosition({ recordDate: record.record_date, checkIn, timezone: tz, overnight, crossMidnightMode });
  const checkInMinutes = posOf(checkIn);
  const lateLine = effStart + lateGrace; // تا خودِ این لحظه تأخیر نیست (بدون مرخصی effStart = workStart)
  if (!dayOff && !untimed && !fullyOnLeave && checkInMinutes > lateLine) {
    const lateFrom = lateCountsFrom === 'after_grace' ? lateLine : effStart;
    result.late = Math.max(0, checkInMinutes - lateFrom - leaveOverlap(lateFrom, checkInMinutes)); // دقیقه‌های داخل پنجره‌ی مرخصی تأخیر نیست (S4-8b-1)
  }

  const end = checkOut || (now === undefined ? new Date() : toDate(now, 'now'));
  result.isOpen = !checkOut;
  if (normalizedSegments.length > 1) flagSet.add('re_entry');
  // ---- پرچم‌ها (S3-4b): فقط گزارش؛ هیچ‌کدام عددی را عوض نمی‌کنند ----
  const reversed = normalizedSegments.some((segment) => segment.out && segment.out.getTime() < segment.in.getTime());
  if (reversed) flagSet.add('checkout_before_checkin');
  // «خروج موقت» بدون خروج اصلی (temp_exit=1) مثل روز بدون خروج است: تا همان خروج موقت حساب می‌شود، ولی وقتی روز تمام شد ساعت مفید صفر است.
  const tempExitOpen = record.temp_exit === 1 || record.temp_exit === '1' || record.temp_exit === true;
  const dayEnd = tempExitOpen ? (now === undefined ? new Date() : toDate(now, 'now')) : end; // پایان روز را با «الان» می‌سنجیم، نه ساعت خروج موقت
  const dayOver = shiftDayPositions ? posOf(dayEnd) > workEnd + shiftMargin : formatDate(checkIn, tz) < formatDate(dayEnd, tz); // حالت سازگار با گذشته فقط تغییر تاریخ را ملاک می‌گیرد
  if ((!checkOut || tempExitOpen) && (record.status === 'incomplete' || dayOver)) flagSet.add('missing_checkout');
  for (const b of read.items) {
    if (b.endMs === null && (end.getTime() - b.startMs) / 60000 > longOpenBreak) flagSet.add('long_open_break');
    if (reversed) continue; // بازه‌ی روز معتبر نیست؛ مقایسه‌ی استراحت بی‌معنی است
    const bEnd = b.endMs === null ? b.startMs : b.endMs;
    const insidePresence = normalizedSegments.some((segment, index) => {
      const segmentEnd = segment.out || (index === normalizedSegments.length - 1 ? end : segment.in);
      return b.startMs >= segment.in.getTime() && bEnd <= segmentEnd.getTime();
    });
    if (bEnd < b.startMs || !insidePresence) flagSet.add('break_outside_range');
  }
  const outsideMinutes = (d) => { const m = posOf(d); return m < workStart - shiftMargin || m > workEnd + shiftMargin; };
  const otherDay = !shiftDayPositions && Boolean(checkOut) && formatDate(checkOut, tz) !== formatDate(checkIn, tz);
  if (!dayOff && !untimed && (outsideMinutes(checkIn) || (checkOut && (outsideMinutes(checkOut) || otherDay)))) flagSet.add('outside_shift');

  const gross = normalizedSegments.reduce((sum, segment, index) => {
    const segmentEnd = segment.out || (index === normalizedSegments.length - 1 ? end : segment.in);
    return sum + Math.max(0, (segmentEnd.getTime() - segment.in.getTime()) / 60000);
  }, 0);
  result.workedGross = Math.round(gross);
  // کسر ثابت ناهار: فقط روز بسته‌شده‌ای که به آستانه‌ی حضور رسیده و هیچ ردیف ناهاری ندارد.
  // استراحت کوتاه جای ناهار را نمی‌گیرد.
  const meetsFixedLunchThreshold = fixedLunchMinPresence === 0 || gross >= fixedLunchMinPresence;
  if (fixedLunch > 0 && checkOut && meetsFixedLunchThreshold && !(breaks || []).some((b) => b && isLunch(b))) {
    // شرط حضور در بازه‌ی ناهار: کارمندی که در ساعت ناهار در شرکت نبوده، ناهارش کسر نمی‌شود (fixedLunchMode='present_in_window').
    // بدون این تنظیم (یا بازه‌ی نامعتبر) رفتار قدیمی است: کسر کامل با فقط «حداقل حضور».
    // فاصله‌ی «حضوری → دورکاری» (استراحتِ via_remote) بیرون از شرکت است؛ در شرط حضور در بازه‌ی ناهار حساب نمی‌شود
    const lunchSegments = lunchExclude && lunchExclude.length ? normalizedSegments.flatMap((sg, i) => {
      const endD = sg.out || (i === normalizedSegments.length - 1 ? end : sg.in);
      return subtractWindows([sg.in.getTime(), endD.getTime()], lunchExclude).map(([a, b]) => ({ in: new Date(a), out: new Date(b) }));
    }) : normalizedSegments;
    const lunchDeduct = fixedLunchDeductFor({ settings, segments: lunchSegments, posOf, end, workStart, overnight, reversed, fixedLunch });
    result.breakAuto = Math.min(lunchDeduct, result.workedGross);
    result.break += result.breakAuto;
    result.breakUnpaid += result.breakAuto; // کسر ثابت ناهار همیشه بدون حقوق
  }
  const idle = Number.isFinite(Number(record.idle_minutes)) && Number(record.idle_minutes) > 0 ? Math.round(Number(record.idle_minutes)) : 0;
  result.effective = Math.max(0, Math.round(gross - result.breakUnpaid - idle)); // C1: فقط بخش بدون حقوق از ساعت کاری کم می‌شود
  result.effectiveWithMission = result.effective;
  // روز بدون خروج (missing_checkout): ساعت مفید صفر است، نه «تا الان». فقط امروزِ هنوز بازِ در حال کار تخمین زنده می‌گیرد.
  const missingCheckout = flagSet.has('missing_checkout');
  if (missingCheckout) {
    result.effective = 0;
    result.effectiveWithMission = result.missionMinutes; // فقط ماموریت تأییدشده
  }
  if (result.missionMinutes > 0 && !missingCheckout) {
    // مفید = |P ∪ M'|: P = حضور منهای استراحت‌های واقعی؛ فقط بخشی از ماموریت که با P هم‌پوشان است دوبار شمرده نمی‌شود
    let pres = reversed ? [] : normalizedSegments.map((segment, index) => [
      posOf(segment.in),
      posOf(segment.out || (index === normalizedSegments.length - 1 ? end : segment.in)),
    ]).filter(([s, e]) => e >= s);
    for (const b of read.items) {
      if (b.endMs === null) continue;
      const bs = posOf(new Date(b.startMs)) + (paidMsOf.get(b) || 0) / 60000; // C1: بخش با حقوق از حضور کم نمی‌شود
      const be = posOf(new Date(b.endMs));
      if (be <= bs) continue;
      const next = [];
      for (const [s, e] of pres) {
        if (be <= s || bs >= e) next.push([s, e]);
        else { if (bs > s) next.push([s, bs]); if (be < e) next.push([be, e]); }
      }
      pres = next;
    }
    let overlap = 0;
    for (const [s, e] of pres) for (const w of missionWins) overlap += Math.max(0, Math.min(e, w.end) - Math.max(s, w.start));
    result.effectiveWithMission = Math.max(0, Math.round(result.effective + result.missionMinutes - overlap));
  }

  if (checkOut && !untimed) { // بدون ساعتِ مورد انتظار: زودرفتن و اضافه‌کاری معنا ندارد
    const checkOutMinutes = posOf(checkOut);
    if (dayOff) {
      result.overtime = result.workedGross; // روز غیرکاری: کل کار اضافه‌کاری است (S3-7c)
    } else if (checkOutMinutes < workEnd) {
      if (!fullyOnLeave && checkOutMinutes < effEnd - earlyGrace) result.earlyLeave = Math.max(0, effEnd - checkOutMinutes - leaveOverlap(checkOutMinutes, effEnd)); // S4-8b-1: نسبت به پایانِ مؤثر و بدون دقیقه‌های مرخصی // تا خودِ «پایان − مهلت» زودتر رفتن نیست
    } else {
      result.overtime = checkOutMinutes - workEnd;
    }
    if (!reversed) result.overtimePayable = payableOvertime(result.overtime, ot, record.status === 'holiday' || dayOff ? overtimeHolidayFactor : overtimeFactor);
  }
  return emit();
}

// ---- دورکاری تأییدشده ----
// قاعده: دورکاری یعنی کار بیرون از شرکت و ربطی به بازه‌ی حضور ندارد؛ ساعت دورکاری = (پایان − شروع جلسه) منهای «کل استراحت‌ها».
// داخل دورکاری سهمیه‌ی استراحت با حقوق و ناهار ثابت نیست؛ همه‌ی استراحت‌های ثبت‌شده کامل کسر می‌شوند. استراحتِ بسته‌نشده: کار فقط تا شروعش حساب می‌شود.
// ساعت مفید = مفیدِ حضوری (بدون بازه‌ی دورکاری) + ساعت دورکاری.
// remoteWindows: [{ start, end }] بر حسب میلی‌ثانیه‌ی مطلق (روی هم‌افتاده‌ها ادغام می‌شوند). بدون آن ⇒ دقیقاً رفتار قبلی.
function mergeWindows(wins) {
  const sorted = (wins || []).filter((w) => w && Number.isFinite(w.start) && Number.isFinite(w.end) && w.end > w.start).map((w) => [w.start, w.end]).sort((a, b) => a[0] - b[0]);
  const out = [];
  for (const [a, b] of sorted) { if (out.length && a <= out[out.length - 1][1]) out[out.length - 1][1] = Math.max(out[out.length - 1][1], b); else out.push([a, b]); }
  return out;
}

function subtractWindows([a, b], wins) { // [a,b] منهای پنجره‌ها ⇒ تکه‌ها (b ممکن است Infinity باشد)
  let pieces = [[a, b]];
  for (const [ws, we] of wins) {
    const next = [];
    for (const [s, e] of pieces) {
      if (we <= s || ws >= e) next.push([s, e]);
      else { if (ws > s) next.push([s, ws]); if (we < e) next.push([we, e]); }
    }
    pieces = next;
  }
  return pieces;
}

function computeDayAuto(args = {}) {
  const { remoteWindows } = args;
  const base = computeDayCore(args);
  const wins = mergeWindows(remoteWindows);
  if (!wins.length || !args.record || !args.record.check_in_time) return base;
  const { record, breaks } = args;
  const rawSegments = Array.isArray(args.segments) && args.segments.length ? args.segments : [{ in: record.check_in_time, out: record.check_out_time }];
  const toMs = (v) => (v ? new Date(v).getTime() : null);
  const segs = [];
  for (const sg of rawSegments) {
    const inMs = toMs(sg.in || sg.check_in_time); const outRaw = toMs(sg.out || sg.check_out_time);
    if (!Number.isFinite(inMs) || (outRaw !== null && !Number.isFinite(outRaw))) return base; // داده‌ی خراب: همان نتیجه‌ی پایه
    for (const [s, e] of subtractWindows([inMs, outRaw === null ? Infinity : outRaw], wins)) segs.push({ in: new Date(s).toISOString(), out: e === Infinity ? null : new Date(e).toISOString() });
  }
  const brks = [];
  for (const b of breaks || []) {
    if (!b) continue;
    const s = toMs(b.start_time); const e = b.end_time ? toMs(b.end_time) : null;
    if (!Number.isFinite(s) || (e !== null && !Number.isFinite(e))) return base;
    for (const [ps, pe] of subtractWindows([s, e === null ? Infinity : e], wins)) brks.push({ ...b, start_time: new Date(ps).toISOString(), end_time: pe === Infinity ? null : new Date(pe).toISOString() });
  }
  let onsite = { effective: 0, effectiveWithMission: 0, break: 0, breakPaid: 0, breakUnpaid: 0, breakAuto: 0 };
  if (segs.length) {
    const last = segs[segs.length - 1];
    const gaps = mergeWindows((breaks || []).filter((b) => b && (b.via_remote === 1 || b.via_remote === true) && b.end_time).flatMap((b) => subtractWindows([toMs(b.start_time), toMs(b.end_time)], wins).map(([a, z]) => ({ start: a, end: z }))));
    onsite = computeDayCore({ ...args, lunchExclude: gaps, record: { ...record, idle_minutes: 0, check_in_time: segs[0].in, check_out_time: last.out }, breaks: brks, segments: segs });
  }
  // استراحتِ بسته‌نشده داخل جلسه‌ی دورکاری (تا پایان جلسه/خروج باز مانده و خودکار بسته شده): فقط تا شروع آن استراحت کار حساب می‌شود
  const credited = wins.map(([a, b]) => {
    let cut = b;
    for (const br of breaks || []) {
      if (!br) continue;
      const bs = toMs(br.start_time); const be = br.end_time ? toMs(br.end_time) : Infinity;
      if (Number.isFinite(bs) && bs > a && bs < b && be >= b - 90000 && bs < cut) cut = bs;
    }
    return [a, cut];
  });
  // ساعت دورکاری = (پایان − شروع) منهای «کل استراحت‌ها» (همه‌ی استراحت‌های بسته‌شده، بدون سهمیه‌ی با حقوق و بدون ناهار ثابت)
  const breakWins = mergeWindows((breaks || []).filter((br) => br && br.end_time).map((br) => ({ start: toMs(br.start_time), end: toMs(br.end_time) })));
  let remoteBreakMs = 0;
  for (const [a, b] of credited) for (const [bs, be] of breakWins) remoteBreakMs += Math.max(0, Math.min(b, be) - Math.max(a, bs));
  const remoteGrossMin = Math.round(credited.reduce((t, [a, b]) => t + (b - a), 0) / 60000);
  const remoteBreakMin = Math.round(remoteBreakMs / 60000);
  const remoteMinutes = Math.max(0, remoteGrossMin - remoteBreakMin);
  const out = { ...base };
  out.break = onsite.break; out.breakPaid = onsite.breakPaid; out.breakUnpaid = onsite.breakUnpaid; out.breakAuto = onsite.breakAuto;
  if (base.breakExcess !== undefined) out.breakExcess = onsite.breakExcess !== undefined ? onsite.breakExcess : 0;
  // تایم پرتِ اعلام‌شده (idle_minutes) از کل ساعت مفید (حضوری + دورکاری) کم می‌شود
  const idle = Number.isFinite(Number(record.idle_minutes)) && Number(record.idle_minutes) > 0 ? Math.round(Number(record.idle_minutes)) : 0;
  out.effective = Math.max(0, onsite.effective + remoteMinutes - idle);
  out.effectiveWithMission = Math.max(0, base.effectiveWithMission - base.effective + out.effective);
  out.remoteMinutes = remoteMinutes;
  out.remoteDetail = { idle, remoteGross: remoteGrossMin, remoteBreak: remoteBreakMin, onsiteEffective: Math.max(0, Math.min(onsite.effective, out.effective)), onsiteBreak: onsite.break, onsiteBreakPaid: onsite.breakPaid, onsiteBreakUnpaid: onsite.breakUnpaid, onsiteBreakAuto: onsite.breakAuto, credited: credited.map(([a, b]) => [a, b]), full: wins.map(([a, b]) => [a, b]) };
  return out;
}

// ساعت مفیدِ دستی (ثبت دستی رکورد توسط ادمین) عددِ نهایی است و جای محاسبه‌ی خودکار را می‌گیرد؛ تأخیر/زودرفتن/اضافه‌کاری دست‌نخورده می‌مانند.
function computeDay(args = {}) {
  const day = computeDayAuto(args);
  const raw = args.record ? args.record.manual_effective_minutes : null;
  if (raw === null || raw === undefined || day.effective === null) return day;
  return { ...day, effective: Number(raw), effectiveWithMission: Number(raw) };
}

module.exports = { mergeWindows, subtractWindows, computeDay, hhmmToMinutes, sumBreakMinutes, resolveShiftParams };
