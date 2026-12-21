// تسک‌های امروزِ کارمند برای اپ اندروید (روی منطق پنل/Mini App: panelTasksService). فقط تسک‌های «خودِ» کاربر.
// مالک (که معمولاً تسک ندارد) اگر چیزی نداشته باشد، «نمونه‌ی ظاهری» می‌بیند (demo:true) تا قابلیت را ببیند؛ ثبت واقعی نمی‌شود.
'use strict';
const panelTasksService = require('./panelTasksService');

const DEMO = Object.freeze({
  open: [
    { id: -1, title: 'پیگیری سفارش‌های مارکت‌پلیس', urgent: true, description: 'قبل از ساعت ۱۴' },
    { id: -2, title: 'تهیه‌ی گزارش فروش هفته', urgent: false, description: '' },
    { id: -3, title: 'بررسی بازخورد مشتریان', urgent: false, description: '' },
  ],
  done: [
    { id: -4, title: 'جلسه‌ی هماهنگی تیم', status: 'done', canUndo: false },
    { id: -5, title: 'به‌روزرسانی قیمت‌ها', status: 'done', canUndo: false },
  ],
  progress: { done: 2, total: 5, percent: 40 },
});

function today(user) {
  const r = panelTasksService.getToday(user, {});
  const empty = { ok: true, demo: false, date: null, open: [], done: [], progress: { done: 0, total: 0, percent: null }, note: null };
  if (!r.ok) return user.role === 'owner' ? { ...empty, demo: true, ...DEMO, note: 'نمونه‌ی ظاهری' } : { ...empty, note: r.error || null };
  const open = r.tasks.filter((t) => !t.isSystem).map((t) => ({ id: t.id, title: t.title, urgent: !!t.isUrgent, description: t.description || '' }));
  const done = r.answered.filter((a) => !a.isSystem).map((a) => ({ id: a.taskId, title: a.title, status: a.status, canUndo: !!a.canUndo }));
  if (user.role === 'owner' && !open.length && !done.length) return { ...empty, demo: true, date: r.date, ...DEMO, note: 'نمونه‌ی ظاهری' };
  return { ok: true, demo: false, date: r.date, open, done, progress: r.progress, note: null };
}

const answerDone = (user, taskId) => panelTasksService.answer(user, { taskId, status: 'done' });
const undo = (user, taskId) => panelTasksService.undo(user, { taskId });

module.exports = { today, answerDone, undo };
