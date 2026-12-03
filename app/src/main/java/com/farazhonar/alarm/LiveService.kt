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
 * فقط وقتی کاربر وارد شده و گزینه‌ی دریافت روشن است اجرا می‌شود.
 */
class LiveService : Service() {
    @Volatile private var running = false

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        try { startForegroundCompat(buildNotification()) } catch (e: Exception) { /* بدون اعلان هم ادامه می‌دهیم */ }
        if (!running) {
            running = true
            Thread { loop() }.also { it.isDaemon = true; it.start() }
        }
        return START_STICKY
    }

    private fun loop() {
        var since = Store.ringLast(this)
        while (running) {
            val token = Store.token(this)
            if (token == null || !Store.liveOn(this)) break
            try {
                val j = Api.rings(token, since, 25)
                val last = j.optLong("last", since)
                if (since < 0 || last < since) {
                    since = last // همگام‌سازی اول: زنگ‌های قدیمی پخش نمی‌شوند
                } else {
                    val arr = j.optJSONArray("rings")
                    if (arr != null) for (i in 0 until arr.length()) {
                        val r = arr.getJSONObject(i)
                        val from = r.optString("fromName", "")
                        val body = (if (from.isNotBlank()) "از طرف $from" else "") + (if (from.isNotBlank() && r.optString("body").isNotBlank()) "\n" else "") + r.optString("body")
                        ring(r.optString("title", "زنگ فوری"), body)
                    }
                    since = last
                }
                Store.setRingLast(this, since)
            } catch (e: ApiException) {
                if (e.status == 401) break
                sleep(15_000)
            } catch (e: Exception) {
                sleep(10_000)
            }
        }
        running = false
        stopSelf()
    }

    private fun sleep(ms: Long) { try { Thread.sleep(ms) } catch (e: InterruptedException) { running = false } }

    private fun ring(title: String, body: String) {
        try {
            ContextCompat.startForegroundService(this, Intent(this, AlarmService::class.java).putExtra("title", title).putExtra("body", body).putExtra("kind", "ring"))
        } catch (e: Exception) { /* اجازه‌ی پخش از پس‌زمینه نبود */ }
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

    override fun onDestroy() { running = false; super.onDestroy() }

    companion object {
        const val CHANNEL = "faraz_live"
        const val NOTIF_ID = 43

        fun start(ctx: Context) {
            try {
                if (Store.token(ctx) != null && Store.liveOn(ctx)) ContextCompat.startForegroundService(ctx, Intent(ctx, LiveService::class.java))
            } catch (e: Exception) { /* مثلاً اجازه‌ی اعلان هنوز داده نشده */ }
        }

        fun stop(ctx: Context) { try { ctx.stopService(Intent(ctx, LiveService::class.java)) } catch (e: Exception) { } }
    }
}
