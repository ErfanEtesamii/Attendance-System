// Job بک‌آپ روزانه‌ی دیتابیس (S2-1a).
// db.backup() (API رسمی better-sqlite3) یک اسنپ‌شات سازگار با WAL می‌سازد و سرویس را متوقف نمی‌کند.
// ابتدا در فایل موقت (*.partial) نوشته و بعد rename می‌شود تا بک‌آپ نیمه‌کاره هرگز با نام یک بک‌آپ معتبر دیده نشود
// (systemHealth فقط .db را «آخرین بک‌آپ» حساب می‌کند).
// بعد از ساخت بک‌آپ، سیاست نگهداری (کپی ماهانه + پاک‌سازی قدیمی‌ها) اجرا می‌شود (S2-1b: src/utils/backupRetention.js).
//
// تأیید سلامت (S2-1c، قسمت ۱): PRAGMA integrity_check روی همان فایل بک‌آپ، «قبل از» rename به نام نهایی اجرا می‌شود
// (تا بک‌آپ خراب هرگز نام یک بک‌آپ معتبر را نگیرد و بک‌آپ سالمِ هم‌نام را بازنویسی نکند).
// نتیجه‌ی ناموفق ⇒ فایل به daily-….db.suspect منتقل می‌شود، کپی ماهانه/پاک‌سازی اجرا نمی‌شود و Job خطا می‌دهد
// (wrapJob آن را در job_runs با status=error و متن نتیجه ثبت می‌کند). هشدار watchdog و systemHealth در S2-1c قسمت ۲؛ restore در S2-2.

const fs = require('fs');
const path = require('path');
const config = require('../../config');
const { getDb } = require('../../db/connection');
const { applyRetention } = require('../../utils/backupRetention');
const { integrityCheckFile } = require('../../repositories/monitorRepository');
const settingsRepository = require('../../repositories/settingsRepository');
const { mirrorAttachments } = require('../../utils/attachmentsBackup');
const logger = require('../../utils/logger');
const { latestBackup } = require('../../utils/systemHealth');
const { wrapJob } = require('../../utils/jobRunner');

const pad = (n) => String(n).padStart(2, '0');

// فایل بک‌آپ هدر WAL دارد؛ باز کردن فقط‌خواندنیِ آن (integrity_check) بعد از بستن، -wal/-shm خالی کنار فایل جا می‌گذارد.
// این‌ها فقط برای فایل موقت خودِ این Job پاک می‌شوند (نه در repository، که مسیر دلخواه می‌گیرد و نباید به sidecar دیتابیس زنده دست بزند).
function removeSidecars(file) {
  for (const suffix of ['-wal', '-shm']) {
    try { fs.rmSync(`${file}${suffix}`, { force: true }); } catch (_) { /* قفل/وجود ندارد */ }
  }
}

// YYYYMMDD-HHmm بر اساس ساعت محلی سرور (همان ساعتی که cron با آن اجرا می‌شود)
function backupStamp(d) {
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`;
}

/**
 * @param {{db?: object, dir?: string, now?: Date, keepDaily?: number, keepMonthly?: number}} [opts]  فقط برای تست قابل تغییرند
 * @returns {Promise<{file: string, path: string, sizeBytes: number, integrity: 'ok', monthlyCreated: string|null, removed: object}>}
 * @throws اگر integrity_check ناموفق باشد (فایل .suspect می‌شود) یا ساخت بک‌آپ خطا بدهد
 */
async function runDailyBackup({
  db = getDb(),
  dir = config.monitor.backupDir,
  now = new Date(),
  keepDaily = config.backup.keepDaily,
  keepMonthly = config.backup.keepMonthly,
  attachmentsDir = config.attachmentsDir,
  copyDir = config.backup.copyDir,
} = {}) {
  fs.mkdirSync(dir, { recursive: true });
  const file = `daily-${backupStamp(now)}.db`;
  const dest = path.join(dir, file);
  const tmp = `${dest}.partial`;

  try {
    fs.rmSync(tmp, { force: true });
    await db.backup(tmp);
  } catch (err) {
    try { fs.rmSync(tmp, { force: true }); } catch (_) { /* وجود ندارد */ }
    throw err;
  }

  // تأیید سلامت روی خودِ فایل بک‌آپ (اتصال جدا؛ پیش از انتشار با نام نهایی)
  const check = integrityCheckFile(tmp);
  removeSidecars(tmp);
  if (!check.ok) {
    const suspect = `${dest}.suspect`;
    try {
      fs.renameSync(tmp, suspect);
    } catch (err) {
      try { fs.rmSync(tmp, { force: true }); } catch (_) { /* وجود ندارد */ }
      throw new Error(`integrity_check بک‌آپ ${file} ناموفق بود (${check.result}) و جداسازی فایل هم شکست خورد: ${err.message}`);
    }
    logger.error('backup_integrity_failed', { file, result: check.result });
    throw new Error(`integrity_check بک‌آپ ${file} ناموفق بود (${check.result}). فایل به ${file}.suspect منتقل شد.`);
  }
  fs.renameSync(tmp, dest); // روی ویندوز هم فایل مقصد قبلی (اجرای دوباره در همان دقیقه) را جایگزین می‌کند

  const sizeBytes = fs.statSync(dest).size;
  logger.info('backup_created', { file, sizeKb: Math.round(sizeBytes / 1024) });

  // خطای نگهداری، بک‌آپ تازه را بی‌اعتبار نمی‌کند (فایل ساخته شده)، ولی Job را «خطا» می‌کند تا دیده شود
  const { monthlyCreated, removed } = applyRetention(dir, { justCreated: file, keepDaily, keepMonthly });
  const n = removed.daily.length + removed.monthly.length;
  if (monthlyCreated || n) logger.info('backup_retention_applied', { monthlyCreated, removed: n });

  // پیوست‌های مرخصی (S4-12c؛ تنظیم backupIncludeAttachments، پیش‌فرض روشن). خطای کپی پیوست بک‌آپ دیتابیس را بی‌اعتبار نمی‌کند ولی Job را «خطا» می‌کند تا دیده شود.
  let attachments = null;
  if (settingsRepository.getAll().backupIncludeAttachments) {
    attachments = mirrorAttachments(attachmentsDir, dir);
    if (attachments.copied) logger.info('backup_attachments_mirrored', { copied: attachments.copied, skipped: attachments.skipped });
    if (attachments.errors.length) throw new Error(`بک‌آپ دیتابیس سالم است ولی کپی پیوست‌ها ناقص ماند (${attachments.errors.length} خطا): ${attachments.errors.slice(0, 3).join(' | ')}`);
  }
  let backupCopy = 'disabled';
  if (copyDir) {
    try {
      fs.mkdirSync(copyDir, { recursive: true });
      const copyPath = path.join(copyDir, file);
      fs.copyFileSync(dest, copyPath);
      if (fs.statSync(copyPath).size !== sizeBytes) throw new Error('اندازه فایل کپی‌شده متفاوت است');
      applyRetention(copyDir, { justCreated: file, keepDaily, keepMonthly });
      backupCopy = 'ok';
    } catch (err) {
      backupCopy = 'failed';
      logger.warn('backup_copy_failed', { error: err.message });
    }
  }
  return { file, path: dest, sizeBytes, integrity: 'ok', monthlyCreated, removed, attachments, backupCopy };
}

/**
 * بک‌آپ «پیش از ریست» (B2): pre-reset-YYYYMMDD-HHmm.db در همان پوشه‌ی بک‌آپ.
 * با سیاست نگهداری روزانه/ماهانه دست‌کاری نمی‌شود (الگوی نامش با DAILY_RE/MONTHLY_RE نمی‌خواند).
 * شکست در ساخت یا integrity_check ⇒ خطا (فراخواننده نباید ریست کند).
 */
async function runPreResetBackup({ db = getDb(), dir = config.monitor.backupDir, now = new Date() } = {}) {
  fs.mkdirSync(dir, { recursive: true });
  const file = `pre-reset-${backupStamp(now)}.db`;
  const dest = path.join(dir, file);
  const tmp = `${dest}.partial`;
  try {
    fs.rmSync(tmp, { force: true });
    await db.backup(tmp);
  } catch (err) {
    try { fs.rmSync(tmp, { force: true }); } catch (_) { /* وجود ندارد */ }
    throw err;
  }
  const check = integrityCheckFile(tmp);
  removeSidecars(tmp);
  if (!check.ok) {
    try { fs.rmSync(tmp, { force: true }); } catch (_) { /* وجود ندارد */ }
    throw new Error(`integrity_check بک‌آپ پیش از ریست ناموفق بود (${check.result}).`);
  }
  fs.renameSync(tmp, dest);
  return { file, path: dest, sizeBytes: fs.statSync(dest).size };
}

// جبران بک‌آپ جاافتاده: node-cron اجرای ازدست‌رفته (سرور خاموش/خواب یا ری‌استارت در ساعت بک‌آپ) را تکرار نمی‌کند.
const OVERDUE_MS = 25 * 3600 * 1000;
const RETRY_MS = 3600 * 1000;
let lastCatchUpMs = 0;

/** @returns {Promise<boolean>} true یعنی تلاش برای بک‌آپ جبرانی انجام شد */
async function catchUpBackup({ now = Date.now(), run = wrapJob('dailyBackup', () => runDailyBackup()) } = {}) {
  if (!config.monitor.backupCheck) return false;
  const last = latestBackup();
  if (last && now - last.mtimeMs <= OVERDUE_MS) return false;
  if (now - lastCatchUpMs < RETRY_MS) return false;
  lastCatchUpMs = now;
  logger.warn('backup_catch_up', { lastBackup: last ? last.name : null });
  await run(); // خطا در job_runs ثبت می‌شود و هشدار job_failed می‌رود
  return true;
}

module.exports = { catchUpBackup, runDailyBackup, runPreResetBackup, backupStamp };
