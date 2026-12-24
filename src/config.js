// ماژول مرکزی خواندن تنظیمات از فایل .env
// در فازهای بعد (مثلاً فاز ۲) از همین فایل برای خواندن ALLOWED_NETWORK_CIDR استفاده می‌شود.

// در تست‌ها (NODE_ENV=test) .env واقعی خوانده نمی‌شود تا تست‌ها hermetic باشند و به توکن/دیتابیس واقعی دست نزنند
if (process.env.NODE_ENV !== 'test') {
  require('dotenv').config();
}
const path = require('path');

// مقدار enum از env را نرمال می‌کند؛ مقدار نامعتبر = پیش‌فرض (تا غلط تایپی در .env سرور را از کار نیندازد)
function enumEnv(value, allowed, fallback) {
  const v = String(value || '').trim().toLowerCase();
  return allowed.includes(v) ? v : fallback;
}

// عدد صحیح مثبت از env؛ مقدار نامعتبر/صفر/منفی = پیش‌فرض (تا غلط تایپی در .env نگهداری بک‌آپ را خراب نکند)
function positiveIntEnv(value, fallback) {
  const n = parseInt(String(value || '').trim(), 10);
  return Number.isInteger(n) && n >= 1 ? n : fallback;
}

// عدد صحیح نامنفی از env (۰ مجاز است، مثلاً «خاموش»)؛ مقدار نامعتبر/منفی = پیش‌فرض
function nonNegativeIntEnv(value, fallback) {
  const raw = String(value === undefined ? '' : value).trim();
  if (!/^\d+$/.test(raw)) return fallback;
  return parseInt(raw, 10);
}

// دیتابیس مشترک دو نسخه (تلگرام + بله): بک‌آپ فقط کار پروسه‌ای است که Jobهای نگهداری را اجرا می‌کند.
const ownsBackups = String(process.env.SHARE_DB_WITH_TELEGRAM || '').toLowerCase() !== 'true'
  || String(process.env.RUN_MAINTENANCE_JOBS || '').toLowerCase() === 'true';

const config = {
  port: parseInt(process.env.PORT || '443', 10),
  dbPath: path.resolve(process.cwd(), process.env.DB_PATH || './data/attendance.db'),
  nodeEnv: process.env.NODE_ENV || 'development',
  allowedNetworkCidr: process.env.ALLOWED_NETWORK_CIDR || '192.168.10.0/24',
  // ریست برنامه (B3): بعد از Go-Live (تنظیم systemGoLive) فقط با ALLOW_DATA_RESET=true در .env اجازه داده می‌شود
  allowDataReset: process.env.ALLOW_DATA_RESET === 'true',

  // آیا یک ریورس‌پراکسی (IIS/nginx/...) جلوی این سرویس روی همان سرور محلی قرار دارد؟
  // این مقدار مستقیماً روی درستی چک IP فاز ۲ اثر می‌گذارد - توضیح کامل در README.
  trustProxy: process.env.TRUST_PROXY === 'true',

  // بخش ۲-ب۲: محل نگهداری شمارنده‌های rate limit. sqlite (پیش‌فرض) = ماندگار و بدون صفر شدن با ری‌استارت؛
  // memory = فقط حافظه‌ی پروسه (رفتار قبلی). اگر دیتابیس خطا بدهد، limiter موقتاً به حافظه برمی‌گردد (fail-open).
  rateLimitStore: enumEnv(process.env.RATE_LIMIT_STORE, ['sqlite', 'memory'], 'sqlite'),
  initDataMaxAgeSeconds: positiveIntEnv(process.env.INITDATA_MAX_AGE_SECONDS, 21600),
  logLevel: enumEnv(process.env.LOG_LEVEL, ['debug', 'info', 'warn', 'error'], 'info'),
  logDir: path.resolve(process.cwd(), process.env.LOG_DIR || './logs'),
  logKeepDays: positiveIntEnv(process.env.LOG_KEEP_DAYS, 14),

  // S5-6c: عمر کش پاسخ تحلیل‌ها (ثانیه). ۰ = خاموش. با هر نوشتن موفق در /api/admin/* کش کلاً پاک می‌شود؛ تغییرهای بات/Mini App (مثل ثبت ورود) حداکثر تا این مدت دیرتر دیده می‌شوند.
  analyticsCacheTtlSeconds: nonNegativeIntEnv(process.env.ANALYTICS_CACHE_TTL_SECONDS, 60),

  // ===== بخش ۲-ج۱: مانیتورینگ و هشدار =====
  monitor: {
    // watchdog هر چند دقیقه سلامت سیستم را می‌سنجد و در صورت مشکل به ادمین‌ها در تلگرام هشدار می‌دهد
    watchdogEnabled: process.env.WATCHDOG_ENABLED !== 'false',
    watchdogCron: process.env.CRON_WATCHDOG || '*/5 * * * *',
    // حداقل فاصله‌ی دو هشدار «از یک نوع» (دقیقه). هشدار Job شکست‌خورده هر ۲۴ ساعت تکرار می‌شود (نه ساعتی).
    alertThrottleMinutes: parseInt(process.env.ALERT_THROTTLE_MINUTES || '360', 10),
    // اگر فضای آزاد دیسکِ پوشه‌ی دیتابیس کمتر از این مقدار (مگابایت) شد هشدار
    diskMinFreeMb: parseInt(process.env.MONITOR_DISK_MIN_FREE_MB || '1024', 10),
    // اگر این‌قدر ثانیه از آخرین getUpdates موفق بات گذشته باشد، polling «قطع» حساب می‌شود
    pollingStaleSeconds: parseInt(process.env.MONITOR_POLLING_STALE_SECONDS || '120', 10),
    // شکست Jobی که قدیمی‌تر از این (ساعت) باشد دیگر وضعیت را degraded نمی‌کند (فقط در تاریخچه می‌ماند)
    jobFailureWindowHours: parseInt(process.env.MONITOR_JOB_FAILURE_WINDOW_HOURS || '72', 10),
    // بررسی بک‌آپ (سن آخرین بک‌آپ سالم + فایل‌های .suspect). از S2-1c پیش‌فرض روشن است (فقط مقدار دقیق 'false' خاموشش می‌کند).
    // بک‌آپ‌های pre-migration و فایل‌های .suspect به‌عنوان «آخرین بک‌آپ» حساب نمی‌شوند.
    backupCheck: ownsBackups && process.env.MONITOR_BACKUP_CHECK !== 'false',
    // پیشوند وضعیت هشدارها در monitor_alerts: هر نسخه فقط ردیف‌های خودش را می‌خواند/«رفع‌شده» می‌کند،
    // وگرنه دو watchdog روی دیتابیس مشترک وضعیت هم را ریست می‌کنند و هشدار هر ۵ دقیقه تکرار می‌شود.
    alertKeyPrefix: process.env.BALE_BOT_TOKEN ? 'bale:' : '',
    backupDir: path.resolve(process.cwd(), process.env.BACKUP_DIR || './data/backups'),
    backupMaxAgeHours: parseInt(process.env.MONITOR_BACKUP_MAX_AGE_HOURS || '36', 10),
  },

  // پیوست‌های درخواست مرخصی (S4-12a): فایل‌ها با نام تصادفی؛ جزو دارایی‌های داده (بک‌آپ: S4-12c). پوشه خارج از پوشه‌ی استاتیک عمومی است.
  attachmentsDir: path.resolve(process.cwd(), process.env.ATTACHMENTS_DIR || './data/attachments'),

  // ===== بخش ۲-ج۲: بک‌آپ روزانه (S2-1) =====
  // پوشه‌ی مقصد همان monitor.backupDir است (BACKUP_DIR). زمان اجرا: cron.dailyBackup (CRON_DAILY_BACKUP).
  backup: {
    // تعداد بک‌آپ روزانه‌ی نگه‌داشته‌شده (جدیدترین‌ها) و تعداد کپی ماهانه (اولین بک‌آپ هر ماه میلادی)
    keepDaily: positiveIntEnv(process.env.BACKUP_KEEP_DAILY, 14),
    keepMonthly: positiveIntEnv(process.env.BACKUP_KEEP_MONTHLY, 6),
    copyDir: ownsBackups && process.env.BACKUP_COPY_DIR ? path.resolve(process.env.BACKUP_COPY_DIR) : '',
  },

  // ===== پورسانت فروش: اتصال به دیدار (فقط‌خواندنی: جستجوی معامله‌های موفق) =====
  didar: {
    baseUrl: String(process.env.DIDAR_BASE_URL || 'https://app.didar.me/api').replace(/\/+$/, ''),
    apiKey: String(process.env.DIDAR_API_KEY || '').trim(), // هرگز لاگ/پاسخ نمی‌شود
    salesPipelineId: String(process.env.DIDAR_SALES_PIPELINE_ID || 'a6e51c17-6205-4576-9013-80af67b3e9b0').trim(), // «تیم فروش فرازهنر»
    syncTtlSeconds: positiveIntEnv(process.env.DIDAR_SYNC_TTL_SECONDS, 300),
  },

  // ===== بخش ۲-د: تشخیص موارد مشکوک (S2-4) =====
  fraud: {
    // قاعده‌ی ب: دو کاربر با یک IP که ثبتشان با فاصله‌ی کمتر از این‌قدر ثانیه باشد «نشانه» حساب می‌شود (پیش‌فرض ۶۰)
    sameIpWindowSeconds: positiveIntEnv(process.env.FRAUD_SAME_IP_WINDOW_SECONDS, 60),
    // IPهای مشترک شرکت که قاعده‌ی ب نادیده می‌گیرد (جداشده با ویرگول؛ مثلاً IP گیت‌وی). پیش‌فرض: خالی = هیچ‌کدام
    ignoreIps: String(process.env.FRAUD_IGNORE_IPS || '').split(',').map((x) => x.trim()).filter(Boolean),
    // قاعده‌ی ج: تغییر ناگهانی دستگاه. الگو = device‌های چند روز تقویمیِ اخیر (پیش‌فرض ۷) و حداقل چند روزِ
    // دارای device لازم است تا «الگو» حساب شود (پیش‌فرض ۳)
    deviceChangeLookbackDays: positiveIntEnv(process.env.FRAUD_DEVICE_CHANGE_LOOKBACK_DAYS, 7),
    deviceChangeMinHistoryDays: positiveIntEnv(process.env.FRAUD_DEVICE_CHANGE_MIN_HISTORY_DAYS, 3),
  },

  // ===== فاز ۳: تنظیمات بات تلگرام =====
  telegramBotToken: process.env.TELEGRAM_BOT_TOKEN || '',
  // توکن بازوی بله از @botfather در بله. در صورت تنظیم، کانال عملیاتی سیستم بله است.
  baleBotToken: process.env.BALE_BOT_TOKEN || '',
  // اشتراک دیتابیس با نسخه‌ی تلگرام: آیدی بله در ستون جدا (bale_user_id) نگه‌داری می‌شود و ستون telegram_user_id دست‌نخورده می‌ماند.
  shareDbWithTelegram: String(process.env.SHARE_DB_WITH_TELEGRAM || '').toLowerCase() === 'true',
  // در حالت اشتراک، Jobهای نگهداری/نوشتن دیتابیس فقط در پروسه‌ی تلگرام اجرا می‌شوند (جلوگیری از اجرای دوباره)
  runMaintenanceJobs: process.env.RUN_MAINTENANCE_JOBS
    ? String(process.env.RUN_MAINTENANCE_JOBS).toLowerCase() === 'true'
    : String(process.env.SHARE_DB_WITH_TELEGRAM || '').toLowerCase() !== 'true',
  baleBotUsername: process.env.BALE_BOT_USERNAME || '',

  // آدرس Mini App برای دکمه منوی بات (فعلاً placeholder - Mini App واقعی در فاز ۴ ساخته می‌شود).
  // اگر خالی باشد، دکمه Menu تنظیم نمی‌شود.
  miniAppUrl: process.env.MINI_APP_URL || '',

  // ===== فاز ۸: پنل مدیریتی وب (ورود با Telegram Login Widget) =====

  // یوزرنیم بات (بدون @)، لازم برای ویجت «ورود با تلگرام» در صفحه لاگین پنل ادمین.
  reportBotToken: process.env.REPORT_BOT_TOKEN || '',
  reportBotCity: process.env.REPORT_BOT_CITY || 'اصفهان',
  reportBotHeader: process.env.REPORT_BOT_HEADER || 'هوالرزاق',
  telegramBotUsername: process.env.TELEGRAM_BOT_USERNAME || '',

  // کلید امضای session پنل ادمین. حتماً در production یک مقدار تصادفی و طولانی در .env بگذارید؛
  // در توسعه اگر خالی باشد یک مقدار پیش‌فرض (ناامن) استفاده می‌شود تا فقط توسعه راحت باشد.
  adminSessionSecret:
    process.env.ADMIN_SESSION_SECRET ||
    (process.env.NODE_ENV === 'production' ? '' : 'dev-only-insecure-secret-change-me'),

  // آیدی عددی تلگرام owner (مالک سیستم). اگر تنظیم باشد، هنگام بالا آمدن سرور آن کاربر owner می‌شود (idempotent).
  ownerTelegramId: (process.env.OWNER_TELEGRAM_ID || '').trim(),
  ownerFullName: (process.env.OWNER_FULL_NAME || '').trim(),

  // مدت اعتبار session ورود مدیر به پنل وب (روز)
  adminSessionMaxAgeDays: parseInt(process.env.ADMIN_SESSION_MAX_AGE_DAYS || '7', 10),

  // ===== بخش ۲-الف: هدرهای امنیتی، کوکی و CSRF =====
  // حالت CSP: 'report-only' (پیش‌فرض: فقط گزارش تخلف در لاگ سرور، چیزی مسدود نمی‌شود) | 'enforce' | 'off'.
  // بعد از چند روز استفاده‌ی واقعی داخل تلگرام و دیدن‌نشدن گزارش تخلف، روی 'enforce' بگذارید.
  cspMode: enumEnv(process.env.CSP_MODE, ['off', 'report-only', 'enforce'], 'report-only'),
  // اگر ویجت «ورود با تلگرام» برای callback خود eval لازم داشت (فقط در صورت دیدن گزارش تخلف unsafe-eval)، این را true کنید.
  cspPanelUnsafeEval: process.env.CSP_PANEL_UNSAFE_EVAL === 'true',
  // HSTS فقط روی پاسخ‌های HTTPS ارسال می‌شود. پیش‌فرض ۱۸۰ روز، بدون includeSubDomains/preload (محافظه‌کارانه).
  hstsMaxAgeSeconds: parseInt(process.env.HSTS_MAX_AGE_SECONDS || '15552000', 10),
  // SameSite کوکی نشست پنل. پیش‌فرض strict؛ اگر در کلاینتی ورود شکست خورد موقتاً lax بگذارید.
  adminCookieSameSite: enumEnv(process.env.ADMIN_COOKIE_SAMESITE, ['strict', 'lax'], 'strict'),
  // Originهای اضافه‌ی مجاز برای درخواست‌های نوشتنی پنل (جدا با ویرگول؛ مثلاً https://attendance.farazhonar.com).
  // به‌صورت پیش‌فرض فقط Origin هم‌میزبان (همان Host درخواست) مجاز است.
  csrfExtraOrigins: (process.env.CSRF_EXTRA_ORIGINS || '').split(',').map((x) => x.trim()).filter(Boolean),

  // ===== HTTPS مستقیم از خود Node (بدون IIS/nginx) =====
  // طبق تصمیم معماری پروژه: چون هیچ ریورس‌پراکسی‌ای جلوی این سرویس قرار نمی‌گیرد، اگر این دو مسیر
  // پر شوند، سرور مستقیماً با https.createServer بالا می‌آید؛ اگر خالی بمانند (مثلاً در توسعه‌ی
  // محلی روی سیستم شخصی)، به همان HTTP ساده روی PORT برمی‌گردد.
  // فایل‌ها را بعد از صدور گواهی با DNS-01 برای attendance.farazhonar.com همین‌جا قرار دهید.
  sslCertPath: process.env.SSL_CERT_PATH || '',
  sslKeyPath: process.env.SSL_KEY_PATH || '',
  httpsEnabled: !!(process.env.SSL_CERT_PATH && process.env.SSL_KEY_PATH),

  // S3-2a: منطقه‌ی زمانی شرکت (نام IANA) برای تفکیک «روز و ساعتِ شرکت» از زمان UTC ذخیره‌شده.
  // فقط پیش‌فرض است؛ مقدار مؤثر از تنظیمات پنل (timezone) خوانده می‌شود. نامعتبر ⇒ Asia/Tehran.
  timezone: process.env.TIMEZONE || 'Asia/Tehran',

  // ساعت شروع/پایان رسمی کار، برای تشخیص تأخیر/زودتر رفتن/اضافه‌کاری و یادآوری‌ها.
  // فرمت HH:mm بر اساس ساعت سرور. محاسبه کامل و نهایی در فاز ۵ انجام می‌شود؛
  // این مقدار همان‌جا هم دوباره استفاده خواهد شد.
  workDayStart: process.env.WORK_DAY_START || '08:00',
  workDayEnd: process.env.WORK_DAY_END || '16:30',

  // چند دقیقه بعد از WORK_DAY_START هنوز ورود ثبت نشده، یادآوری تأخیر ورود ارسال شود.
  lateCheckinGraceMinutes: parseInt(process.env.LATE_CHECKIN_GRACE_MINUTES || '15', 10),

  // چند دقیقه قبل از WORK_DAY_END یادآوری ثبت خروج ارسال شود.
  checkoutReminderMinutesBefore: parseInt(process.env.CHECKOUT_REMINDER_MINUTES_BEFORE || '15', 10),

  // بعد از چند تأخیر در ماه جاری به مدیر مستقیم هشدار «تأخیر مکرر» ارسال شود.
  repeatedLatenessThreshold: parseInt(process.env.REPEATED_LATENESS_THRESHOLD || '3', 10),

  // عبارات Cron برای Jobهای زمان‌بندی‌شده (فرمت node-cron: دقیقه ساعت روزماه ماه روزهفته).
  // ⚠️ پیش‌فرض‌ها را حتماً متناسب با روزهای کاری واقعی شرکت در .env تنظیم کنید.
  cron: {
    // بررسی روزانه ورودهای دیرهنگام (مقداری بعد از WORK_DAY_START اجرا شود)
    // S3-8a: هر روز هفته اجرا می‌شود؛ «روز کاری بودن» را خود Job برای هر کاربر از getCalendarDay می‌گیرد (نه الگوی cron)
    lateCheckinCheck: process.env.CRON_LATE_CHECKIN_CHECK || '*/5 8-12 * * *',
    // یادآوری ثبت خروج نزدیک پایان ساعت کاری (S3-8a: هر روز؛ ساعت‌ها ۹ تا ۱۸ تا پایانِ نیم‌روز/نیم‌روزِ تعطیلی هم پوشش داده شود)
    checkoutReminderCheck: process.env.CRON_CHECKOUT_REMINDER_CHECK || '*/5 9-18 * * *',
    // یادآوری استراحتِ فراموش‌شده (هر دقیقه؛ آستانه‌ی دقیقه از تنظیمات breakOverrunReminderMinutes، پیش‌فرض ۱۵)
    breakOverrunReminder: process.env.CRON_BREAK_OVERRUN_REMINDER || '* * * * *',
    // پیام خودکار شروع/پایان استراحت و ناهار (هر دقیقه؛ ساعت‌ها از تنظیمات scheduledBreak*/scheduledLunch*)
    scheduledBreakNotice: process.env.CRON_SCHEDULED_BREAK_NOTICE || '* * * * *',
    // گزارش پایان روز برای مدیران/ادمین (S3-8b: هر روز؛ کارمندِ روز غیرکاری را خود Job از getCalendarDay کنار می‌گذارد)
    dailyReport: process.env.CRON_DAILY_REPORT || '0 17 * * *',
    // گزارش هفتگی (شروع هفته کاری - شنبه صبح)
    weeklyReport: process.env.CRON_WEEKLY_REPORT || '0 8 * * 6',
    // بررسی روزانه برای گزارش ماهانه شمسی (خود Job فقط در روز اول ماه شمسی واقعاً گزارش می‌فرستد)
    monthlyReport: process.env.CRON_MONTHLY_REPORT || '0 8 * * *',
    // پیام مرور شبانه برای سرپرستان: وضعیت تیم + درخواست‌ها/اعتراض‌های منتظر پاسخ (S3-8b: هر روز؛ روز غیرکاریِ کل تیم ⇒ پیامی نیست)
    nightlyReview: process.env.CRON_NIGHTLY_REVIEW || '0 20 * * *',
    // خلاصه‌ی صبحگاهی سرپرست (D12): گزارش‌های دیرهنگام بعد از ارسال شبانه + مشاهده‌نشده‌ها؛ هر روز اجرا می‌شود و فقط روز کاریِ سرپرست می‌فرستد
    morningDigest: process.env.CRON_MORNING_DIGEST || '0 8 * * *',
    aiDigest: process.env.CRON_AI_DIGEST || '0 9 * * *',
    // بستن خودکار رکوردهای بدون خروج ثبت‌شده در پایان روز (وضعیت «ناقص»)
    autoCloseIncomplete: process.env.CRON_AUTO_CLOSE_INCOMPLETE || '59 23 * * *',
    // علامت‌گذاری روزهای تعطیل رسمی/مرخصی تأییدشده، قبل از شروع پنجره ثبت ورود (رفع گپ «غایب» فاز ۵)
    markNonWorkingDays: process.env.CRON_MARK_NON_WORKING_DAYS || '5 0 * * *',
    // بک‌آپ روزانه‌ی دیتابیس؛ پیش‌فرض ۰۲:۳۰ بامداد (خارج از ساعت کاری و بعد از Jobهای شبانه)
    dailyBackup: process.env.CRON_DAILY_BACKUP || '30 2 * * *',
    // Job ماهانه‌ی آرشیو audit (S2-6b/6c: خاموش ⇒ dry-run، روشن ⇒ انتقال واقعی)؛ پیش‌فرض روز اول هر ماه میلادی ساعت ۰۳:۰۰ (بعد از بک‌آپ، خارج از ساعت کاری)
    auditArchive: process.env.CRON_AUDIT_ARCHIVE || '0 3 1 * *',
    // نگهداری ماهانه‌ی دیتابیس (S2-7b: cleanup جدول‌های فرعی + ANALYZE/optimize + VACUUM)؛ پیش‌فرض روز دوم هر ماه میلادی ساعت ۰۴:۰۰
    // (بعد از بک‌آپ ۰۲:۳۰ و آرشیو audit ۰۳:۰۰، کم‌ترافیک‌ترین ساعت؛ VACUUM قفل نوشتن می‌گیرد)
    dbMaintenance: process.env.CRON_DB_MAINTENANCE || '0 4 2 * *',
    // یادآوری تأیید مرخصی/ماموریت: هر ساعت (دقیقه‌ی ۱۵)؛ تا وقتی leaveApprovalReminderHours صفر است فقط یادآوری ثابت ماموریت اجرا می‌شود
    leaveApprovalReminder: process.env.CRON_LEAVE_APPROVAL_REMINDER || '15 * * * *',
    // یادآوری مهلتِ ساعتیِ «تسک فوری» (E1): هر ۱۰ دقیقه؛ فقط برای تسک‌های فوریِ امروز که مهلت ساعتی دارند و هنوز پاسخ ندارند
    urgentTaskReminder: process.env.CRON_URGENT_TASK_REMINDER || '*/10 * * * *',
    // ساخت خودکار تسک واجبِ «بررسی گزارش روز قبلِ تیم» برای سرپرست‌ها (H5): هر روز ۰۰:۱۰ (بعد از markNonWorkingDays ۰۰:۰۵)؛ هفته‌ی جاری و بعد، idempotent
    teamReviewEnsure: process.env.CRON_TEAM_REVIEW_ENSURE || '10 0 * * *',
  },

  // ایجنت هوش مصنوعی پنل (فقط ادمین). کلید خالی ⇒ خاموش. baseUrl برای عبور از یک relay/پراکسی (مثلاً سرور واسط) قابل تغییر است.
  ai: {
    // anthropic = Claude API؛ openai = هر سرویس سازگار با OpenAI (Ollama محلی، Gemini، Groq، OpenRouter، ...)
    provider: enumEnv(process.env.AI_PROVIDER, ['anthropic', 'openai'], 'anthropic'),
    // AI_ALLOW_PAYROLL=false ⇒ ابزار حقوق/نرخ ساعتی غیرفعال (پیش‌فرض: فعال، فقط برای مجوز payroll.read یعنی admin). هر بار استفاده در audit ثبت می‌شود.
    // AI_DIGEST_ENABLED=true ⇒ هشدار/گزارش هوشمند قانون‌محور برای ادمین‌ها در تلگرام
    digestEnabled: String(process.env.AI_DIGEST_ENABLED || 'false').trim().toLowerCase() === 'true',
    allowPayroll: String(process.env.AI_ALLOW_PAYROLL || 'true').trim().toLowerCase() !== 'false',
    apiKey: (process.env.AI_API_KEY || process.env.ANTHROPIC_API_KEY || '').trim(),
    // anthropic: پیش‌فرض api.anthropic.com؛ openai: باید صریح تنظیم شود (مثلاً http://localhost:11434/v1)
    baseUrl: (process.env.AI_BASE_URL || (enumEnv(process.env.AI_PROVIDER, ['anthropic', 'openai'], 'anthropic') === 'anthropic' ? 'https://api.anthropic.com' : '')).trim().replace(/\/+$/, ''),
    model: (process.env.AI_MODEL || (enumEnv(process.env.AI_PROVIDER, ['anthropic', 'openai'], 'anthropic') === 'anthropic' ? 'claude-sonnet-5-5' : '')).trim(),
    maxToolRounds: positiveIntEnv(process.env.AI_MAX_TOOL_ROUNDS, 8),
    maxTokens: positiveIntEnv(process.env.AI_MAX_TOKENS, 2500),
    timeoutMs: positiveIntEnv(process.env.AI_TIMEOUT_SECONDS, 90) * 1000,
    perMinuteLimit: positiveIntEnv(process.env.AI_RATE_LIMIT_PER_MINUTE, 6),
  },

  // آرشیو audit (S2-6c): تعداد رکورد در هر تراکنشِ انتقال. مقدار کوچک‌تر ⇒ قفل نوشتن کوتاه‌تر؛ مقدار خراب/خارج از بازه ⇒ ۱۰۰۰
  auditArchive: {
    batchSize: (() => {
      const n = parseInt(process.env.AUDIT_ARCHIVE_BATCH_SIZE || '', 10);
      return Number.isInteger(n) && n >= 1 && n <= 10000 ? n : 1000;
    })(),
  },
};

module.exports = config;
