package com.farazhonar.alarm

import android.app.KeyguardManager
import android.content.Intent
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.material3.Text
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/** صفحه‌ی تمام‌صفحه‌ی آلارم (حتی روی قفل‌صفحه). */
class AlarmActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (Build.VERSION.SDK_INT >= 27) { setShowWhenLocked(true); setTurnScreenOn(true) }
        else {
            // اندروید ۸.۰ (API 26): ویژگی‌های showWhenLocked/turnScreenOn مانیفست کار نمی‌کند
            @Suppress("DEPRECATION")
            window.addFlags(android.view.WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or android.view.WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON)
        }
        getSystemService(KeyguardManager::class.java)?.requestDismissKeyguard(this, null)
        val intentTitle = intent.getStringExtra("title") ?: "آلارم"
        val intentBody = intent.getStringExtra("body") ?: ""
        setContent {
            // آلارم دوم وقتی این صفحه باز است: عنوان تازه از سرویس (اندروید دوباره این صفحه را باز نمی‌کند)
            val live = AlarmService.shown.value
            val title = if (live != null && AlarmService.playing) live.first else intentTitle
            val body = if (live != null && AlarmService.playing) live.second else intentBody
            FarazTheme {
                Column(
                    Modifier.fillMaxSize().background(Brush.verticalGradient(listOf(Color(0xFF322C79), Color(0xFF17143A)))).verticalScroll(rememberScrollState()).padding(32.dp),
                    verticalArrangement = Arrangement.Center, horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    val pulse by rememberInfiniteTransition(label = "pulse").animateFloat(1f, 1.18f, infiniteRepeatable(tween(900), RepeatMode.Reverse), label = "s")
                    Box(Modifier.size(150.dp).scale(pulse).clip(CircleShape).background(Color(0x1FFFFFFF)), contentAlignment = Alignment.Center) {
                        Box(Modifier.size(104.dp).clip(CircleShape).background(Color(0x33FFFFFF)), contentAlignment = Alignment.Center) { Text("⏰", fontSize = 52.sp) }
                    }
                    Spacer(Modifier.height(28.dp))
                    Text(title, color = Color.White, fontSize = if (title.length > 28) 24.sp else if (title.length > 16) 28.sp else 34.sp, fontWeight = FontWeight.ExtraBold, textAlign = TextAlign.Center, maxLines = 3, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis)
                    Spacer(Modifier.height(10.dp))
                    Text(body, color = Color(0xFFD8D4FF), fontSize = 18.sp, textAlign = TextAlign.Center, maxLines = 5, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis)
                    Spacer(Modifier.height(40.dp))
                    Text("برای قطع صدا دکمه‌ی زیر را بزنید", color = Color(0xFFB4B0DD), fontSize = 13.sp)
                    Spacer(Modifier.height(12.dp))
                    androidx.compose.material3.OutlinedButton(
                        onClick = { try { Scheduler.snooze(this@AlarmActivity, title, body, 5) } catch (e: Exception) { }; stop() },
                        modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp), shape = RoundedCornerShape(26.dp),
                        colors = ButtonDefaults.outlinedButtonColors(contentColor = Color.White),
                    ) { Text("💤  ۵ دقیقه بعد یادم بنداز", fontSize = 16.sp, fontWeight = FontWeight.Bold) }
                    Spacer(Modifier.height(10.dp))
                    Button(
                        onClick = { stop() },
                        modifier = Modifier.fillMaxWidth().heightIn(min = 60.dp),
                        shape = RoundedCornerShape(30.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = Accent, contentColor = Ink),
                    ) { Text("متوقف کن", fontSize = 20.sp, fontWeight = FontWeight.Bold) }
                }
            }
        }
    }

    // کلیدهای صدا = قطع آلارم (مثل آلارم‌های معمولی)
    override fun onKeyDown(keyCode: Int, event: android.view.KeyEvent?): Boolean {
        if (keyCode == android.view.KeyEvent.KEYCODE_VOLUME_UP || keyCode == android.view.KeyEvent.KEYCODE_VOLUME_DOWN) { stop(); return true }
        return super.onKeyDown(keyCode, event)
    }

    // singleTask: آلارم تازه وقتی این صفحه باز است ⇒ عنوان و متن تازه نشان داده شود
    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        recreate()
    }

    private fun stop() {
        AlarmService.stopAll(this)
        finish()
    }
}
