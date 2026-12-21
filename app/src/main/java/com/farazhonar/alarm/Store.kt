package com.farazhonar.alarm

import android.content.Context
import android.content.SharedPreferences
import org.json.JSONObject

/** ذخیره‌ی محلی: توکن، آخرین برنامه‌ی دریافتی، فعال/غیرفعال‌بودن هر نوع آلارم، آهنگ. */
object Store {
    private fun p(ctx: Context): SharedPreferences = ctx.getSharedPreferences("faraz_alarm", Context.MODE_PRIVATE)

    fun token(ctx: Context): String? = p(ctx).getString("token", null)
    fun userName(ctx: Context): String = p(ctx).getString("userName", "") ?: ""
    fun saveLogin(ctx: Context, token: String, name: String) = p(ctx).edit().putString("token", token).putString("userName", name).apply()
    fun clearLogin(ctx: Context) = p(ctx).edit().remove("token").remove("userName").remove("schedule").remove("present").apply()

    fun scheduleJson(ctx: Context): String? = p(ctx).getString("schedule", null)
    fun saveSchedule(ctx: Context, json: String) = p(ctx).edit().putString("schedule", json).putLong("scheduleAt", System.currentTimeMillis()).apply()

    // نوع‌هایی که کاربر خاموش کرده (پیش‌فرض: همه روشن)
    fun isEnabled(ctx: Context, kind: String): Boolean = !(p(ctx).getStringSet("off", emptySet()) ?: emptySet()).contains(kind)
    fun setEnabled(ctx: Context, kind: String, on: Boolean) {
        val set = (p(ctx).getStringSet("off", emptySet()) ?: emptySet()).toMutableSet()
        if (on) set.remove(kind) else set.add(kind)
        p(ctx).edit().putStringSet("off", set).apply()
    }

    // آهنگ هر نوع آلارم جدا؛ اگر برای آن نوع انتخاب نشده باشد آهنگ عمومی، و در نهایت آهنگ پیش‌فرض گوشی
    fun ringtone(ctx: Context): String? = p(ctx).getString("ringtone", null)
    fun setRingtone(ctx: Context, uri: String?) = p(ctx).edit().putString("ringtone", uri).apply()
    fun ringtoneFor(ctx: Context, kind: String): String? = p(ctx).getString("ringtone_$kind", null) ?: ringtone(ctx)
    fun rawRingtoneFor(ctx: Context, kind: String): String? = p(ctx).getString("ringtone_$kind", null)
    fun setRingtoneFor(ctx: Context, kind: String, uri: String?) = p(ctx).edit().putString("ringtone_$kind", uri).apply()

    // آهنگ پیش‌فرضِ ثابت (یک‌بار از آهنگ‌های آلارم گوشی انتخاب می‌شود)
    fun defaultTone(ctx: Context): String? = p(ctx).getString("defaultTone", null)
    fun saveDefaultTone(ctx: Context, uri: String) = p(ctx).edit().putString("defaultTone", uri).apply()

    fun dark(ctx: Context): Boolean = p(ctx).getBoolean("dark", false)
    fun setDark(ctx: Context, v: Boolean) = p(ctx).edit().putBoolean("dark", v).apply()

    // اطلاعات کاربر که سرور همراه برنامه می‌دهد (دسترسی زنگ فوری، داشتن عکس)
    private fun userObj(ctx: Context): JSONObject? = try { JSONObject(scheduleJson(ctx) ?: "{}").optJSONObject("user") } catch (e: Exception) { null }
    fun canRing(ctx: Context): Boolean = userObj(ctx)?.optBoolean("canRing", false) ?: false
    fun isOwner(ctx: Context): Boolean = userObj(ctx)?.optBoolean("isOwner", false) ?: false
    fun hasAvatar(ctx: Context): Boolean = userObj(ctx)?.optBoolean("hasAvatar", false) ?: false

    // دریافت زنگ فوری مدیر (سرویس همیشه‌روشن)
    fun liveOn(ctx: Context): Boolean = p(ctx).getBoolean("liveOn", true)
    fun setLiveOn(ctx: Context, v: Boolean) = p(ctx).edit().putBoolean("liveOn", v).apply()
    fun ringLast(ctx: Context): Long = p(ctx).getLong("ringLast", -1L)
    fun setRingLast(ctx: Context, v: Long) = p(ctx).edit().putLong("ringLast", v).apply()

    // آخرین خطای کرش (برای نمایش در اجرای بعدی و گزارش به توسعه‌دهنده)
    fun crash(ctx: Context): String? = p(ctx).getString("crash", null)
    fun saveCrash(ctx: Context, text: String?) { p(ctx).edit().putString("crash", text).commit() }

    // اعلان پیش‌آلارم: چند دقیقه قبل (۰ = خاموش)
    fun preMinutes(ctx: Context): Int = p(ctx).getInt("preMinutes", 2)
    fun setPreMinutes(ctx: Context, m: Int) = p(ctx).edit().putInt("preMinutes", m).apply()

    // «امروز نه»: تاریخ (به وقت تهران) که آلارم‌هایش بی‌صدا می‌شود
    fun skipDate(ctx: Context): String? = p(ctx).getString("skipDate", null)
    fun setSkipDate(ctx: Context, d: String?) = p(ctx).edit().putString("skipDate", d).apply()

    // آخرین وضعیت حضورِ دریافت‌شده؛ اگر لحظه‌ی آلارم اینترنت نبود از همین استفاده می‌شود
    fun lastPresence(ctx: Context): Boolean = p(ctx).getBoolean("present", false)
    fun saveLastPresence(ctx: Context, v: Boolean) = p(ctx).edit().putBoolean("present", v).putLong("presentAt", System.currentTimeMillis()).apply()
    fun lastPresenceAt(ctx: Context): Long = p(ctx).getLong("presentAt", 0L)

    fun scheduledCodes(ctx: Context): Set<String> = p(ctx).getStringSet("codes", emptySet()) ?: emptySet()
    fun saveScheduledCodes(ctx: Context, codes: Set<String>) = p(ctx).edit().putStringSet("codes", codes).apply()
}
