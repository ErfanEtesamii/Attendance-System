package com.farazhonar.alarm

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.widget.RemoteViews

/** ویجت صفحه‌ی اصلی: آلارم بعدی و زمان باقی‌مانده. بعد از هر تنظیم دوباره‌ی آلارم‌ها تازه می‌شود. */
class AlarmWidget : AppWidgetProvider() {
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        for (id in ids) manager.updateAppWidget(id, build(context))
    }

    companion object {
        fun updateAll(ctx: Context) {
            val m = AppWidgetManager.getInstance(ctx)
            val ids = m.getAppWidgetIds(ComponentName(ctx, AlarmWidget::class.java))
            for (id in ids) m.updateAppWidget(id, build(ctx))
        }

        private fun build(ctx: Context): RemoteViews {
            val v = RemoteViews(ctx.packageName, R.layout.widget_next)
            val next = Scheduler.next(ctx)
            val skipped = Scheduler.skippedToday(ctx)
            if (next == null) {
                v.setTextViewText(R.id.w_title, if (skipped) "امروز آلارمی نمی‌خورد" else "آلارمی در پیش نیست")
                v.setTextViewText(R.id.w_time, "—")
                v.setTextViewText(R.id.w_left, "")
            } else {
                v.setTextViewText(R.id.w_title, "${kindEmoji(next.kind)} ${if (next.kind == "custom") next.title else kindLabel(next.kind)}")
                v.setTextViewText(R.id.w_time, next.time.fa())
                v.setTextViewText(R.id.w_left, remaining(next.epochMs - System.currentTimeMillis()))
            }
            val open = PendingIntent.getActivity(ctx, 0, Intent(ctx, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
            v.setOnClickPendingIntent(R.id.w_root, open)
            return v
        }
    }
}
