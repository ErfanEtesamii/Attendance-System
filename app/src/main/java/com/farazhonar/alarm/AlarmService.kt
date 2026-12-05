package com.farazhonar.alarm

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.AudioAttributes
import android.media.MediaPlayer
import android.media.RingtoneManager
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.VibrationEffect
import android.os.Vibrator

/** پخش آلارم با بلندی کانال «آلارم» + نوتیف تمام‌صفحه؛ بعد از ۶۰ ثانیه خودکار قطع می‌شود. */
class AlarmService : Service() {
    private val handler = Handler(Looper.getMainLooper())

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) { stopPlayback(); stopSelf(); return START_NOT_STICKY }
        // آلارم تازه: همه‌چیزِ قبلی (صدا، لرزش، تایمر ۶۰ثانیه‌ای) کامل قطع شود تا هیچ پخش‌کننده‌ی یتیمی نماند
        stopPlayback()
        handler.removeCallbacksAndMessages(null)
        val title = intent?.getStringExtra("title") ?: "آلارم"
        val body = intent?.getStringExtra("body") ?: ""
        shown.value = title to body
        try { startForegroundCompat(buildNotification(title, body)) } catch (e: Exception) { /* بدون اعلان هم صدا پخش می‌شود */ }
        play(intent?.getStringExtra("kind") ?: "")
        handler.postDelayed({ stopSelf() }, 60_000L)
        // اگر صفحه قفل است، صفحه‌ی آلارم را باز می‌کند (مجوز تمام‌صفحه از نوتیف)
        return START_NOT_STICKY
    }

    private fun buildNotification(title: String, body: String): Notification {
        val nm = getSystemService(NotificationManager::class.java)
        if (nm.getNotificationChannel(CHANNEL) == null) {
            nm.createNotificationChannel(NotificationChannel(CHANNEL, "آلارم‌ها", NotificationManager.IMPORTANCE_HIGH).apply {
                setSound(null, null); enableVibration(false)
            })
        }
        val open = PendingIntent.getActivity(
            this, 1, Intent(this, AlarmActivity::class.java).putExtra("title", title).putExtra("body", body).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
        val stop = PendingIntent.getService(this, 2, Intent(this, AlarmService::class.java).setAction(ACTION_STOP), PendingIntent.FLAG_IMMUTABLE)
        return Notification.Builder(this, CHANNEL)
            .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
            .setContentTitle(title).setContentText(body)
            .setCategory(Notification.CATEGORY_ALARM)
            .setOngoing(true)
            .setContentIntent(open)
            .setFullScreenIntent(open, true)
            .addAction(Notification.Action.Builder(null, "متوقف کن", stop).build())
            .build()
    }

    private fun startForegroundCompat(n: Notification) {
        if (Build.VERSION.SDK_INT >= 29) startForeground(NOTIF_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK)
        else startForeground(NOTIF_ID, n)
    }

    private fun play(kind: String) {
        val uri: Uri = Tones.resolve(this, kind) ?: (RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM) ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE))
        val mp = MediaPlayer()
        try {
            mp.setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build())
            mp.setDataSource(this@AlarmService, uri)
            mp.isLooping = true
            mp.prepare()
            mp.start()
            current = mp
            playing = true
        } catch (ignored: Exception) {
            // آهنگ باز نشد (مثلاً فایل حذف شده): پخش‌کننده آزاد شود تا نشت نکند؛ فقط لرزش
            try { mp.release() } catch (e: Exception) { }
        }
        try {
            getSystemService(Vibrator::class.java)?.vibrate(VibrationEffect.createWaveform(longArrayOf(0, 600, 400), 0))
        } catch (e: Exception) { /* لرزش اختیاری است؛ خطای آن نباید آلارم را قطع کند */ }
    }

    private fun stopPlayback() {
        val mp = current
        current = null
        if (mp != null) { try { mp.stop() } catch (ignored: Exception) { }; try { mp.release() } catch (ignored: Exception) { } }
        playing = false
        try { getSystemService(Vibrator::class.java)?.cancel() } catch (e: Exception) { }
    }

    override fun onDestroy() {
        handler.removeCallbacksAndMessages(null)
        stopPlayback()
        super.onDestroy()
    }

    companion object {
        /** آیا الان آلارم در حال پخش است؟ (برای نوار «قطع صدا» در اپ) */
        @Volatile var playing = false

        /**
         * عنوان و متن آلارمی که الان پخش می‌شود. وقتی صفحه روشن است اندروید full-screen intent را دوباره اجرا نمی‌کند،
         * پس صفحه‌ی آلارمِ باز از همین مقدار عنوان آلارم دوم را نشان می‌دهد.
         */
        val shown = androidx.compose.runtime.mutableStateOf<Pair<String, String>?>(null)
        @Volatile private var current: MediaPlayer? = null

        /** قطع قطعی صدا و لرزش از هر جا (دکمه‌ی اپ، صفحه‌ی آلارم، کلید صدا). */
        fun stopAll(ctx: android.content.Context) {
            val mp = current
            current = null
            if (mp != null) { try { mp.stop() } catch (ignored: Exception) { }; try { mp.release() } catch (ignored: Exception) { } }
            playing = false
            try { ctx.getSystemService(Vibrator::class.java)?.cancel() } catch (e: Exception) { }
            try { ctx.stopService(Intent(ctx, AlarmService::class.java)) } catch (e: Exception) { }
            try { ctx.getSystemService(NotificationManager::class.java)?.cancel(NOTIF_ID) } catch (e: Exception) { }
        }

        /**
         * شروع آلارم. فقط بعد از تأیید حضور صدا زده شود.
         * اگر اندروید ۱۲+ اجازه‌ی شروع سرویس پیش‌زمینه از پس‌زمینه را نداد، یک اعلان پرصدا (کانال جایگزین) نشان داده می‌شود
         * تا آلارم بی‌صدا گم نشود.
         */
        fun ring(ctx: android.content.Context, title: String, body: String, kind: String) {
            try {
                androidx.core.content.ContextCompat.startForegroundService(ctx, Intent(ctx, AlarmService::class.java)
                    .putExtra("title", title).putExtra("body", body).putExtra("kind", kind))
            } catch (e: Exception) {
                android.util.Log.w("FarazAlarm", "alarm service not allowed, using fallback notification", e)
                notifyFallback(ctx, title, body)
            }
        }

        private fun notifyFallback(ctx: android.content.Context, title: String, body: String) {
            try {
                val nm = ctx.getSystemService(NotificationManager::class.java) ?: return
                if (nm.getNotificationChannel(FALLBACK_CHANNEL) == null) {
                    nm.createNotificationChannel(NotificationChannel(FALLBACK_CHANNEL, "آلارم (جایگزین)", NotificationManager.IMPORTANCE_HIGH).apply {
                        setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM),
                            AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build())
                        enableVibration(true)
                    })
                }
                val open = PendingIntent.getActivity(ctx, 4, Intent(ctx, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
                val n = Notification.Builder(ctx, FALLBACK_CHANNEL)
                    .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
                    .setContentTitle(title).setContentText(body)
                    .setStyle(Notification.BigTextStyle().bigText(body))
                    .setCategory(Notification.CATEGORY_ALARM)
                    .setContentIntent(open).setAutoCancel(true)
                    .setTimeoutAfter(10 * 60_000L)
                    .build()
                nm.notify(FALLBACK_NOTIF_ID, n)
            } catch (e: Exception) { /* اجازه‌ی اعلان نیست */ }
        }

        const val CHANNEL = "faraz_alarm"
        private const val FALLBACK_CHANNEL = "faraz_alarm_fallback"
        private const val FALLBACK_NOTIF_ID = 44
        const val NOTIF_ID = 41
        const val ACTION_STOP = "com.farazhonar.alarm.STOP"
    }
}
