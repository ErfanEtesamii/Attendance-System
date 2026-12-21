package com.farazhonar.alarm

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

// سیستم طراحی اپ: همان زبان بصری پنل و Mini App (کارت گرد ۲۲، سایه‌ی بنفش ملایم، میله‌ی تأکید کنار عنوان، کاشی‌های آمار با رنگ وضعیت)

val CardShape = RoundedCornerShape(22.dp)

/** رنگ وضعیت هر نوع آلارم، مثل رنگ‌بندی وضعیت در پنل. */
fun kindTone(kind: String): Color = when (kind) {
    "break_start", "break_end" -> Teal
    "lunch_start", "lunch_end" -> Orange
    "work_end" -> Purple
    "custom", "ring" -> Red
    else -> Purple
}

/** کارت استاندارد (مثل .card پنل): حاشیه‌ی بنفش کم‌رنگ، سایه‌ی نرم و درخششِ گوشه. */
@Composable
fun PCard(modifier: Modifier = Modifier, onClick: (() -> Unit)? = null, content: @Composable ColumnScope.() -> Unit) {
    val glow = Teal
    val base = modifier
        .fillMaxWidth()
        .shadow(6.dp, CardShape, ambientColor = Brand.copy(alpha = 0.18f), spotColor = Brand.copy(alpha = 0.28f))
        .clip(CardShape)
        .background(MaterialTheme.colorScheme.surface)
        .border(BorderStroke(1.dp, CardBorder), CardShape)
        .drawBehind { drawCircle(Brush.radialGradient(listOf(glow.copy(alpha = 0.13f), Color.Transparent), center = Offset(size.width + 10f, -10f), radius = 260f), radius = 260f, center = Offset(size.width + 10f, -10f)) }
    Column(if (onClick != null) base.clickable { onClick() } else base, content = content)
}

/** عنوان بخش با میله‌ی تأکید (مثل h3 کارت‌های پنل). */
@Composable
fun SectionTitle(text: String, modifier: Modifier = Modifier, trailing: @Composable (() -> Unit)? = null) {
    Row(modifier, verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.width(5.dp).height(18.dp).clip(RoundedCornerShape(3.dp)).background(Brush.verticalGradient(listOf(AccentHi, Accent))))
        Spacer(Modifier.width(9.dp))
        Text(text, fontSize = 16.sp, fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.onSurface, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
        if (trailing != null) { Spacer(Modifier.width(8.dp)); trailing() }
    }
}

/** قاب آیکن رنگی (مثل .stat-icon پنل). */
@Composable
fun ToneIcon(emoji: String, tone: Color, size: Dp = 46.dp) {
    Box(
        Modifier.size(size).clip(RoundedCornerShape(16.dp))
            .background(Brush.linearGradient(listOf(tone.copy(alpha = 0.30f), tone.copy(alpha = 0.12f))))
            .border(1.dp, tone.copy(alpha = 0.30f), RoundedCornerShape(16.dp)),
        contentAlignment = Alignment.Center,
    ) { Text(emoji, fontSize = (size.value * 0.46f).sp) }
}

/** برچسب کوچک رنگی (مثل .badge پنل). */
@Composable
fun Badge(text: String, tone: Color, solid: Boolean = false) {
    Box(Modifier.clip(RoundedCornerShape(50)).background(if (solid) tone else tone.copy(alpha = 0.15f)).padding(horizontal = 11.dp, vertical = 3.dp)) {
        Text(text, fontSize = 11.sp, fontWeight = FontWeight.Bold, color = if (solid) Color.White else tone, maxLines = 1)
    }
}

@Composable
fun DemoBadge() = Badge("نمونه", Accent, solid = true)

/** کاشی آمار با رنگ وضعیت (مثل .stat پنل): خط رنگی بالا + درخشش + آیکن. */
@Composable
fun StatTile(emoji: String, label: String, value: String, tone: Color, modifier: Modifier = Modifier) {
    val shape = RoundedCornerShape(20.dp)
    Column(
        modifier.clip(shape)
            .background(MaterialTheme.colorScheme.surface)
            .background(Brush.radialGradient(listOf(tone.copy(alpha = 0.16f), Color.Transparent), center = Offset(0f, 0f), radius = 340f))
            .border(1.dp, tone.copy(alpha = 0.22f), shape),
    ) {
        Box(Modifier.fillMaxWidth().height(3.dp).background(Brush.horizontalGradient(listOf(Color.Transparent, tone, Color.Transparent))))
        Column(Modifier.fillMaxWidth().padding(horizontal = 6.dp, vertical = 10.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            ToneIcon(emoji, tone, 38.dp)
            Spacer(Modifier.height(6.dp))
            Text(value, fontSize = 17.sp, fontWeight = FontWeight.ExtraBold, color = MaterialTheme.colorScheme.onSurface, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(label, fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
}

/** دکمه‌ی اصلی (پرشده، گرد). */
@Composable
fun PButton(text: String, onClick: () -> Unit, modifier: Modifier = Modifier, enabled: Boolean = true, container: Color = Brand, content: Color = Color.White, height: Dp = 52.dp) {
    Button(
        onClick = onClick, enabled = enabled, modifier = modifier.height(height), shape = RoundedCornerShape(height / 2),
        colors = ButtonDefaults.buttonColors(containerColor = container, contentColor = content),
    ) { Text(text, fontSize = 15.sp, fontWeight = FontWeight.Bold, maxLines = 1) }
}

/** پس‌زمینه‌ی گرادیانی سرتیتر (مثل پنل برند ورود: ریل نیلی به بنفش + درخشش کهربایی). */
fun heroBrush(): Brush = Brush.linearGradient(listOf(Rail, lerp(Rail, Purple, 0.38f)))

/** درخشش کهربایی گوشه‌ی سرتیتر. */
fun Modifier.heroGlow(): Modifier = this.drawBehind {
    drawCircle(Brush.radialGradient(listOf(Accent.copy(alpha = 0.24f), Color.Transparent), center = Offset(0f, size.height), radius = 420f), radius = 420f, center = Offset(0f, size.height))
    drawCircle(Brush.radialGradient(listOf(Color.White.copy(alpha = 0.10f), Color.Transparent), center = Offset(size.width, 0f), radius = 380f), radius = 380f, center = Offset(size.width, 0f))
}
