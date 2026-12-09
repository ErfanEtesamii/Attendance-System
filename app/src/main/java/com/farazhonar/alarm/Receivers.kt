package com.farazhonar.alarm

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** کار پس‌زمینه‌ی گیرنده: هر خطایی گرفته می‌شود (وگرنه کل برنامه بسته می‌شود) و pending.finish() همیشه صدا زده می‌شود. */
private inline fun BroadcastReceiver.runAsync(crossinline block: () -> Unit) {
    val pending = goAsync()
    Thread {
        try { block() }
        catch (t: Throwable) { android.util.Log.e("FarazAlarm", "receiver failed", t) }
        finally { pending.finish() }
    }.start()
}

/**
 * بررسی حضور در لحظه‌ی آلارم، با سقف ۳٫۵ ثانیه: اینترنت ضعیف/DNS کند آلارم را ۶ تا ۱۲ ثانیه عقب نیندازد.
 * جوابی نیامد ⇒ همان وضعیت تازه‌ی ذخیره‌شده (کمتر از ۲۰ دقیقه)؛ درخواست در پس‌زمینه تمام می‌شود و وضعیت را به‌روز می‌کند.
 */
private fun checkQuick(app: Context): Boolean {
    val ex = java.util.concurrent.Executors.newSingleThreadExecutor()
    return try {
        ex.submit<Boolean> { Presence.check(app) }.get(3500, java.util.concurrent.TimeUnit.MILLISECONDS)
    } catch (e: Exception) {
        Presence.cached(app)
    } finally {
        ex.shutdown()
    }
}

/** لحظه‌ی آلارم: فقط اگر کاربر همین الان «در شرکت» است، آلارم پخش می‌شود. */
class AlarmReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val app = context.applicationContext
        val title = intent.getStringExtra("title") ?: "آلارم"
        val body = intent.getStringExtra("body") ?: ""
        runAsync {
            try {
                // آفلاین: فقط وضعیت کمتر از ۲۰ دقیقه‌ای قبول است (Presence.FRESH_MS)
                val present = checkQuick(app)
                if (present) {
                    if (intent.getBooleanExtra("pre", false)) {
                        notifyPre(app, title, intent.getStringExtra("time") ?: "", Store.preMinutes(app))
                    } else {
                        AlarmService.ring(app, title, body, intent.getStringExtra("kind") ?: "")
                    }
                }
            } finally {
                Scheduler.rescheduleAll(app) // آلارم بعدی
            }
        }
    }
}

/** اعلان بی‌صدای کوتاه «چند دقیقه دیگر …» قبل از خودِ آلارم. */
private fun notifyPre(ctx: Context, title: String, time: String, minutes: Int) {
    val nm = ctx.getSystemService(android.app.NotificationManager::class.java)
    if (nm.getNotificationChannel("faraz_pre") == null) {
        nm.createNotificationChannel(android.app.NotificationChannel("faraz_pre", "پیش‌آگاهی آلارم", android.app.NotificationManager.IMPORTANCE_DEFAULT))
    }
    val open = android.app.PendingIntent.getActivity(ctx, 3, Intent(ctx, MainActivity::class.java), android.app.PendingIntent.FLAG_IMMUTABLE)
    val n = android.app.Notification.Builder(ctx, "faraz_pre")
        .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
        .setContentTitle("$minutes دقیقه دیگر: $title".fa())
        .setContentText("ساعت ${time.fa()}")
        .setContentIntent(open).setAutoCancel(true).setTimeoutAfter(minutes * 60_000L)
        .build()
    nm.notify(42, n)
}

class RefreshReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val app = context.applicationContext
        runAsync {
            Scheduler.refresh(app)
            Presence.apply(app, Presence.check(app)) // زنجیره‌ی بررسی حضور اگر قطع شده بود دوباره راه می‌افتد
        }
    }
}

/** بررسی سبک و دوره‌ای حضور (روز هر ۱۰ دقیقه، شب هر ساعت): سرویس زنگ فوری را روشن/خاموش می‌کند. */
class PresenceReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val app = context.applicationContext
        runAsync {
            try { Presence.apply(app, Presence.check(app)) }
            finally { Presence.scheduleNext(app) } // زنجیره هرگز قطع نشود
        }
    }
}

/** بعد از روشن‌شدن گوشی یا به‌روزرسانی اپ: آلارم‌ها و بررسی حضور دوباره تنظیم می‌شوند (سرویس فقط اگر حاضر باشد). */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val app = context.applicationContext
        runAsync {
            Scheduler.rescheduleAll(app)
            Scheduler.refresh(app)
            Presence.apply(app, Presence.check(app))
        }
    }
}
