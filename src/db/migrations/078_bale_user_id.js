// migration شماره ۰۷۸ — آیدی کاربر در پیام‌رسان بله (ستون جدا از telegram_user_id).
// وقتی نسخه‌ی تلگرام و نسخه‌ی بله یک دیتابیس را به اشتراک می‌گذارند، هر کارمند یک ردیف دارد و دو آیدی جدا:
// telegram_user_id (تلگرام) و bale_user_id (بله). این migration فقط ستون اضافه می‌کند؛ برای نسخه‌ی تلگرام بی‌اثر و سازگار است.
module.exports = {
  name: '078_bale_user_id',
  up(db) {
    const has = db.prepare("PRAGMA table_info('users')").all().some((c) => c.name === 'bale_user_id');
    if (!has) db.exec('ALTER TABLE users ADD COLUMN bale_user_id TEXT');
    db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_bale_user_id ON users(bale_user_id) WHERE bale_user_id IS NOT NULL');
  },
};
