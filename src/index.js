// نقطه ورود اصلی فرآیند (از فاز ۳ به بعد): هم API بک‌اند (فاز ۱/۲) و هم بات تلگرام (فاز ۳)
// را در یک پروسه واحد بالا می‌آورد تا با NSSM به‌عنوان یک Windows Service ساده اجرا شود.
// اگر فقط API لازم است (بدون بات)، می‌توانید مستقیماً src/server.js را اجرا کنید.

const { start: startApiServer } = require('./server');
const { startBot, stopBot } = require('./bot');
const config = require('./config');
const logger = require('./utils/logger');
const { shutdown: shutdownLifecycle } = require('./utils/lifecycle');

function main() {
  const server = startApiServer({ manageSignals: false });
  let bot = null;

  if (!config.telegramBotToken) {
    logger.warn(
      '[main] TELEGRAM_BOT_TOKEN تنظیم نشده؛ بات تلگرام راه‌اندازی نشد (فقط API در حال اجراست).'
    );
  } else {
    bot = startBot();
  }
  let reportBot = null;
  try { reportBot = require('./services/dailyReportBotService'); reportBot.start(); } catch (err) { logger.warn(`[main] بات گزارش روزانه راه‌اندازی نشد: ${err.message}`); }
  let closing = false;
  const shutdown = async () => {
    if (closing) return;
    closing = true;
    logger.info('application_shutdown_started');
    await shutdownLifecycle({ server, stopBot: async () => { await stopBot(bot); if (reportBot) await reportBot.stop(); } });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  // خطای async کنترل‌نشده (مثلاً قطعی تلگرام داخل یک هندلر بات) نباید کل سرویس را بکُشد و ثبت حضور را قطع کند.
  // (قبلاً این هندلرها فقط در server.js و فقط با manageSignals=true بودند؛ این‌جا manageSignals=false است.)
  process.on('unhandledRejection', (err) => {
    logger.error('unhandled_rejection', { error: err && err.message ? err.message : String(err) });
  });
  // خطای همگامِ کنترل‌نشده: وضعیت پروسه قابل‌اعتماد نیست ⇒ ثبت لاگ و خاموشی مرتب؛ NSSM دوباره بالا می‌آورد.
  process.on('uncaughtException', (err) => {
    logger.error('uncaught_exception', { error: err && err.message ? err.message : String(err) });
    shutdown().finally(() => process.exit(1));
  });
  return { server, bot };
}

main();
