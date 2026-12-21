package com.farazhonar.alarm

import androidx.compose.ui.graphics.Color

private val FA = charArrayOf('۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹')
fun String.fa(): String = map { if (it in '0'..'9') FA[it - '0'] else it }.joinToString("")

fun kindLabel(kind: String): String = when (kind) {
    "break_start" -> "شروع استراحت"
    "break_end" -> "پایان استراحت"
    "lunch_start" -> "شروع ناهار"
    "lunch_end" -> "پایان ناهار"
    "work_end" -> "پایان کار"
    "custom" -> "آلارم مدیر"
    else -> kind
}

fun kindEmoji(kind: String): String = when (kind) {
    "break_start", "break_end" -> "☕"
    "lunch_start", "lunch_end" -> "🍽"
    "work_end" -> "🏁"
    "custom" -> "📣"
    else -> "⏰"
}

/** «۲ ساعت و ۱۵ دقیقه دیگر» */
fun remaining(ms: Long): String {
    val m = (ms / 60000).coerceAtLeast(0)
    val h = m / 60; val mm = m % 60
    val s = when {
        h > 0 && mm > 0 -> "$h ساعت و $mm دقیقه"
        h > 0 -> "$h ساعت"
        mm > 0 -> "$mm دقیقه"
        else -> "کمتر از یک دقیقه"
    }
    return (s + " دیگر").fa()
}

/** رنگ ملایم هر نوع آلارم برای قاب آیکون */
fun kindTint(kind: String): Color = when (kind) {
    "break_start", "break_end" -> Color(0x332E9E6B)
    "lunch_start", "lunch_end" -> Color(0x33F5A524)
    "work_end" -> Color(0x33E0527A)
    "custom" -> Color(0x335A50D6)
    else -> Color(0x335A50D6)
}

/** سلام بر اساس ساعت */
fun greeting(): String {
    val h = java.time.LocalTime.now(Scheduler.ZONE).hour
    return when { h < 5 -> "شب بخیر"; h < 12 -> "صبح بخیر"; h < 17 -> "روز بخیر"; h < 20 -> "عصر بخیر"; else -> "شب بخیر" }
}
