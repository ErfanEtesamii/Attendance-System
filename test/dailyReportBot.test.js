const { resetDb, cleanup } = require('./helpers/testEnv');
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const F = require('./helpers/factories');

describe('بات گزارش روزانه', () => {
  let svc; let att; let owner; let emp; let sent; let edited; let db;
  const fakeBot = {
    sendMessage: async (chat, text) => { sent.push({ chat, text }); return { message_id: 100 + sent.length }; },
    editMessageText: async (text, o) => { edited.push({ text, ...o }); },
  };
  before(() => {
    resetDb();
    process.env.REPORT_BOT_TOKEN = 'x'; require('../src/config').reportBotToken = 'x';
    svc = require('../src/services/dailyReportBotService'); att = require('../src/repositories/attendanceRepository');
    db = require('../src/db/connection').getDb();
    owner = F.makeUser({ role: 'owner' }); emp = F.makeUser({ role: 'employee', name: 'علی جمالی' });
    svc._setBot(fakeBot);
  });
  after(cleanup);

  test('قالب پیام مطابق نمونه', () => {
    const t = svc.buildText({ header: 'هوالرزاق', city: 'اصفهان', recordDate: '2026-10-21', fullName: 'علی جمالی', segments: [{ from: '8:30', to: '' }], useful: '' });
    assert.match(t, /^هوالرزاق\n#گزارش_روزانه\nتاریخ:1405\/07\/29\nروز:چهارشنبه\nمکان: اصفهان\nاز ساعت:8:30\nتا ساعت:\n\nاز ساعت:\nتا ساعت:\nمفید:\n\n#جمالی$/);
  });

  test('ورود ⇒ ارسال به مالک؛ خروج ⇒ ویرایش همان پیام؛ کارمند گیرنده نیست', async () => {
    sent = []; edited = [];
    db.prepare('INSERT INTO report_bot_chats (telegram_id, user_id) VALUES (?, ?)').run(owner.telegram_user_id, owner.id);
    db.prepare('INSERT INTO report_bot_chats (telegram_id, user_id) VALUES (?, ?)').run(emp.telegram_user_id, emp.id);
    const rec = att.recordCheckIn(emp.id, '1.1.1.1', {});
    await svc.sync(emp.id);
    assert.equal(sent.length, 1);
    assert.equal(String(sent[0].chat), String(owner.telegram_user_id));
    att.closeLastSegment(rec.id, '1.1.1.1', {});
    await svc.sync(emp.id);
    assert.equal(sent.length, 1, 'پیام جدید نباید برود');
    assert.equal(edited.length, 1);
    assert.match(edited[0].text, /تا ساعت:\d+:\d\d/);
  });
});
