package com.farazhonar.alarm

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.graphics.Color
import androidx.compose.material3.Typography
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.platform.LocalLayoutDirection

// ---- توکن‌های رنگ: عین Mini App و پنل (public/css/tokens.css)؛ تم روشن پیش‌فرض است
private val dk: Boolean get() = ThemeState.dark
val Brand: Color get() = if (dk) Color(0xFF5A49D6) else Color(0xFF322C79)          // پرکننده‌ی دکمه‌ها
val BrandText: Color get() = if (dk) Color(0xFFB7B2F5) else Color(0xFF322C79)      // متن/آیکن برند
val BrandSoft: Color get() = if (dk) Color(0x24B7B2F5) else Color(0x14322C79)
val Accent = Color(0xFFF7A01D)
val AccentHi = Color(0xFFFFC766)
val Ink: Color get() = if (dk) Color(0xFF17143A) else Color(0xFF2B2560)             // متن روی رنگ تأکید
val Hint: Color get() = if (dk) Color(0xFFA9A6CF) else Color(0xFF5F5B7F)
val TextMain: Color get() = if (dk) Color(0xFFF1F0FB) else Color(0xFF2B2560)
val Teal: Color get() = if (dk) Color(0xFF3FD0D9) else Color(0xFF0B7A85)
val Green: Color get() = if (dk) Color(0xFF1FCF95) else Color(0xFF086A4B)
val Purple: Color get() = if (dk) Color(0xFF8B7CF6) else Color(0xFF5A49D6)
val Orange: Color get() = if (dk) Color(0xFFFFA94D) else Color(0xFF8F4A00)
val Red: Color get() = if (dk) Color(0xFFFF7F95) else Color(0xFFB8223A)
val RedSolid = Color(0xFFD12F4D)
val Blue: Color get() = if (dk) Color(0xFF6CB3FF) else Color(0xFF1B57B0)
val Rail: Color get() = if (dk) Color(0xFF100E2B) else Color(0xFF322C79)
val Surface0: Color get() = if (dk) Color(0xFF17143A) else Color(0xFFF4F3FB)
val CardBorder: Color get() = if (dk) Color(0x1FFFFFFF) else Color(0x1A2B2560)

private val Light = lightColorScheme(
    primary = Color(0xFF322C79), onPrimary = Color.White, secondary = Accent, background = Color(0xFFF4F3FB), surface = Color.White,
    onBackground = Color(0xFF2B2560), onSurface = Color(0xFF2B2560), surfaceVariant = Color(0xFFE8E5F5), onSurfaceVariant = Color(0xFF5F5B7F), outline = Color(0x1A2B2560),
)
private val Dark = darkColorScheme(
    primary = Color(0xFFB7B2F5), onPrimary = Color(0xFF17143A), secondary = Accent, background = Color(0xFF17143A), surface = Color(0xFF231F55),
    onBackground = Color(0xFFF1F0FB), onSurface = Color(0xFFF1F0FB), surfaceVariant = Color(0xFF2D2968), onSurfaceVariant = Color(0xFFA9A6CF), outline = Color(0x1FFFFFFF),
)

val Vazir = FontFamily(
    Font(R.font.vazirmatn_regular, FontWeight.Normal),
    Font(R.font.vazirmatn_regular, FontWeight.Medium),
    Font(R.font.vazirmatn_bold, FontWeight.SemiBold),
    Font(R.font.vazirmatn_bold, FontWeight.Bold),
    Font(R.font.vazirmatn_bold, FontWeight.ExtraBold),
)

private fun vazirTypography(): Typography {
    val d = Typography()
    fun TextStyle.v() = copy(fontFamily = Vazir)
    return Typography(
        displayLarge = d.displayLarge.v(), displayMedium = d.displayMedium.v(), displaySmall = d.displaySmall.v(),
        headlineLarge = d.headlineLarge.v(), headlineMedium = d.headlineMedium.v(), headlineSmall = d.headlineSmall.v(),
        titleLarge = d.titleLarge.v(), titleMedium = d.titleMedium.v(), titleSmall = d.titleSmall.v(),
        bodyLarge = d.bodyLarge.v(), bodyMedium = d.bodyMedium.v(), bodySmall = d.bodySmall.v(),
        labelLarge = d.labelLarge.v(), labelMedium = d.labelMedium.v(), labelSmall = d.labelSmall.v(),
    )
}

/** تم پیش‌فرض روشن است؛ حالت تیره فقط وقتی کاربر خودش از تنظیمات روشن کند. */
object ThemeState { var dark by mutableStateOf(false) }

@Composable
fun FarazTheme(content: @Composable () -> Unit) {
    MaterialTheme(colorScheme = if (ThemeState.dark) Dark else Light, typography = vazirTypography()) {
        // کل برنامه فارسی و راست‌به‌چپ است
        CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Rtl) { content() }
    }
}
