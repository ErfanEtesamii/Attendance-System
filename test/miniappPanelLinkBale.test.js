// نسخه‌ی بله: POST /api/miniapp/panel-link لینک ورود یک‌بارمصرف پنل را فقط به نشست احرازشده‌ی بله می‌دهد.
const { resetDb, cleanup } = require('./helpers/testEnv');
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');

let hasDeps = true;
try { require.resolve('express'); } catch (_) { hasDeps = false; }

describe('مینی‌اپ بله: panel-link', { skip: hasDeps ? false : 'express نصب نیست (npm install)' }, () => {
  let server, base, config, saved, session;
  before(async () => {
    resetDb();
    config = require('../src/config');
    saved = { t: config.telegramBotToken, b: config.baleBotToken };
    config.telegramBotToken = '';
    config.baleBotToken = 'x';
    const users = require('../src/repositories/usersRepository');
    users.createUser({ telegramUserId: '555', fullName: 'مدیر', role: 'admin' });
    const { createSessionToken } = require('../src/utils/session');
    session = createSessionToken({ userId: users.findByTelegramId('555').id, kind: 'bale_miniapp' }, config.adminSessionSecret, 600);
    const { createApp } = require('../src/server');
    server = createApp().listen(0);
    await new Promise((r) => server.once('listening', r));
    base = `http://127.0.0.1:${server.address().port}`;
  });
  after(() => {
    if (server) server.close();
    config.telegramBotToken = saved.t; config.baleBotToken = saved.b;
    cleanup();
  });
  const post = (headers, body = {}) => fetch(`${base}/api/miniapp/panel-link`, {
    method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body),
  });

  test('با نشست بله ⇒ لینک پنل با تاریخ مرور', async () => {
    const res = await post({ 'x-miniapp-session': session }, { reviewDate: '2026-01-02' });
    assert.equal(res.status, 200);
    const url = new URL((await res.json()).url, base);
    assert.equal(url.pathname, '/admin/');
    assert.equal(url.searchParams.get('go'), 'teamreports/2026-01-02');
    assert.ok(url.searchParams.get('t'));
  });
  test('بدون احراز ⇒ رد می‌شود', async () => {
    assert.ok((await post({})).status >= 400);
  });
});
