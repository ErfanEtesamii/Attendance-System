// کمک‌تابع‌های مشترک قالب فشرده‌ی گزارش‌های تلگرامی (parse_mode: HTML).
const fa = (n) => String(n).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[d]);
const esc = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const bar = (percent) => { const n = Math.round(percent / 10); return '🟩'.repeat(n) + '⬜️'.repeat(10 - n); };
const hhmm = (minutes) => { const m = Math.max(0, Math.round(minutes)); return fa(`${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`); };

/** تقسیم خط‌به‌خط به پیام‌های ≤ limit؛ هر تگ HTML باید داخل همان خط بسته شده باشد. */
function splitLines(lines, limit = 3900) {
  const parts = [];
  let cur = '';
  for (const line of lines) {
    if (cur && cur.length + line.length + 1 > limit) { parts.push(cur); cur = line; } else cur = cur ? `${cur}\n${line}` : line;
  }
  if (cur) parts.push(cur);
  return parts;
}

module.exports = { fa, esc, bar, hhmm, splitLines };
