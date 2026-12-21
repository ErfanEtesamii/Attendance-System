package com.farazhonar.alarm

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import org.json.JSONObject
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime
import java.time.ZoneId

data class AlarmItem(val date: String, val time: String, val kind: String, val title: String, val body: String, val id: String = "") {
    val epochMs: Long get() = LocalDateTime.of(LocalDate.parse(date), LocalTime.parse(time)).atZone(Scheduler.ZONE).toInstant().toEpochMilli()
    val code: Int get() = "$date|$kind|$id|$time".hashCode()
    val preCode: Int get() = "pre|$date|$kind|$id|$time".hashCode()
}

object Scheduler {
    val ZONE: ZoneId = ZoneId.of("Asia/Tehran")
    private const val REFRESH_CODE = 7001

    /** برنامه‌ی سرور ⇒ فهرست آلارم‌ها. JSON خراب یا رویداد ناقص (بی‌تاریخ، ساعت نامعتبر) نادیده گرفته می‌شود و هرگز خطا نمی‌دهد. */
    fun parse(json: String?): List<AlarmItem> {
        if (json.isNullOrBlank()) return emptyList()
        val root = try { JSONObject(json) } catch (e: Exception) { return emptyList() }
        val days = root.optJSONArray("days") ?: return emptyList()
        val out = mutableListOf<Pair<Long, AlarmItem>>()
        for (i in 0 until days.length()) {
            val d = days.optJSONObject(i) ?: continue
            val date = d.optString("date", "")
            val events = d.optJSONArray("events") ?: continue
            for (j in 0 until events.length()) {
                val e = events.optJSONObject(j) ?: continue
                val time = e.optString("time", "")
                val kind = e.optString("kind", "")
                if (date.isBlank() || time.isBlank() || kind.isBlank()) continue
                val item = AlarmItem(date, time, kind, e.optString("title"), e.optString("body"), e.optString("id"))
                val at = try { item.epochMs } catch (ex: Exception) { continue } // تاریخ/ساعت نامعتبر
                out.add(at to item)
            }
        }
        return out.sortedBy { it.first }.map { it.second }
    }

    /**
     * پاسخ سرور قابل استفاده است؟ باید آرایه‌ی days داشته باشد؛ اگر سرور رویدادی فرستاده، دست‌کم یکی معتبر باشد.
     * برنامه‌ی کاملاً خالی (مثلاً تعطیل) معتبر است تا آلارم‌های لغوشده پاک شوند.
     */
    fun isUsableSchedule(json: String?): Boolean {
        if (json.isNullOrBlank()) return false
        val days = try { JSONObject(json).optJSONArray("days") } catch (e: Exception) { null } ?: return false
        var sentEvents = false
        for (i in 0 until days.length()) {
            val events = days.optJSONObject(i)?.optJSONArray("events")
            if (events != null && events.length() > 0) { sentEvents = true; break }
        }
        return !sentEvents || parse(json).isNotEmpty()
    }

    private fun pi(ctx: Context, code: Int, item: AlarmItem?, pre: Boolean = false): PendingIntent {
        val intent = Intent(ctx, AlarmReceiver::class.java)
        if (item != null) intent.putExtra("title", item.title).putExtra("body", item.body).putExtra("kind", item.kind).putExtra("pre", pre).putExtra("time", item.time)
        return PendingIntent.getBroadcast(ctx, code, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    }

    /** آلارم‌های آینده‌ی روشن را از روی آخرین برنامه‌ی ذخیره‌شده تنظیم می‌کند (setAlarmClock: دقیق و بدون مجوز ویژه). */
    fun rescheduleAll(ctx: Context) {
        val am = ctx.getSystemService(AlarmManager::class.java)
        for (c in Store.scheduledCodes(ctx)) am.cancel(pi(ctx, c.toInt(), null))
        for (c in Store.scheduledCodes(ctx)) am.cancel(pi(ctx, c.toInt(), null, true))
        val now = System.currentTimeMillis()
        val pre = Store.preMinutes(ctx)
        val codes = mutableSetOf<String>()
        for (item in parse(Store.scheduleJson(ctx))) {
            if (!isActive(ctx, item) || item.epochMs <= now) continue
            val show = PendingIntent.getActivity(ctx, 0, Intent(ctx, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
            val mainPi = pi(ctx, item.code, item)
            try {
                am.setAlarmClock(AlarmManager.AlarmClockInfo(item.epochMs, show), mainPi)
            } catch (e: SecurityException) {
                // مجوز آلارم دقیق داده نشده: تقریبی تنظیم می‌شود (ممکن است کمی دیرتر بخورد)
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, item.epochMs, mainPi)
            }
            codes.add(item.code.toString())
            val preAt = item.epochMs - pre * 60_000L
            if (pre > 0 && preAt > now) {
                val pp = pi(ctx, item.preCode, item, true)
                try {
                    // از اندروید ۱۲ زمان‌بندی دقیق بدون مجوز ممکن است SecurityException بدهد؛ در آن حالت تقریبی (چند دقیقه‌ای دیرتر) تنظیم می‌شود
                    if (Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms()) am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, preAt, pp)
                    else am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, preAt, pp)
                } catch (e: SecurityException) {
                    am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, preAt, pp)
                }
                codes.add(item.preCode.toString())
            }
        }
        Store.saveScheduledCodes(ctx, codes)
        scheduleRefresh(ctx)
        try { AlarmWidget.updateAll(ctx) } catch (e: Exception) { /* ویجت اختیاری است */ }
    }

    /** «چند دقیقه بعد»: همان آلارم یک بار دیگر می‌خورد. */
    fun snooze(ctx: Context, title: String, body: String, minutes: Int) {
        val am = ctx.getSystemService(AlarmManager::class.java)
        val at = System.currentTimeMillis() + minutes * 60_000L
        val pi = PendingIntent.getBroadcast(ctx, 9001, Intent(ctx, AlarmReceiver::class.java).putExtra("title", title).putExtra("body", body).putExtra("kind", "snooze"), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val show = PendingIntent.getActivity(ctx, 0, Intent(ctx, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        try { am.setAlarmClock(AlarmManager.AlarmClockInfo(at, show), pi) }
        catch (e: SecurityException) { am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi) }
    }

    /** آیا آلارم دقیق مجاز است؟ (در اندروید ۱۲+ ممکن است کاربر باید از تنظیمات اجازه بدهد) */
    fun canExact(ctx: Context): Boolean =
        Build.VERSION.SDK_INT < 31 || ctx.getSystemService(AlarmManager::class.java).canScheduleExactAlarms()

    private fun today(): String = LocalDate.now(ZONE).toString()

    /** آیا این آلارم باید بخورد؟ (سوئیچ نوع روشن و «امروز نه» برای آن روز فعال نباشد) */
    fun isActive(ctx: Context, item: AlarmItem): Boolean =
        Store.isEnabled(ctx, item.kind) && Store.skipDate(ctx) != item.date

    fun skippedToday(ctx: Context): Boolean = Store.skipDate(ctx) == today()

    fun setSkipToday(ctx: Context, skip: Boolean) {
        Store.setSkipDate(ctx, if (skip) today() else null)
        rescheduleAll(ctx)
    }

    /** به‌روزرسانی برنامه از سرور: حدود هر ۶ ساعت (دقیق نیست؛ برای صرفه‌جویی باتری). */
    fun scheduleRefresh(ctx: Context) {
        val am = ctx.getSystemService(AlarmManager::class.java)
        val pi = PendingIntent.getBroadcast(ctx, REFRESH_CODE, Intent(ctx, RefreshReceiver::class.java), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        // خارج از حساب: هیچ آلارمی (حتی به‌روزرسانی) نماند
        if (Store.token(ctx) == null) { am.cancel(pi); return }
        am.set(AlarmManager.RTC, System.currentTimeMillis() + 6 * 60 * 60 * 1000L, pi)
    }

    fun next(ctx: Context): AlarmItem? {
        val now = System.currentTimeMillis()
        return parse(Store.scheduleJson(ctx)).firstOrNull { isActive(ctx, it) && it.epochMs > now }
    }

    /** دریافت برنامه‌ی تازه و تنظیم دوباره (روی ترد پس‌زمینه). */
    fun refresh(ctx: Context): Boolean {
        val token = Store.token(ctx) ?: return false
        return try {
            val fresh = Api.schedule(token).toString()
            val ok = isUsableSchedule(fresh)
            // پاسخ ۲۰۰ ولی JSON خراب/بی‌برنامه: آخرین برنامه‌ی سالم حفظ می‌شود
            if (ok) Store.saveSchedule(ctx, fresh)
            rescheduleAll(ctx)
            ok
        } catch (e: ApiException) {
            if (e.status == 401) Store.clearLogin(ctx)
            false
        } catch (ignored: Exception) {
            try { rescheduleAll(ctx) } catch (e: Exception) { /* آفلاین: با آخرین برنامه‌ی ذخیره‌شده ادامه بده؛ خطا نباید برنامه را ببندد */ }
            false
        }
    }
}
