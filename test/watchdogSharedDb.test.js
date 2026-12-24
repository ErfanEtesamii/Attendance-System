// دو watchdog (تلگرام و بله) روی یک دیتابیس نباید وضعیت هشدار هم را ریست کنند؛ و بک‌آپ جاافتاده جبران شود.
const { resetDb, cleanup, tmpDir } = require('./helpers/testEnv');
const path = require('path');
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const config = require('../src/config');
const { runWatchdog } = require('../src/bot/scheduler/watchdog');
const { catchUpBackup } = require('../src/bot/scheduler/backup');
const { makeUser } = require('./helpers/factories');

before(() => resetDb());
after(() => cleanup());

const report = (stale) => () => ({
  status: 'x',
  checks: {
    db: { ok: true }, bot: { applicable: false }, disk: { applicable: false }, jobs: { failing: [] },
    backup: stale ? { applicable: true, ok: false, stale: true, lastBackupAt: 'x', ageHours: 42, maxAgeHours: 36 } : { applicable: false, ok: true },
  },
});

test('نسخه‌ی بله هشدار تلگرام را ریست نمی‌کند', async () => {
  makeUser({ role: 'admin' });
  const telegram = [];
  const bale = [];
  const botOf = (list) => ({ sendMessage: async (_, text) => list.push(text) });
  const start = Date.now();
  try {
    for (let i = 0; i < 4; i += 1) {
      const now = start + i * 300000;
      config.monitor.alertKeyPrefix = '';
      await runWatchdog({ bot: botOf(telegram), now, collect: report(true) });
      config.monitor.alertKeyPrefix = 'bale:';
      await runWatchdog({ bot: botOf(bale), now: now + 100, collect: report(false) });
    }
  } finally {
    config.monitor.alertKeyPrefix = '';
  }
  assert.equal(telegram.length, 1);
  assert.equal(bale.length, 0);
});

test('بک‌آپ جاافتاده جبران می‌شود، حداکثر ساعتی یک‌بار', async () => {
  const saved = { dir: config.monitor.backupDir, check: config.monitor.backupCheck };
  config.monitor.backupDir = path.join(tmpDir, 'empty-backups');
  config.monitor.backupCheck = true;
  let runs = 0;
  const run = async () => { runs += 1; };
  try {
    const now = Date.now();
    assert.equal(await catchUpBackup({ now, run }), true);
    assert.equal(await catchUpBackup({ now: now + 300000, run }), false);
    assert.equal(await catchUpBackup({ now: now + 3600000, run }), true);
    config.monitor.backupCheck = false;
    assert.equal(await catchUpBackup({ now: now + 7200000, run }), false);
  } finally {
    config.monitor.backupDir = saved.dir;
    config.monitor.backupCheck = saved.check;
  }
  assert.equal(runs, 2);
});
