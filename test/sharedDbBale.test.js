// دیتابیس مشترک با تلگرام: آیدی بله در bale_user_id، telegram_user_id دست‌نخورده؛ اتصال با کد پرسنلی.
const { resetDb, cleanup } = require('./helpers/testEnv');
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');

describe('دیتابیس مشترک با تلگرام (نسخه‌ی بله)', () => {
  let config, users, db, handleLinkAttempt, sent, bot;
  before(() => {
    resetDb();
    config = require('../src/config');
    config.shareDbWithTelegram = true;
    users = require('../src/repositories/usersRepository');
    db = require('../src/db/connection').getDb();
    ({ handleLinkAttempt } = require('../src/bot/linkAccount'));
    sent = [];
    bot = { sendMessage: async (id, text) => { sent.push({ id, text }); } };
    // کارمندِ ساخته‌شده توسط نسخه‌ی تلگرام: فقط telegram_user_id دارد
    db.prepare("INSERT INTO users (telegram_user_id, full_name, personnel_code, role) VALUES ('900', 'علی', '1234', 'employee')").run();
  });
  after(() => { config.shareDbWithTelegram = false; cleanup(); });

  const msg = (text, id = 7001) => ({ text, from: { id }, chat: { id, type: 'private' } });
  const raw = (code) => db.prepare('SELECT telegram_user_id t, bale_user_id b FROM users WHERE personnel_code = ?').get(code);

  test('ستون bale_user_id وجود دارد و کاربر تلگرامی با آیدی بله پیدا نمی‌شود', () => {
    assert.equal(users.findByTelegramId('900'), undefined);
    assert.equal(users.findByTelegramId('7001'), undefined);
  });
  test('کد پرسنلی اشتباه ⇒ رد؛ فارسی‌نویسی ارقام ⇒ وصل می‌شود و آیدی تلگرام دست‌نخورده می‌ماند', async () => {
    assert.equal(await handleLinkAttempt(bot, msg('9999')), true);
    assert.match(sent.at(-1).text, /پیدا نشد/);
    assert.equal(await handleLinkAttempt(bot, msg('۱۲۳۴')), true);
    assert.match(sent.at(-1).text, /وصل شد/);
    assert.deepEqual(raw('1234'), { t: '900', b: '7001' });
    const u = users.findByTelegramId('7001');
    assert.equal(u.full_name, 'علی');
    assert.equal(u.telegram_user_id, '7001', 'در پروسه‌ی بله، telegram_user_id همان آیدی بله است');
  });
  test('کد قبلاً وصل‌شده را حساب دیگری نمی‌تواند بردارد', async () => {
    assert.equal(await handleLinkAttempt(bot, msg('1234', 7002)), true);
    assert.match(sent.at(-1).text, /قبلاً/);
    assert.equal(raw('1234').b, '7001');
  });
  test('کاربر وصل‌شده ⇒ پیام برای اتصال مصرف نمی‌شود؛ گروه نادیده گرفته می‌شود', async () => {
    assert.equal(await handleLinkAttempt(bot, msg('1234', 7001)), false);
    assert.equal(await handleLinkAttempt(bot, { text: '1234', from: { id: 5 }, chat: { id: -1, type: 'group' } }), false);
  });
  test('۵ تلاش ناموفق ⇒ مسدودی موقت', async () => {
    for (let i = 0; i < 5; i += 1) await handleLinkAttempt(bot, msg('0000', 7003));
    await handleLinkAttempt(bot, msg('1234', 7003));
    assert.match(sent.at(-1).text, /تلاش‌های ناموفق/);
  });
  test('ایجاد کاربر در حالت اشتراک ⇒ آیدی در bale_user_id', () => {
    users.createUser({ telegramUserId: '8100', fullName: 'نو', personnelCode: '55', role: 'employee' });
    assert.deepEqual(raw('55'), { t: null, b: '8100' });
    users.updateUser(users.findByTelegramId('8100').id, { telegram_user_id: '8200' });
    assert.deepEqual(raw('55'), { t: null, b: '8200' });
  });
  test('Jobهای نگهداری در حالت اشتراک به‌طور پیش‌فرض خاموش‌اند', () => {
    const run = (env) => require('child_process').execFileSync(process.execPath, ['-e', "console.log(require('./src/config').runMaintenanceJobs)"], { env: { ...process.env, SHARE_DB_WITH_TELEGRAM: '', RUN_MAINTENANCE_JOBS: '', ...env }, encoding: 'utf8' }).trim();
    assert.equal(run({ SHARE_DB_WITH_TELEGRAM: 'true' }), 'false');
    assert.equal(run({}), 'true');
    assert.equal(run({ SHARE_DB_WITH_TELEGRAM: 'true', RUN_MAINTENANCE_JOBS: 'true' }), 'true');
  });
});
