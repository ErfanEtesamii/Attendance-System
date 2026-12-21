package com.farazhonar.alarm

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.content.ContextCompat

/**
 * گوش‌به‌زنگِ «زنگ فوری» مدیر: یک اتصال long-poll به سرور (بدون سرویس‌های گوگل).
 * فقط وقتی کاربر وارد شده، گزینه‌ی دریافت روشن است و **در شرکت حاضر است** اجرا می‌شود؛
 * بعد از خروج از شرکت خودش متوقف می‌شود و اعلانش برداشته می‌شود. (روشن/خاموش‌کردنش با PresenceReceiver است.)
 */
class LiveService : Service() {
    private val lock = Any()
    private var worker: Thread? = null
    @Volatile private var destroyed = false

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        // startForeground باید حتماً (حتی اگر بلافاصله متوقف شویم) صدا زده شود، وگرنه اندروید برنامه را می‌بندد
        try { startForegroundCompat(buildNotification()) } catch (e: Exception) {
            android.util.Log.w("FarazAlarm", "LiveService could not go foreground", e)
            stopNow(); return START_NOT_STICKY
        }
        if (Store.token(this) == null || !Store.liveOn(this) || !Presence.cached(this)) {
            stopNow(); return START_NOT_STICKY
        }
        synchronized(lock) {
            if (worker?.isAlive != true) worker = Thread({ loop() }, "faraz-live").also { it.isDaemon = true; it.start() }
        }
        // اگر سیستم سرویس را کشت، خودکار برنگردد: بررسی بعدی حضور (حداکثر ۱۰ دقیقه) دوباره روشنش می‌کند
        return START_NOT_STICKY
    }

    /** این ترد هنوز کارگرِ فعالِ همین سرویس است؟ (بعد از stop یا شروع دوباره، ترد قدیمی هیچ کاری نکند) */
    private fun alive(me: Thread): Boolean = !destroyed && synchronized(lock) { worker === me }

    private fun loop() {
        val me = Thread.currentThread()
        var since = Store.ringLast(this)
        try {
            while (alive(me)) {
                val token = Store.token(this)
                if (token == null || !Store.liveOn(this)) break
                // وضعیت حضور کهنه شده (PresenceReceiver دیر اجرا شده): دوباره بپرس؛ حاضر نیست ⇒ پایان
                if (!Presence.cached(this) && !Presence.check(this)) break
                try {
                    val t0 = System.currentTimeMillis()
                    val j = Api.rings(token, since, 25)
                    if (!alive(me)) break // در حین long-poll متوقف شدیم: زنگی پخش نشود
                    val last = j.optLong("last", since)
                    if (since < 0 || last < since) {
                        since = last // همگام‌سازی اول: زنگ‌های قدیمی پخش نمی‌شوند
                    } else {
                        val arr = j.optJSONArray("rings")
                        if (arr != null && arr.length() > 0) {
                            // لحظه‌ی زنگ: حضور از سرور تأیید شود (آفلاین ⇒ فقط وضعیت تازه)
                            if (!Presence.check(this)) { since = last; Store.setRingLast(this, since); break }
                            for (i in 0 until arr.length()) {
                                val r = arr.optJSONObject(i) ?: continue
                                val from = r.optString("fromName", "")
                                val text = r.optString("body", "")
                                val body = (if (from.isNotBlank()) "از طرف $from" else "") + (if (from.isNotBlank() && text.isNotBlank()) "\n" else "") + text
                                if (alive(me)) AlarmService.ring(this, r.optString("title", "زنگ فوری"), body, "ring")
                            }
                        }
                        since = last
                    }
                    Store.setRingLast(this, since)
                    // پاسخ خیلی زود آمد (مثلاً خالی/خراب): حلقه‌ی بدون خواب CPU و باتری را نسوزاند
                    val spent = System.currentTimeMillis() - t0
                    if (spent < MIN_POLL_MS && !sleep(MIN_POLL_MS - spent)) break
                } catch (e: ApiException) {
                    if (e.status == 401) break
                    if (!sleep(15_000)) break
                } catch (e: InterruptedException) {
                    break
                } catch (e: Exception) {
                    if (!sleep(10_000)) break
                }
            }
        } catch (t: Throwable) {
            android.util.Log.e("FarazAlarm", "LiveService loop failed", t)
        } finally {
            val mine = synchronized(lock) { if (worker === me) { worker = null; true } else false }
            if (mine && !destroyed) stopNow()
        }
    }

    /** false ⇒ ترد قطع شد (سرویس متوقف شده). */
    private fun sleep(ms: Long): Boolean = try { Thread.sleep(ms); true } catch (e: InterruptedException) { false }

    private fun stopNow() {
        try { stopForeground(STOP_FOREGROUND_REMOVE) } catch (e: Exception) { }
        stopSelf()
    }

    private fun buildNotification(): Notification {
        val nm = getSystemService(NotificationManager::class.java)
        if (nm.getNotificationChannel(CHANNEL) == null) {
            nm.createNotificationChannel(NotificationChannel(CHANNEL, "آماده‌باش زنگ فوری", NotificationManager.IMPORTANCE_MIN))
        }
        val open = PendingIntent.getActivity(this, 5, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        return Notification.Builder(this, CHANNEL)
            .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
            .setContentTitle("آلارم فراز آماده‌ی دریافت زنگ فوری است")
            .setOngoing(true).setContentIntent(open).build()
    }

    private fun startForegroundCompat(n: Notification) {
        if (Build.VERSION.SDK_INT >= 29) startForeground(NOTIF_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
        else startForeground(NOTIF_ID, n)
    }

    override fun onDestroy() {
        destroyed = true
        synchronized(lock) { worker?.interrupt(); worker = null }
        try { stopForeground(STOP_FOREGROUND_REMOVE) } catch (e: Exception) { }
        super.onDestroy()
    }

    companion object {
        const val CHANNEL = "faraz_live"
        const val NOTIF_ID = 43
        private const val MIN_POLL_MS = 3_000L

        /** فقط اگر وارد شده، گزینه روشن و حضور تازه تأیید شده باشد. */
        fun start(ctx: Context) {
            try {
                if (Store.token(ctx) != null && Store.liveOn(ctx) && Presence.cached(ctx)) ContextCompat.startForegroundService(ctx, Intent(ctx, LiveService::class.java))
            } catch (e: Exception) {
                // اندروید ۱۲+: شروع سرویس پیش‌زمینه از پس‌زمینه مجاز نبود؛ بررسی بعدی حضور دوباره تلاش می‌کند
                android.util.Log.w("FarazAlarm", "LiveService start not allowed", e)
            }
        }

        fun stop(ctx: Context) { try { ctx.stopService(Intent(ctx, LiveService::class.java)) } catch (e: Exception) { } }
    }
}
