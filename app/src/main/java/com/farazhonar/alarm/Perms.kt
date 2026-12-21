package com.farazhonar.alarm

import android.Manifest
import android.app.NotificationManager
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.os.PowerManager
import androidx.core.content.ContextCompat

/** اجازه‌هایی که برای مطمئن بودن آلارم لازم است و کاربر باید بدهد. */
object Perms {
    const val NOTIF = "notif"
    const val EXACT = "exact"
    const val BATTERY = "battery"
    const val FULLSCREEN = "fullscreen"

    fun notif(ctx: Context): Boolean =
        Build.VERSION.SDK_INT < 33 || ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED

    fun exact(ctx: Context): Boolean = Scheduler.canExact(ctx)

    fun battery(ctx: Context): Boolean =
        ctx.getSystemService(PowerManager::class.java).isIgnoringBatteryOptimizations(ctx.packageName)

    fun fullScreen(ctx: Context): Boolean =
        Build.VERSION.SDK_INT < 34 || ctx.getSystemService(NotificationManager::class.java).canUseFullScreenIntent()

    /** کلیدهای اجازه‌های هنوز داده‌نشده، به ترتیب اهمیت. */
    fun missing(ctx: Context): List<String> = buildList {
        if (!notif(ctx)) add(NOTIF)
        if (!exact(ctx)) add(EXACT)
        if (!battery(ctx)) add(BATTERY)
        if (!fullScreen(ctx)) add(FULLSCREEN)
    }

    fun label(key: String): String = when (key) {
        NOTIF -> "اعلان‌ها"
        EXACT -> "آلارم دقیق"
        BATTERY -> "اجرا در پس‌زمینه (باتری)"
        FULLSCREEN -> "نمایش آلارم روی صفحه‌ی قفل"
        else -> key
    }
}
