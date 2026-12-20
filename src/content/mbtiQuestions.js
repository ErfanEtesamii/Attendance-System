// نتیجه‌ی آزمون شخصیت (MBTI): آزمون داخل سایت انجام نمی‌شود؛ کارمند آزمون را بیرون از سایت می‌دهد
// و درصدِ هر چهار عامل را خودش در رزومه وارد می‌کند. این فایل فقط عنوان تیپ‌ها و اعتبارسنجی ورودی را نگه می‌دارد.
const TYPE_TITLES = {
  ISTJ: 'بازرس', ISFJ: 'حامی', INFJ: 'مشاور', INTJ: 'معمار', ISTP: 'صنعتگر', ISFP: 'هنرمند', INFP: 'میانجی', INTP: 'منطق‌دان',
  ESTP: 'کارآفرین', ESFP: 'سرگرم‌کننده', ENFP: 'فعال', ENTP: 'مبتکر', ESTJ: 'مدیر', ESFJ: 'مراقب', ENFJ: 'مربی', ENTJ: 'فرمانده',
};

// چهار بُعد به ترتیب نمایش (جفت‌ها همان E/I, S/N, F/T, J/P هستند).
const AXES = [['E', 'I'], ['S', 'N'], ['F', 'T'], ['J', 'P']];

// ثبت دستی: axes = [{ letter, pct }] به ترتیب AXES؛ letter حرفِ غالب و pct درصدِ آن (۵۰ تا ۱۰۰)
function fromAxes(axes) {
  if (!Array.isArray(axes) || axes.length !== AXES.length) return null;
  const pct = {};
  let type = '';
  for (let i = 0; i < AXES.length; i += 1) {
    const [a, b] = AXES[i];
    const x = axes[i];
    if (!x || (x.letter !== a && x.letter !== b)) return null;
    const p = Number(x.pct);
    if (!Number.isInteger(p) || p < 50 || p > 100) return null;
    const other = x.letter === a ? b : a;
    pct[x.letter] = p; pct[other] = 100 - p;
    type += x.letter;
  }
  return { type, scores: pct };
}

module.exports = { TYPE_TITLES, AXES, fromAxes };
