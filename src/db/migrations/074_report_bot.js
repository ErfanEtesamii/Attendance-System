// بات «گزارش روزانه»: مالک/ادمین‌هایی که بات را /start کرده‌اند + شناسه‌ی پیام هر رکورد برای هر گیرنده (برای ویرایش بعد از خروج).
module.exports = {
  name: '074_report_bot',
  up(db) {
    db.exec(`CREATE TABLE IF NOT EXISTS report_bot_chats (
      telegram_id TEXT PRIMARY KEY,
      user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      started_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS report_bot_messages (
      record_id INTEGER NOT NULL,
      chat_id TEXT NOT NULL,
      message_id INTEGER NOT NULL,
      last_text TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (record_id, chat_id)
    );`);
  },
};
