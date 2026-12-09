package com.farazhonar.alarm

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import java.time.Instant
import java.time.ZoneId

/**
 * «حاضر بودن» = سرور می‌گوید ورود ثبت شده و خروج نه (GET /api/app/presence).
 * آلارم و زنگ فوری فقط وقتی کاربر حاضر است می‌خورد. وضعیت ذخیره‌شده‌ی قدیمی‌تر از ۲۰ دقیقه «حاضر نیست» حساب می‌شود؛
 * پس قطع اینترنت هیچ‌وقت با وضعیت کهنه آلارم را به صدا درنمی‌آورد.
 */
object Presence {
    const val FRESH_MS = 20 * 60_000L
    const val DAY_INTERVAL_MS = 10 * 60_000L
    const val NIGHT_INTERVAL_MS = 60 * 60_000L
    const val DAY_START_HOUR = 6
    const val DAY_END_HOUR = 22
    private const val CHECK_CODE = 7002

    // ---------------------------------------------------------------- منطق خالص (بدون اندروید؛ تست واحد دارد)

    /** وضعیت ذخیره‌شده هنوز معتبر است؟ (ساعتِ عقب‌کشیده‌شده یا زمان صفر ⇒ معتبر نیست) */
    fun isFresh(savedAt: Long, now: Long): Boolean = savedAt > 0 && now >= savedAt && now - savedAt <= FRESH_MS

    fun cachedPresent(cached: Boolean, savedAt: Long, now: Long): Boolean = cached && isFresh(savedAt, now)

    /**
     * آیا آلارم/زنگ باید بخورد؟
     * @param server پاسخ سرور؛ null یعنی پاسخی نیامد (آفلاین یا خطای سرور) ⇒ فقط وضعیت تازه‌ی ذخیره‌شده قبول است.
     */
    fun shouldRing(loggedIn: Boolean, server: Boolean?, cached: Boolean, savedAt: Long, now: Long): Boolean =
        loggedIn && (server ?: cachedPresent(cached, savedAt, now))

    /** زمان بررسی بعدی: روز هر ۱۰ دقیقه، شب هر ساعت (ولی نه دیرتر از شروع روز). */
    fun nextCheckAt(now: Long, zone: ZoneId = Scheduler.ZONE): Long {
        val t = Instant.ofEpochMilli(now).atZone(zone)
        if (t.hour in DAY_START_HOUR until DAY_END_HOUR) return now + DAY_INTERVAL_MS
        var dayStart = t.toLocalDate().atTime(DAY_START_HOUR, 0).atZone(zone)
        if (!dayStart.isAfter(t)) dayStart = dayStart.plusDays(1)
        return minOf(now + NIGHT_INTERVAL_MS, dayStart.toInstant().toEpochMilli())
    }

    // ---------------------------------------------------------------- وابسته به اندروید

    /** فقط از روی وضعیت ذخیره‌شده (بدون شبکه؛ روی ترد اصلی هم امن است). */
    fun cached(ctx: Context): Boolean =
        Store.token(ctx) != null && cachedPresent(Store.lastPresence(ctx), Store.lastPresenceAt(ctx), System.currentTimeMillis())

    /** از سرور می‌پرسد و ذخیره می‌کند؛ پاسخ نیامد ⇒ وضعیت تازه‌ی ذخیره‌شده. روی ترد پس‌زمینه صدا زده شود. */
    fun check(ctx: Context): Boolean {
        val token = Store.token(ctx) ?: return false
        val server: Boolean? = try {
            val j = Api.presence(token)
            if (!j.has("present")) null // پاسخ ناقص ⇒ نامعلوم (نه «غایب»)
            else j.optBoolean("present", false).also { Store.saveLastPresence(ctx, it) }
        } catch (e: ApiException) {
            if (e.status == 401) { Store.saveLastPresence(ctx, false); false } else null
        } catch (e: Exception) { null }
        return shouldRing(true, server, Store.lastPresence(ctx), Store.lastPresenceAt(ctx), System.currentTimeMillis())
    }

    /** نتیجه‌ی بررسی حضور را اعمال می‌کند: سرویس زنگ فوری فقط هنگام حضور، و زمان‌بندی بررسی بعدی. */
    fun apply(ctx: Context, present: Boolean) {
        if (present) LiveService.start(ctx) else LiveService.stop(ctx)
        scheduleNext(ctx)
    }

    private fun pi(ctx: Context): PendingIntent =
        PendingIntent.getBroadcast(ctx, CHECK_CODE, Intent(ctx, PresenceReceiver::class.java), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

    fun scheduleNext(ctx: Context) {
        val am = ctx.getSystemService(AlarmManager::class.java)
        if (Store.token(ctx) == null) { am.cancel(pi(ctx)); return }
        val at = nextCheckAt(System.currentTimeMillis())
        try {
            // دقیق: از اندروید ۱۲ فقط گیرنده‌ی آلارم دقیق اجازه دارد سرویس پیش‌زمینه را از پس‌زمینه شروع کند
            if (Scheduler.canExact(ctx)) am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi(ctx))
            else am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi(ctx))
        } catch (e: SecurityException) {
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi(ctx))
        }
    }

    /** خروج از حساب: بررسی دوره‌ای و سرویس متوقف شود. */
    fun cancel(ctx: Context) {
        try { ctx.getSystemService(AlarmManager::class.java).cancel(pi(ctx)) } catch (e: Exception) { }
        LiveService.stop(ctx)
    }
}
