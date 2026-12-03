package com.farazhonar.alarm

import android.content.Context
import android.media.AudioAttributes
import android.media.Ringtone
import android.media.RingtoneManager
import android.net.Uri
import android.os.Handler
import android.os.Looper

/**
 * آهنگ آلارم: یک آهنگ آرام و ثابت از «آهنگ‌های آلارم خودِ گوشی» به‌عنوان پیش‌فرض انتخاب می‌شود
 * (مناسب زنگ استراحت)، و همیشه در لیست آهنگ‌های گوشی قابل تغییر است.
 */
object Tones {
    // نام‌های آرام و دلنشین؛ اولین موردی که در گوشی باشد انتخاب می‌شود
    private val GENTLE = listOf(
        "morning", "dawn", "sunrise", "sunny", "bright", "spring", "gentle", "breeze", "chime", "flute", "harp", "piano",
        "melody", "bell", "wave", "cloud", "flower", "sky", "oxygen", "argon", "carbon",
    )
    private val handler = Handler(Looper.getMainLooper())
    private var preview: Ringtone? = null

    /** آهنگ پیش‌فرض ثابت: بار اول انتخاب و ذخیره می‌شود تا همیشه همان بماند. */
    fun defaultUri(ctx: Context): String? {
        val saved = Store.defaultTone(ctx)
        if (saved != null) return saved
        val chosen = try { pick(ctx) } catch (e: Exception) { null }
        val uri = chosen ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM)?.toString()
        if (uri != null) Store.saveDefaultTone(ctx, uri)
        return uri
    }

    private fun pick(ctx: Context): String? {
        val rm = RingtoneManager(ctx)
        rm.setType(RingtoneManager.TYPE_ALARM)
        val c = rm.cursor ?: return null
        val list = ArrayList<Pair<String, String>>()
        while (c.moveToNext()) {
            val title = c.getString(RingtoneManager.TITLE_COLUMN_INDEX) ?: continue
            list.add(title.lowercase() to rm.getRingtoneUri(c.position).toString())
        }
        for (w in GENTLE) { val hit = list.firstOrNull { it.first.contains(w) }; if (hit != null) return hit.second }
        return null
    }

    /** آهنگ نهایی این نوع آلارم: انتخاب کاربر، وگرنه پیش‌فرض ثابت. */
    fun resolve(ctx: Context, kind: String): Uri? {
        val k = if (kind == "ring") "custom" else kind // زنگ فوری هم آهنگ «آلارم مدیر» را می‌گیرد
        val s = Store.ringtoneFor(ctx, k) ?: defaultUri(ctx)
        return if (s != null) Uri.parse(s) else null
    }

    fun title(ctx: Context, uri: String?): String {
        if (uri == null) return "پیش‌فرض"
        return try { RingtoneManager.getRingtone(ctx, Uri.parse(uri))?.getTitle(ctx) ?: "پیش‌فرض" } catch (e: Exception) { "پیش‌فرض" }
    }

    /** پخش آزمایشی چند ثانیه‌ای. */
    fun preview(ctx: Context, uri: String?) {
        stopPreview()
        if (uri == null) return
        try {
            val r = RingtoneManager.getRingtone(ctx, Uri.parse(uri)) ?: return
            r.audioAttributes = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build()
            r.play(); preview = r
            handler.postDelayed({ stopPreview() }, 5000)
        } catch (e: Exception) { /* پخش آزمایشی اختیاری است */ }
    }

    fun stopPreview() {
        try { preview?.stop() } catch (e: Exception) { }
        preview = null
        handler.removeCallbacksAndMessages(null)
    }
}
