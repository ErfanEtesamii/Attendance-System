package com.farazhonar.alarm

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.core.content.ContextCompat

/** لحظه‌ی آلارم: اگر کاربر همین الان «در شرکت» است، آلارم پخش می‌شود. */
class AlarmReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val pending = goAsync()
        val app = context.applicationContext
        val title = intent.getStringExtra("title") ?: "آلارم"
        val body = intent.getStringExtra("body") ?: ""
        Thread {
            try {
                val token = Store.token(app)
                val present = if (token == null) false else try {
                    val p = Api.presence(token).optBoolean("present", false)
                    Store.saveLastPresence(app, p); p
                } catch (ignored: ApiException) { false }
                catch (ignored: Exception) { Store.lastPresence(app) } // اینترنت نبود: آخرین وضعیت شناخته‌شده
                if (present) {
                    if (intent.getBooleanExtra("pre", false)) {
                        notifyPre(app, title, intent.getStringExtra("time") ?: "", Store.preMinutes(app))
                    } else {
                        ContextCompat.startForegroundService(app, Intent(app, AlarmService::class.java)
                            .putExtra("title", title).putExtra("body", body).putExtra("kind", intent.getStringExtra("kind") ?: ""))
                    }
                }
                Scheduler.rescheduleAll(app) // آلارم بعدی
            } finally {
                pending.finish()
            }
        }.start()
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
        val pending = goAsync()
        val app = context.applicationContext
        Thread { try { Scheduler.refresh(app) } finally { pending.finish() } }.start()
    }
}

class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val pending = goAsync()
        val app = context.applicationContext
        Thread { try { Scheduler.rescheduleAll(app); Scheduler.refresh(app); LiveService.start(app) } finally { pending.finish() } }.start()
    }
}
