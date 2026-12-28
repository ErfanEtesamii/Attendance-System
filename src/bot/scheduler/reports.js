const usersRepository = require('../../repositories/usersRepository');
const attendanceRepository = require('../../repositories/attendanceRepository');
const holidaysRepository = require('../../repositories/holidaysRepository');
const leaveRepository = require('../../repositories/leaveRepository');
const settingsRepository = require('../../repositories/settingsRepository');
const supervisorOverrides = require('../../services/supervisorOverrideService');
const { getCalendarDay } = require('../../engine/calendarService');
const { summarizeRange, summarizeRecord } = require('../../engine/dayService');
const { formatMinutes } = require('../../utils/workHours');
const { todayDateString } = require('../../utils/serverTime');
const { jalaliMonthRange, isoDateToJalaliString } = require('../../utils/jalali');
const { fa, esc, bar, hhmm, splitLines } = require('../../utils/tgReport');
const { panelWebAppButton } = require('../panelLinks');

const { isAdmin } = require('../../utils/roles');
// برچسب درست برای روزی که کارمند ورود ثبت نکرده: تعطیل رسمی / مرخصی تأییدشده / واقعاً غایب.
// اول status رکورد placeholder (اگر Job صبحگاهی markNonWorkingDays آن را ساخته باشد) چک می‌شود؛
// در غیر این صورت به‌صورت مستقل از تقویم/leaveRepository هم چک می‌کنیم تا حتی اگر آن
// Job اجرا نشده باشد (یا مرخصی همان روز تأیید شده باشد)، گزارش باز هم اشتباه «غایب» نگوید.
// S3-8b: «تعطیل رسمی» از getCalendarDay همان کارمند می‌آید (تعطیلی کامل برای همه یا دپارتمان او)، نه فقط تعطیلیِ سراسری.
function absenceLabel(userId, dateStr, record, calendar) {
  const status = record ? record.status : null;
  if (status === 'holiday' || (calendar && calendar.kind === 'holiday')) return 'تعطیل رسمی';
  if (status === 'leave' || leaveRepository.hasApprovedLeaveOnDate(userId, dateStr, 'leave')) {
    return 'مرخصی تأییدشده';
  }
  return 'غایب / بدون ثبت ورود';
}

function daysAgoDateString(days) {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d.toISOString().slice(0, 10);
}

function recipientsFor(manager) {
  // مدیر دپارتمان فقط تیم خودش، ادمین همه را می‌بیند
  // اطلاعات ادمین‌ها در هیچ گزارشی نمی‌آید (فقط گیرنده‌اند)
  const all = usersRepository.listUsers({ onlyActive: true }).filter((u) => !isAdmin(u));
  return isAdmin(manager) ? all : all.filter((u) => u.manager_id === manager.id);
}

// buildMessage ⇒ متن، آرایه‌ی متن (چند پیام) یا null؛ دکمه فقط زیر آخرین پیام
async function sendToManagersAndAdmins(bot, buildMessage, { parseMode, button } = {}) {
  // تنظیم supervisorTeamReportEnabled: خاموش ⇒ فقط سرپرستان (نقش manager) گزارش دوره‌ای نمی‌گیرند؛ ادمین/مالک مثل قبل
  const toSupervisors = settingsRepository.getAll().supervisorTeamReportEnabled !== false;
  // فاز D: استثنای هر سرپرست (supervisor_overrides) روی این تنظیم اولویت دارد
  const recipients = usersRepository.listUsers({ onlyActive: true, includeOwner: true }).filter((u) => ['manager', 'admin', 'owner'].includes(u.role) && (u.role !== 'manager' || supervisorOverrides.effective(u, 'supervisorTeamReportEnabled', toSupervisors) !== false));

  for (const recipient of recipients) {
    if (!recipient.telegram_user_id) continue;
    const team = recipientsFor(recipient);
    const text = buildMessage(recipient, team);
    if (!text) continue;
    try {
      const messages = [].concat(text);
      for (let i = 0; i < messages.length; i += 1) {
        const options = parseMode ? { parse_mode: parseMode } : {};
        if (button && i === messages.length - 1) options.reply_markup = { inline_keyboard: [[button]] };
        // eslint-disable-next-line no-await-in-loop
        await bot.sendMessage(recipient.telegram_user_id, messages[i], options);
      }
    } catch (err) {
      console.error('[bot][scheduler] خطا در ارسال گزارش:', err.message);
    }
  }
}

// S3-8b: Job هر روز اجرا می‌شود و برای «هر کارمند» از تقویم کاری تصمیم می‌گیرد: کارمندی که ورود ندارد و امروز برایش روز غیرکاریِ عادی است
// (آخر هفته / روز غیرکاریِ شیفت) در گزارش نمی‌آید؛ اگر کسی همان روز ورود زده باشد مثل همیشه می‌آید. تعطیل رسمی (کامل/دپارتمانی) همچنان
// «تعطیل رسمی» می‌نویسد. اگر هیچ کارمندی برای گزارش نماند (مثلاً جمعه) پیامی ارسال نمی‌شود.
async function sendDailyReport(bot) {
  const today = todayDateString();
  const settings = settingsRepository.getAll();
  const holidays = holidaysRepository.listByDate(today);
  const button = panelWebAppButton({ view: `attendance/${today}`, text: '📋 نمایش جزئیات' });
  await sendToManagersAndAdmins(bot, (recipient, team) => {
    const groups = { absent: [], open: [], done: [], leave: [], holiday: [] };
    for (const member of team) {
      const name = esc(member.full_name);
      const record = attendanceRepository.findTodayRecord(member.id);
      if (!record || !record.check_in_time) {
        // holiday: null ⇒ فقط آخر هفته/روز کاریِ شیفت، بدون اثر تعطیلی (تعطیلی که روی جمعه می‌افتد هم «روز غیرکاری» است)
        if (!getCalendarDay(member, today, { settings, holiday: null }).isWorkingDay) continue;
        const calendar = getCalendarDay(member, today, { settings, holidays });
        const label = absenceLabel(member.id, today, record, calendar);
        const key = label === 'تعطیل رسمی' ? 'holiday' : (label === 'مرخصی تأییدشده' ? 'leave' : 'absent');
        groups[key].push({ name });
        continue;
      }
      const minutes = summarizeRecord(record).effectiveMinutes;
      groups[record.check_out_time ? 'done' : 'open'].push({ name, minutes });
    }
    const total = Object.values(groups).reduce((a, g) => a + g.length, 0);
    if (!total) return null;
    const present = groups.open.length + groups.done.length;

    const lines = [`📅 <b>پایان روز | ${fa(isoDateToJalaliString(today) || today)}</b>`, '',
      `<b>حضور: ${fa(present)} از ${fa(total)} نفر</b>`, bar((present / total) * 100), ''];
    [['done', '✅ خروج ثبت‌شده'], ['open', '🕓 خروج ثبت‌نشده'], ['leave', '🌴 مرخصی'], ['holiday', '🎌 تعطیل رسمی'], ['absent', '🔴 غایب']]
      .forEach(([k, label]) => { if (groups[k].length) lines.push(`${label}: <b>${fa(groups[k].length)}</b>`); });

    const section = (title, rows) => { if (rows.length) lines.push('', `<b>${title}</b>`, ...rows); };
    const pairs = (list) => list.reduce((rows, x, i) => {
      if (i % 2) rows[rows.length - 1] += ` ▫️ ${x.name}`; else rows.push(`▫️ ${x.name}`);
      return rows;
    }, []);
    const hours = (list) => [...list].sort((a, b) => b.minutes - a.minutes).map((x) => `▫️ ${x.name}: ${hhmm(x.minutes)}`);
    section('🔴 غایب / بدون ورود', pairs(groups.absent));
    section('🕓 خروج ثبت نشده (ساعت کارکرد)', hours(groups.open));
    section('✅ خروج ثبت‌شده (ساعت کارکرد)', hours(groups.done));
    section('🌴 مرخصی', pairs(groups.leave));
    section('🎌 تعطیل رسمی', pairs(groups.holiday));
    return splitLines(lines);
  }, { parseMode: 'HTML', button });
}

async function sendWeeklyReport(bot) {
  const today = todayDateString();
  const from = daysAgoDateString(6);
  await sendToManagersAndAdmins(bot, (recipient, team) => {
    if (team.length === 0) return null;
    const lines = ['📈 گزارش هفتگی', ''];
    for (const member of team) {
      const records = attendanceRepository.listByUserAndRange(member.id, from, today);
      const summary = summarizeRange(records);
      lines.push(`• ${member.full_name}: ${formatMinutes(summary.totalEffective)} | تأخیر: ${summary.lateCount}`);
    }
    return lines.join('\n');
  });
}

async function sendMonthlyReport(bot) {
  const range = jalaliMonthRange({ previous: true });
  await sendToManagersAndAdmins(bot, (recipient, team) => {
    if (team.length === 0) return null;
    const lines = [`🗓 گزارش ماهانه — ${range.label}`, ''];
    for (const member of team) {
      const records = attendanceRepository.listByUserAndRange(member.id, range.from, range.to);
      const summary = summarizeRange(records);
      lines.push(`• ${member.full_name}: ${formatMinutes(summary.totalEffective)} | تأخیر: ${summary.lateCount}`);
    }
    return lines.join('\n');
  });
}

module.exports = { sendDailyReport, sendWeeklyReport, sendMonthlyReport };
