package com.farazhonar.alarm

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.media.RingtoneManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val previous = Thread.getDefaultUncaughtExceptionHandler()
        Thread.setDefaultUncaughtExceptionHandler { t, e ->
            try { Store.saveCrash(applicationContext, android.util.Log.getStackTraceString(e).take(3500)) } catch (ignored: Exception) { }
            previous?.uncaughtException(t, e)
        }
        ThemeState.dark = Store.dark(this)
        setContent { FarazTheme { Root() } }
    }
}

@Composable
private fun appSwitch() = SwitchDefaults.colors(
    checkedTrackColor = Brand, checkedThumbColor = Color.White,
    uncheckedTrackColor = MaterialTheme.colorScheme.surfaceVariant, uncheckedBorderColor = CardBorder, uncheckedThumbColor = Hint,
)

@Composable
private fun Root() {
    val ctx = LocalContext.current
    var loggedIn by remember { mutableStateOf(Store.token(ctx) != null) }
    var crash by remember { mutableStateOf(Store.crash(ctx)) }
    var ringing by remember { mutableStateOf(AlarmService.playing) }
    LaunchedEffect(Unit) { while (true) { ringing = AlarmService.playing; delay(500) } }
    Column(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background)) {
        // نوار قطع صدا: تا آلارم در حال پخش است همیشه بالای هر صفحه دیده می‌شود
        if (ringing) {
            Row(Modifier.fillMaxWidth().background(RedSolid).padding(horizontal = 16.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                Text("🔔 آلارم در حال پخش است", Modifier.weight(1f), color = Color.White, fontWeight = FontWeight.Bold, fontSize = 14.sp)
                Box(Modifier.clip(RoundedCornerShape(50)).background(Color.White).clickable { AlarmService.stopAll(ctx); ringing = false }.padding(horizontal = 20.dp, vertical = 8.dp)) {
                    Text("قطع صدا", color = RedSolid, fontWeight = FontWeight.ExtraBold, fontSize = 14.sp)
                }
            }
        }
        Box(Modifier.weight(1f).fillMaxWidth()) {
            if (crash != null) {
                Column(Modifier.fillMaxSize().padding(20.dp).verticalScroll(rememberScrollState())) {
                    Text("برنامه‌ی قبلی با خطا بسته شد", fontSize = 18.sp, fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.onBackground)
                    Text("لطفاً از این صفحه اسکرین‌شات بگیرید و بفرستید.", fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Spacer(Modifier.height(10.dp))
                    androidx.compose.foundation.text.selection.SelectionContainer {
                        Text(crash ?: "", fontSize = 10.sp, color = MaterialTheme.colorScheme.onSurface, textAlign = TextAlign.Left)
                    }
                    Spacer(Modifier.height(12.dp))
                    PButton("ادامه", { Store.saveCrash(ctx, null); crash = null }, Modifier.fillMaxWidth())
                }
            } else if (loggedIn) Home(onLogout = { loggedIn = false }) else Login(onDone = { loggedIn = true })
        }
    }
}

// ---------------------------------------------------------------- ورود
private val TelegramBlue = Color(0xFF229ED9)

@Composable
private fun Login(onDone: () -> Unit) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    var code by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var waiting by remember { mutableStateOf(false) }
    var showCode by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val model = Build.MODEL ?: "Android"
    val scroll = rememberScrollState()
    var codeFocused by remember { mutableStateOf(false) }
    // صفحه‌کلید باز شد (پنجره کوچک‌تر ⇒ maxValue بزرگ‌تر): تا پایین بلغزد تا دکمه‌ی «ورود با کد» دیده شود
    LaunchedEffect(codeFocused, scroll.maxValue) { if (codeFocused) scroll.animateScrollTo(scroll.maxValue) }

    fun finish(token: String, name: String) {
        Store.saveLogin(ctx, token, name)
        try { Scheduler.refresh(ctx) } catch (e: Exception) { /* ورود موفق بود؛ دریافت برنامه بعداً خودکار تکرار می‌شود */ }
    }

    /** ورود با تلگرام: لینک بات باز می‌شود، با «Start» تأیید می‌شود و اپ خودش وارد می‌شود. */
    fun telegramLogin() {
        busy = true; waiting = false; error = null
        scope.launch {
            val r = withContext(Dispatchers.IO) {
                try { Api.pairStart(model) }
                catch (e: ApiException) { JSONObject().put("error", e.message) }
                catch (e: Exception) { JSONObject().put("error", "ارتباط با سرور برقرار نشد (${e.javaClass.simpleName}). اینترنت را بررسی کنید.") }
            }
            if (r.has("error")) { error = r.optString("error"); busy = false; return@launch }
            try { ctx.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(r.getString("link")))) }
            catch (e: Exception) { error = "تلگرام یا مرورگر پیدا نشد؛ از «ورود با کد» استفاده کنید."; busy = false; return@launch }
            waiting = true
            val id = r.getString("pairId")
            var tries = 0
            while (tries < 150) { // ۵ دقیقه، هر ۲ ثانیه یک بار
                delay(2000); tries++
                val s = withContext(Dispatchers.IO) { try { Api.pairStatus(id) } catch (e: Exception) { null } } ?: continue
                val st = s.optString("status")
                if (st == "approved") {
                    withContext(Dispatchers.IO) { finish(s.getString("token"), s.getJSONObject("user").optString("name")) }
                    onDone(); return@launch
                }
                if (st == "expired") break
            }
            waiting = false; busy = false; error = "مهلت ورود تمام شد؛ دوباره تلاش کنید."
        }
    }

    Box(Modifier.fillMaxSize()) {
        Box(Modifier.fillMaxWidth().height(380.dp).background(heroBrush()).heroGlow())
        Column(Modifier.fillMaxSize().verticalScroll(scroll).padding(horizontal = 22.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            Spacer(Modifier.height(70.dp))
            Box(Modifier.size(92.dp).clip(RoundedCornerShape(30.dp)).background(Color.White.copy(alpha = 0.14f)).border(1.dp, Color.White.copy(alpha = 0.32f), RoundedCornerShape(30.dp)), contentAlignment = Alignment.Center) { Text("⏰", fontSize = 46.sp) }
            Spacer(Modifier.height(16.dp))
            Text("آلارم فراز", fontSize = 30.sp, fontWeight = FontWeight.ExtraBold, color = Color.White)
            Spacer(Modifier.height(6.dp))
            Text("استراحت، ناهار و پایان کار\nهم‌زمان برای همه‌ی همکاران", fontSize = 14.sp, color = Color.White.copy(alpha = 0.85f), textAlign = TextAlign.Center)
            Spacer(Modifier.height(64.dp))
            PCard {
                Column(Modifier.padding(22.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                    Text("ورود به حساب", fontSize = 18.sp, fontWeight = FontWeight.ExtraBold, color = MaterialTheme.colorScheme.onSurface)
                    Spacer(Modifier.height(6.dp))
                    Text(
                        if (waiting) "در تلگرام دکمه‌ی «Start» را بزنید و به اینجا برگردید؛ خودکار وارد می‌شوید."
                        else "با همان حساب تلگرامی که در بات شرکت دارید وارد شوید؛ نیازی به کد نیست.",
                        fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.Center,
                    )
                    Spacer(Modifier.height(18.dp))
                    PButton(
                        if (waiting) "در انتظار تأیید تلگرام…" else if (busy) "لحظه‌ای صبر کنید…" else "✈️  ورود با تلگرام",
                        { telegramLogin() }, Modifier.fillMaxWidth(), enabled = !busy, container = TelegramBlue, height = 56.dp,
                    )
                    if (waiting) TextButton(onClick = { telegramLogin() }) { Text("باز نشد؟ دوباره باز کن", fontSize = 12.sp) }
                    if (error != null) { Spacer(Modifier.height(10.dp)); Text(error!!, fontSize = 12.sp, color = Red, textAlign = TextAlign.Center) }
                    Spacer(Modifier.height(8.dp))
                    TextButton(onClick = { showCode = !showCode }) { Text(if (showCode) "بستن ورود با کد" else "ورود با کد ۸ رقمی", fontSize = 13.sp) }
                    if (showCode) {
                        OutlinedTextField(
                            value = code, onValueChange = { v -> code = v.filter { it.isDigit() }.take(8); error = null },
                            label = { Text("کد ۸ رقمی") }, singleLine = true, shape = RoundedCornerShape(16.dp),
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword),
                            modifier = Modifier.fillMaxWidth().onFocusChanged { codeFocused = it.isFocused },
                        )
                        Spacer(Modifier.height(4.dp))
                        Text("در بات از منو «🖥 پنل» را بزنید تا کد بگیرید (۳ دقیقه اعتبار دارد).", fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.Center)
                        Spacer(Modifier.height(12.dp))
                        PButton("ورود با کد", {
                            busy = true; error = null
                            scope.launch {
                                val r = withContext(Dispatchers.IO) {
                                    try { val j = Api.login(code, model); finish(j.getString("token"), j.getJSONObject("user").optString("name")); null }
                                    catch (e: ApiException) { e.message }
                                    catch (e: Exception) { "ارتباط با سرور برقرار نشد (${e.javaClass.simpleName}: ${e.message ?: "-"})." }
                                }
                                busy = false
                                if (r == null) onDone() else error = r
                            }
                        }, Modifier.fillMaxWidth(), enabled = code.length == 8 && !busy, height = 50.dp)
                    }
                }
            }
            Spacer(Modifier.height(28.dp))
        }
    }
}

// ---------------------------------------------------------------- صفحه‌ی اصلی (دو تب: آلارم‌ها / تنظیمات)
@Composable
private fun Home(onLogout: () -> Unit) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    var tab by remember { mutableStateOf(0) }
    var items by remember { mutableStateOf(Scheduler.parse(Store.scheduleJson(ctx))) }
    var present by remember { mutableStateOf<Boolean?>(null) }
    var now by remember { mutableStateOf(System.currentTimeMillis()) }
    var refreshing by remember { mutableStateOf(false) }
    var rev by remember { mutableStateOf(0) } // بازترسیم بعد از تغییر سوئیچ‌ها
    var avatar by remember { mutableStateOf(Avatar.load(ctx)) }
    var checkInMs by remember { mutableStateOf<Long?>(null) }
    val notifPerm = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { rev++ }
    var granting by remember { mutableStateOf(false) }
    val attempted = remember { mutableSetOf<String>() }

    /** اجازه‌ی بعدیِ داده‌نشده را درخواست می‌کند (هر اجازه در هر اجرا یک بار؛ تا کاربر رد کرد، حلقه نشود). */
    fun grantNext() {
        val next = Perms.missing(ctx).firstOrNull { it !in attempted }
        if (next == null) { granting = false; return }
        attempted.add(next)
        val pkg = Uri.parse("package:" + ctx.packageName)
        try {
            when (next) {
                Perms.NOTIF -> if (Build.VERSION.SDK_INT >= 33) notifPerm.launch(Manifest.permission.POST_NOTIFICATIONS)
                Perms.EXACT -> if (Build.VERSION.SDK_INT >= 31) ctx.startActivity(Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM).setData(pkg))
                Perms.BATTERY -> ctx.startActivity(Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).setData(pkg))
                Perms.FULLSCREEN -> if (Build.VERSION.SDK_INT >= 34) ctx.startActivity(Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT).setData(pkg))
            }
        } catch (e: Exception) { /* بعضی گوشی‌ها این صفحه را ندارند؛ به اجازه‌ی بعدی می‌رویم */ rev++ }
    }

    // برگشت از صفحه‌ی اجازه‌ها ⇒ وضعیت تازه و رفتن به اجازه‌ی بعدی
    androidx.compose.runtime.DisposableEffect(Unit) {
        val owner = (ctx as ComponentActivity)
        val obs = androidx.lifecycle.LifecycleEventObserver { _, e -> if (e == androidx.lifecycle.Lifecycle.Event.ON_RESUME) rev++ }
        owner.lifecycle.addObserver(obs)
        onDispose { owner.lifecycle.removeObserver(obs) }
    }
    LaunchedEffect(rev) { if (granting) grantNext() }

    fun reload() {
        scope.launch {
            refreshing = true
            try {
                withContext(Dispatchers.IO) {
                    Scheduler.refresh(ctx)
                    val t = Store.token(ctx)
                    if (t != null) try {
                        val j = Api.presence(t); val p = j.optBoolean("present", false)
                        Store.saveLastPresence(ctx, p); present = p
                        checkInMs = j.optString("checkInAt", "").let { if (it.isBlank()) null else try { java.time.Instant.parse(it).toEpochMilli() } catch (e: Exception) { null } }
                    } catch (ignored: Exception) { }
                    // سرویس زنگ فوری فقط هنگام حضور (آفلاین ⇒ فقط وضعیت کمتر از ۲۰ دقیقه) + زمان‌بندی بررسی بعدی
                    Presence.apply(ctx, Presence.cached(ctx))
                    Avatar.sync(ctx)
                }
                if (Store.token(ctx) == null) { onLogout(); return@launch }
                items = try { Scheduler.parse(Store.scheduleJson(ctx)) } catch (e: Exception) { emptyList() }
                avatar = Avatar.load(ctx)
            } catch (e: Exception) {
                // خطای غیرمنتظره‌ی دریافت اطلاعات نباید برنامه را ببندد
            } finally {
                refreshing = false
            }
        }
    }

    LaunchedEffect(Unit) {
        granting = true
        grantNext()
        reload()
        while (true) { delay(30_000); now = System.currentTimeMillis() }
    }

    Column(Modifier.fillMaxSize()) {
        Box(Modifier.weight(1f).fillMaxWidth()) {
            if (tab == 0) AlarmsTab(items, present, now, refreshing, rev, avatar, checkInMs, onReload = { reload() }, onChanged = { rev++ }, onGrant = { attempted.clear(); granting = true; grantNext() })
            else if (tab == 1) TasksTab()
            else SettingsTab(rev, onChanged = { rev++ }, onLogout = onLogout)
        }
        BottomBar(tab) { tab = it }
    }
}

/** نوار پایین به رنگ ریل پنل (نیلی)؛ تب فعال با کپسول روشن و برچسب کهربایی. */
@Composable
private fun BottomBar(tab: Int, onSelect: (Int) -> Unit) {
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(topStart = 26.dp, topEnd = 26.dp)).background(Rail).padding(horizontal = 14.dp, vertical = 10.dp),
        horizontalArrangement = Arrangement.SpaceEvenly,
    ) {
        for ((i, p) in listOf("⏰" to "آلارم‌ها", "✅" to "تسک‌ها", "⚙️" to "تنظیمات").withIndex()) {
            val sel = tab == i
            Column(
                Modifier.weight(1f).padding(horizontal = 4.dp).clip(RoundedCornerShape(18.dp)).background(if (sel) Color.White.copy(alpha = 0.14f) else Color.Transparent)
                    .clickable { onSelect(i) }.padding(vertical = 7.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Text(p.first, fontSize = 21.sp)
                Text(p.second, fontSize = 12.sp, fontWeight = if (sel) FontWeight.ExtraBold else FontWeight.Normal, color = if (sel) AccentHi else Color(0xFFD6D3F2), maxLines = 1)
            }
        }
    }
}

// ---------------------------------------------------------------- اجزای مشترک
@Composable
private fun AvatarCircle(bmp: android.graphics.Bitmap?, name: String, size: Dp, border: Color) {
    Box(Modifier.size(size).clip(CircleShape).border(2.5.dp, border, CircleShape).background(Brush.linearGradient(listOf(Purple, Teal))), contentAlignment = Alignment.Center) {
        if (bmp != null) Image(bmp.asImageBitmap(), null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop)
        else Text(name.trim().take(1), fontSize = (size.value * 0.42f).sp, fontWeight = FontWeight.ExtraBold, color = Color.White)
    }
}

private fun durationText(ms: Long): String {
    val m = (ms / 60000).coerceAtLeast(0); val h = m / 60; val mm = m % 60
    return (if (h > 0) "$h:${mm.toString().padStart(2, '0')}" else "$mm دقیقه").fa()
}

private fun dayLabel(date: String): String {
    val today = java.time.LocalDate.now(Scheduler.ZONE).toString()
    val tomorrow = java.time.LocalDate.now(Scheduler.ZONE).plusDays(1).toString()
    return when (date) { today -> "امروز"; tomorrow -> "فردا"; else -> "پس‌فردا" }
}

/** سرتیتر نیلی صفحه‌ها (مثل پنل برند ورود پنل). */
@Composable
private fun HeroBox(modifier: Modifier = Modifier, content: @Composable () -> Unit) {
    Box(
        modifier.fillMaxWidth()
            .shadow(14.dp, RoundedCornerShape(30.dp), ambientColor = Brand.copy(alpha = 0.3f), spotColor = Brand.copy(alpha = 0.45f))
            .clip(RoundedCornerShape(30.dp)).background(heroBrush()).heroGlow(),
    ) { content() }
}

@Composable
private fun SettingRow(emoji: String, tone: Color, title: String, subtitle: String?, onClick: (() -> Unit)? = null, trailing: @Composable RowScope.() -> Unit = {}) {
    val base = Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.55f))
    Row((if (onClick != null) base.clickable { onClick() } else base).padding(horizontal = 12.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
        ToneIcon(emoji, tone, 40.dp)
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            Text(title, fontSize = 14.sp, fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.onSurface, maxLines = 1, overflow = TextOverflow.Ellipsis)
            if (subtitle != null) Text(subtitle, fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
        trailing()
    }
}

@Composable
private fun Section(title: String, subtitle: String?, content: @Composable () -> Unit) {
    PCard {
        Column(Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
                SectionTitle(title)
                if (subtitle != null) Text(subtitle, fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            content()
        }
    }
}

// ---------------------------------------------------------------- تب آلارم‌ها
@Composable
private fun AlarmsTab(items: List<AlarmItem>, present: Boolean?, now: Long, refreshing: Boolean, rev: Int, avatar: android.graphics.Bitmap?, checkInMs: Long?, onReload: () -> Unit, onChanged: () -> Unit, onGrant: () -> Unit) {
    val ctx = LocalContext.current
    var skip by remember(rev) { mutableStateOf(Scheduler.skippedToday(ctx)) }
    val next = remember(items, now, rev) { Scheduler.next(ctx) }
    val upcoming = remember(items, now) { items.filter { it.epochMs > now - 60_000 } }
    val byDay = remember(upcoming) { upcoming.groupBy { it.date } }
    val missing = remember(rev) { Perms.missing(ctx) }
    val canRing = remember(rev, items) { Store.canRing(ctx) }
    var ringDialog by remember { mutableStateOf(false) }
    val todayStr = java.time.LocalDate.now(Scheduler.ZONE).toString()
    val workEnd = remember(items) { items.firstOrNull { it.kind == "work_end" && it.date == todayStr }?.epochMs }
    if (ringDialog) RingDialog(onDismiss = { ringDialog = false })

    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(horizontal = 16.dp, vertical = 14.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
        item { Hero(present, refreshing, next, now, avatar, onReload) }
        if (missing.isNotEmpty()) item {
            PCard {
                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        ToneIcon("🔐", Orange, 42.dp)
                        Spacer(Modifier.width(12.dp))
                        Column(Modifier.weight(1f)) {
                            Text("برای اینکه آلارم‌ها همیشه بخورند", fontWeight = FontWeight.ExtraBold, fontSize = 14.sp, color = MaterialTheme.colorScheme.onSurface)
                            Text("اجازه‌های داده‌نشده: " + missing.joinToString("، ") { Perms.label(it) }, fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                    PButton("اعطای اجازه‌ها", onGrant, Modifier.fillMaxWidth(), container = Accent, content = Ink, height = 46.dp)
                }
            }
        }
        if (present == true && checkInMs != null) item { StatsCard(checkInMs, workEnd, now, false) }
        else if (Store.isOwner(ctx)) item { StatsCard(now - 200 * 60_000L, workEnd ?: (now + 160 * 60_000L), now, true) }
        if (canRing) item { RingCard { ringDialog = true } }
        item {
            PCard {
                Row(Modifier.padding(horizontal = 14.dp, vertical = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                    ToneIcon("🌴", Purple, 42.dp)
                    Spacer(Modifier.width(12.dp))
                    Column(Modifier.weight(1f)) {
                        Text("امروز آلارم نخور", fontWeight = FontWeight.Bold, fontSize = 14.sp, color = MaterialTheme.colorScheme.onSurface)
                        Text(if (skip) "آلارم‌های امروز بی‌صدا شده؛ فردا خودکار برمی‌گردد" else "مثلاً مرخصی یا جلسه‌ی بیرون", fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    }
                    Switch(checked = skip, onCheckedChange = { skip = it; Scheduler.setSkipToday(ctx, it); onChanged() }, colors = appSwitch())
                }
            }
        }
        if (upcoming.isEmpty()) {
            item {
                PCard {
                    Column(Modifier.fillMaxWidth().padding(28.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                        Text("🌙", fontSize = 40.sp)
                        Spacer(Modifier.height(8.dp))
                        Text("آلارمی برای ۳ روز آینده نیست", fontWeight = FontWeight.Bold, fontSize = 15.sp, color = MaterialTheme.colorScheme.onSurface)
                        Text("روز تعطیل است یا زمان‌بندی خودکار در پنل خاموش است", fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.Center)
                    }
                }
            }
        } else {
            for ((date, list) in byDay) {
                item {
                    val isToday = dayLabel(date) == "امروز"
                    Row(Modifier.padding(top = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                        Badge(dayLabel(date), if (isToday) Brand else BrandText, solid = isToday)
                        Spacer(Modifier.width(8.dp))
                        Box(Modifier.weight(1f).height(1.dp).background(CardBorder))
                    }
                }
                item {
                    PCard {
                        for ((i, a) in list.withIndex()) {
                            if (i > 0) Box(Modifier.fillMaxWidth().padding(horizontal = 14.dp).height(1.dp).background(CardBorder))
                            AlarmLine(a, rev, onChanged)
                        }
                    }
                }
            }
        }
        item { Spacer(Modifier.height(4.dp)) }
    }
}

@Composable
private fun Hero(present: Boolean?, refreshing: Boolean, next: AlarmItem?, now: Long, avatar: android.graphics.Bitmap?, onReload: () -> Unit) {
    val ctx = LocalContext.current
    val name = Store.userName(ctx)
    // اسم‌های بلند کوچک‌تر و حداکثر در دو خط نمایش داده می‌شوند؛ هیچ‌وقت کارت را به هم نمی‌ریزند
    val nameSize = when { name.length > 22 -> 16.sp; name.length > 16 -> 18.sp; name.length > 11 -> 21.sp; else -> 24.sp }
    HeroBox {
        Column(Modifier.padding(20.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                AvatarCircle(avatar, name, 56.dp, Color.White.copy(alpha = 0.9f))
                Spacer(Modifier.width(12.dp))
                Column(Modifier.weight(1f)) {
                    Text("${greeting()} 👋", fontSize = 13.sp, color = Color.White.copy(alpha = 0.8f), maxLines = 1)
                    Text(name, fontSize = nameSize, lineHeight = nameSize * 1.3f, fontWeight = FontWeight.ExtraBold, color = Color.White, maxLines = 2, overflow = TextOverflow.Ellipsis)
                }
                Spacer(Modifier.width(10.dp))
                Box(Modifier.size(44.dp).clip(CircleShape).background(Color.White.copy(alpha = 0.18f)).clickable { onReload() }, contentAlignment = Alignment.Center) {
                    Text(if (refreshing) "…" else "↻", fontSize = 22.sp, color = Color.White)
                }
            }
            Spacer(Modifier.height(12.dp))
            val (txt, dot) = when (present) {
                true -> "الان در شرکت هستید" to Color(0xFF3DDC97)
                false -> "الان در شرکت نیستید؛ آلارم نمی‌خورد" to Color(0xFFB8B3E8)
                null -> (if (refreshing) "در حال به‌روزرسانی…" else "وضعیت نامشخص") to Color(0xFFB8B3E8)
            }
            Row(Modifier.clip(RoundedCornerShape(50)).background(Color.White.copy(alpha = 0.14f)).padding(horizontal = 12.dp, vertical = 5.dp), verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.size(9.dp).clip(CircleShape).background(dot))
                Spacer(Modifier.width(7.dp))
                Text(txt, fontSize = 12.sp, color = Color.White, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            Spacer(Modifier.height(20.dp))
            if (next == null) {
                Text("😴", fontSize = 36.sp)
                Spacer(Modifier.height(4.dp))
                Text("آلارم فعالی ندارید", color = Color.White, fontSize = 19.sp, fontWeight = FontWeight.ExtraBold)
                Text("سوئیچ آلارم‌ها را در لیست پایین روشن کنید", color = Color.White.copy(alpha = 0.8f), fontSize = 13.sp)
            } else {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    ToneIcon(kindEmoji(next.kind), Color.White, 44.dp)
                    Spacer(Modifier.width(12.dp))
                    Column(Modifier.weight(1f)) {
                        Text("آلارم بعدی", color = Color.White.copy(alpha = 0.8f), fontSize = 12.sp)
                        Text(if (next.kind == "custom") next.title else kindLabel(next.kind), color = Color.White, fontSize = 18.sp, fontWeight = FontWeight.ExtraBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                }
                Spacer(Modifier.height(6.dp))
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
                    Text(next.time.fa(), color = Color.White, fontSize = 60.sp, fontWeight = FontWeight.ExtraBold, maxLines = 1)
                    Box(Modifier.clip(RoundedCornerShape(50)).background(Accent).padding(horizontal = 14.dp, vertical = 7.dp)) {
                        Text(remaining(next.epochMs - now), color = Ink, fontSize = 12.sp, fontWeight = FontWeight.ExtraBold, maxLines = 1)
                    }
                }
            }
        }
    }
}

/** کارت «امروز من»: ساعت ورود، مدت کار و مانده تا پایان کار + نوار پیشرفت (مثل کاشی‌های آمار پنل). */
@Composable
private fun StatsCard(checkIn: Long, workEnd: Long?, now: Long, demo: Boolean) {
    val inText = java.time.Instant.ofEpochMilli(checkIn).atZone(Scheduler.ZONE).toLocalTime().toString().take(5).fa()
    val worked = now - checkIn
    val left = if (workEnd != null) workEnd - now else null
    val frac = if (workEnd != null && workEnd > checkIn) ((now - checkIn).toFloat() / (workEnd - checkIn).toFloat()).coerceIn(0f, 1f) else 0f
    PCard {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            SectionTitle("امروز من") { if (demo) DemoBadge() }
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                StatTile("🟢", "ورود", inText, Green, Modifier.weight(1f))
                StatTile("⏱", "مدت کار", durationText(worked), Blue, Modifier.weight(1f))
                StatTile("🏁", "تا پایان کار", if (left != null && left > 0) durationText(left) else "—", Orange, Modifier.weight(1f))
            }
            if (workEnd != null) {
                Box(Modifier.fillMaxWidth().height(10.dp).clip(RoundedCornerShape(50)).background(MaterialTheme.colorScheme.surfaceVariant)) {
                    Box(Modifier.fillMaxWidth(frac).height(10.dp).clip(RoundedCornerShape(50)).background(Brush.horizontalGradient(listOf(Green, Accent))))
                }
                Text("${(frac * 100).toInt()}٪ از روز کاری گذشته".fa(), fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
    }
}

/** فقط برای مالک/ادمین: زنگ فوری به همه‌ی همکاران حاضر. */
@Composable
private fun RingCard(onClick: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().shadow(8.dp, CardShape, ambientColor = RedSolid.copy(alpha = 0.3f), spotColor = RedSolid.copy(alpha = 0.4f)).clip(CardShape)
            .background(Brush.linearGradient(listOf(RedSolid, Color(0xFFE8663D)))).clickable { onClick() }.padding(16.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.size(50.dp).clip(CircleShape).background(Color.White.copy(alpha = 0.2f)), contentAlignment = Alignment.Center) { Text("🚨", fontSize = 25.sp) }
        Spacer(Modifier.width(14.dp))
        Column(Modifier.weight(1f)) {
            Text("زنگ فوری", fontSize = 17.sp, fontWeight = FontWeight.ExtraBold, color = Color.White)
            Text("به گوشی همه‌ی همکاران حاضر در شرکت زنگ می‌زند", fontSize = 12.sp, color = Color.White.copy(alpha = 0.9f), maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
        Text("‹", fontSize = 30.sp, color = Color.White)
    }
}

@Composable
private fun RingDialog(onDismiss: () -> Unit) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    var title by remember { mutableStateOf("جلسه‌ی فوری") }
    var body by remember { mutableStateOf("لطفاً همه به اتاق جلسه بیایید") }
    var sending by remember { mutableStateOf(false) }
    AlertDialog(
        onDismissRequest = { if (!sending) onDismiss() },
        containerColor = MaterialTheme.colorScheme.surface,
        shape = RoundedCornerShape(26.dp),
        title = { Text("🚨 زنگ فوری", fontWeight = FontWeight.ExtraBold) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("پیام زیر همین حالا روی گوشی همه‌ی همکارانِ حاضر در شرکت زنگ می‌خورد.", fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                OutlinedTextField(value = title, onValueChange = { title = it.take(60) }, label = { Text("عنوان") }, singleLine = true, shape = RoundedCornerShape(14.dp), modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = body, onValueChange = { body = it.take(120) }, label = { Text("توضیح (اختیاری)") }, shape = RoundedCornerShape(14.dp), modifier = Modifier.fillMaxWidth())
            }
        },
        confirmButton = {
            Button(
                enabled = !sending && title.isNotBlank(), shape = RoundedCornerShape(20.dp), colors = ButtonDefaults.buttonColors(containerColor = RedSolid, contentColor = Color.White),
                onClick = {
                    sending = true
                    scope.launch {
                        val msg = withContext(Dispatchers.IO) {
                            try { val j = Api.ring(Store.token(ctx) ?: "", title, body); "زنگ برای ${j.optInt("recipients", 0)} نفر ارسال شد".fa() }
                            catch (e: ApiException) { e.message }
                            catch (e: Exception) { "ارتباط با سرور برقرار نشد" }
                        }
                        Toast.makeText(ctx, msg, Toast.LENGTH_LONG).show()
                        sending = false; onDismiss()
                    }
                },
            ) { Text(if (sending) "در حال ارسال…" else "همین حالا زنگ بزن", fontWeight = FontWeight.Bold) }
        },
        dismissButton = { TextButton(onClick = { if (!sending) onDismiss() }) { Text("انصراف") } },
    )
}

/** یک ردیف آلارم داخل کارتِ روز. */
@Composable
private fun AlarmLine(a: AlarmItem, rev: Int, onChanged: () -> Unit) {
    val ctx = LocalContext.current
    var on by remember(a.kind, rev) { mutableStateOf(Store.isEnabled(ctx, a.kind)) }
    val tone = kindTone(a.kind)
    Row(Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 12.dp), verticalAlignment = Alignment.CenterVertically) {
        ToneIcon(kindEmoji(a.kind), tone, 44.dp)
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            Text(if (a.kind == "custom") a.title else kindLabel(a.kind), fontWeight = FontWeight.Bold, fontSize = 15.sp, color = if (on) MaterialTheme.colorScheme.onSurface else Hint, maxLines = 2, overflow = TextOverflow.Ellipsis)
            if (a.kind == "custom" && a.body.isNotBlank()) Text(a.body, fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
        Spacer(Modifier.width(8.dp))
        Box(Modifier.clip(RoundedCornerShape(12.dp)).background(if (on) BrandSoft else Color.Transparent).padding(horizontal = 10.dp, vertical = 5.dp)) {
            Text(a.time.fa(), fontSize = 18.sp, fontWeight = FontWeight.ExtraBold, color = if (on) BrandText else Hint, maxLines = 1)
        }
        Spacer(Modifier.width(6.dp))
        Switch(checked = on, onCheckedChange = { on = it; Store.setEnabled(ctx, a.kind, it); Scheduler.rescheduleAll(ctx); onChanged() }, colors = appSwitch())
    }
}

// ---------------------------------------------------------------- تب تسک‌ها
private data class TaskRow(val id: Long, val title: String, val urgent: Boolean, val description: String, val status: String)

@Composable
private fun TasksTab() {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    var loading by remember { mutableStateOf(true) }
    var demo by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var open by remember { mutableStateOf<List<TaskRow>>(emptyList()) }
    var done by remember { mutableStateOf<List<TaskRow>>(emptyList()) }

    fun parse(j: JSONObject) {
        demo = j.optBoolean("demo", false)
        val o = j.optJSONArray("open"); val d = j.optJSONArray("done")
        open = (0 until (o?.length() ?: 0)).map { val t = o!!.getJSONObject(it); TaskRow(t.optLong("id"), t.optString("title"), t.optBoolean("urgent"), t.optString("description"), "open") }
        done = (0 until (d?.length() ?: 0)).map { val t = d!!.getJSONObject(it); TaskRow(t.optLong("id"), t.optString("title"), false, "", t.optString("status", "done")) }
    }
    fun load() {
        scope.launch {
            loading = true; error = null
            val r = withContext(Dispatchers.IO) { try { Api.tasks(Store.token(ctx) ?: "") } catch (e: ApiException) { null } catch (e: Exception) { null } }
            if (r == null) error = "دریافت تسک‌ها ممکن نشد؛ اینترنت را بررسی کنید." else parse(r)
            loading = false
        }
    }
    LaunchedEffect(Unit) { load() }

    fun act(t: TaskRow, finish: Boolean) {
        if (demo) { if (finish) { open = open - t; done = listOf(t.copy(status = "done")) + done } else { done = done - t; open = open + t.copy(status = "open") }; return }
        scope.launch {
            val msg = withContext(Dispatchers.IO) {
                try { if (finish) Api.taskDone(Store.token(ctx) ?: "", t.id) else Api.taskUndo(Store.token(ctx) ?: "", t.id); null }
                catch (e: ApiException) { e.message } catch (e: Exception) { "ارتباط با سرور برقرار نشد" }
            }
            if (msg != null) Toast.makeText(ctx, msg, Toast.LENGTH_LONG).show()
            load()
        }
    }

    val total = open.size + done.size
    val doneCount = done.count { it.status == "done" }
    val frac = if (total > 0) doneCount.toFloat() / total else 0f

    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(horizontal = 16.dp, vertical = 14.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
        item {
            HeroBox {
                Column(Modifier.padding(22.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text("تسک‌های امروز", fontSize = 22.sp, fontWeight = FontWeight.ExtraBold, color = Color.White, maxLines = 1)
                        if (demo) { Spacer(Modifier.width(10.dp)); DemoBadge() }
                    }
                    Spacer(Modifier.height(4.dp))
                    Text(if (total == 0) "برای امروز تسکی ثبت نشده" else "$doneCount از $total انجام شده".fa(), fontSize = 14.sp, color = Color.White.copy(alpha = 0.85f))
                    Spacer(Modifier.height(14.dp))
                    Box(Modifier.fillMaxWidth().height(12.dp).clip(RoundedCornerShape(50)).background(Color.White.copy(alpha = 0.22f))) {
                        Box(Modifier.fillMaxWidth(frac).height(12.dp).clip(RoundedCornerShape(50)).background(Brush.horizontalGradient(listOf(Green, AccentHi))))
                    }
                }
            }
        }
        if (demo) item { Text("این بخش نمونه‌ی ظاهری است تا قابلیت را ببینید. تسک‌های واقعی همکاران در پنل ثبت می‌شود و برای خودشان اینجا می‌آید.", fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant) }
        if (error != null) item { Text(error!!, fontSize = 13.sp, color = Red) }
        if (loading && open.isEmpty() && done.isEmpty()) item { Text("در حال دریافت…", fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurfaceVariant) }
        if (!loading && error == null && open.isEmpty() && done.isEmpty()) item {
            PCard {
                Column(Modifier.fillMaxWidth().padding(28.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                    Text("🎯", fontSize = 40.sp)
                    Spacer(Modifier.height(8.dp))
                    Text("تسکی برای امروز نیست", fontWeight = FontWeight.Bold, fontSize = 15.sp, color = MaterialTheme.colorScheme.onSurface)
                    Text("برنامه‌ی هفتگی‌تان را در پنل یا بات ثبت کنید", fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        }
        if (open.isNotEmpty()) item {
            PCard {
                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    SectionTitle("در انتظار انجام") { Badge(open.size.toString().fa(), Orange) }
                    Spacer(Modifier.height(6.dp))
                    for (t in open) {
                        Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).clickable { act(t, true) }.padding(vertical = 10.dp, horizontal = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                            Box(Modifier.size(30.dp).clip(CircleShape).border(2.dp, Green, CircleShape))
                            Spacer(Modifier.width(12.dp))
                            Column(Modifier.weight(1f)) {
                                Text(t.title, fontSize = 15.sp, fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.onSurface, maxLines = 3, overflow = TextOverflow.Ellipsis)
                                if (t.description.isNotBlank()) Text(t.description, fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 2, overflow = TextOverflow.Ellipsis)
                            }
                            if (t.urgent) { Spacer(Modifier.width(8.dp)); Badge("🔥 فوری", Red) }
                        }
                    }
                }
            }
        }
        if (done.isNotEmpty()) item {
            PCard {
                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    SectionTitle("انجام‌شده") { Badge(done.size.toString().fa(), Green) }
                    Spacer(Modifier.height(6.dp))
                    for (t in done) {
                        Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).clickable { act(t, false) }.padding(vertical = 10.dp, horizontal = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                            Box(Modifier.size(30.dp).clip(CircleShape).background(Green), contentAlignment = Alignment.Center) { Text(if (t.status == "done") "✓" else if (t.status == "partial") "◐" else "✕", fontSize = 15.sp, color = Color.White, fontWeight = FontWeight.Bold) }
                            Spacer(Modifier.width(12.dp))
                            Text(t.title, Modifier.weight(1f), fontSize = 15.sp, color = MaterialTheme.colorScheme.onSurfaceVariant, textDecoration = TextDecoration.LineThrough, maxLines = 3, overflow = TextOverflow.Ellipsis)
                        }
                    }
                }
            }
        }
        item { Spacer(Modifier.height(4.dp)) }
    }
}

// ---------------------------------------------------------------- تب تنظیمات
@Composable
private fun SettingsTab(rev: Int, onChanged: () -> Unit, onLogout: () -> Unit) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    var pickGroup by remember { mutableStateOf<List<String>>(emptyList()) } // خالی = آهنگ عمومی
    var pre by remember { mutableStateOf(Store.preMinutes(ctx)) }
    val ringPick = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) { r ->
        if (r.resultCode == Activity.RESULT_OK) {
            val uri: Uri? = if (Build.VERSION.SDK_INT >= 33) r.data?.getParcelableExtra(RingtoneManager.EXTRA_RINGTONE_PICKED_URI, Uri::class.java)
            else @Suppress("DEPRECATION") r.data?.getParcelableExtra(RingtoneManager.EXTRA_RINGTONE_PICKED_URI)
            if (pickGroup.isEmpty()) Store.setRingtone(ctx, uri?.toString()) else pickGroup.forEach { Store.setRingtoneFor(ctx, it, uri?.toString()) }
            onChanged()
        }
    }
    val exactOk = remember(rev) { Scheduler.canExact(ctx) }
    val name = Store.userName(ctx)

    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(horizontal = 16.dp, vertical = 14.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
        item {
            PCard {
                Row(Modifier.padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
                    AvatarCircle(remember(rev) { Avatar.load(ctx) }, name, 64.dp, BrandText)
                    Spacer(Modifier.width(14.dp))
                    Column(Modifier.weight(1f)) {
                        Text(name, fontSize = if (name.length > 16) 17.sp else 20.sp, fontWeight = FontWeight.ExtraBold, color = MaterialTheme.colorScheme.onSurface, maxLines = 2, overflow = TextOverflow.Ellipsis)
                        Text("متصل به بات تلگرام شرکت", fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            }
        }

        item {
            Section("پیش‌آگاهی", "چند دقیقه قبل از هر آلارم یک اعلان آرام می‌آید") {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    for (m in listOf(0, 2, 5, 10)) {
                        val sel = pre == m
                        Box(
                            Modifier.weight(1f).clip(RoundedCornerShape(14.dp)).background(if (sel) Brand else MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.6f))
                                .clickable { pre = m; Store.setPreMinutes(ctx, m); Scheduler.rescheduleAll(ctx) }.padding(vertical = 11.dp),
                            contentAlignment = Alignment.Center,
                        ) { Text(if (m == 0) "خاموش" else "$m دقیقه".fa(), fontSize = 12.sp, fontWeight = FontWeight.Bold, color = if (sel) Color.White else MaterialTheme.colorScheme.onSurface, maxLines = 1) }
                    }
                }
            }
        }

        item {
            Section("صدای آلارم", "یک آهنگ آرام از آهنگ‌های خود گوشی به‌طور پیش‌فرض انتخاب شده؛ هر چه خواستید عوض کنید") {
                val groups = listOf(
                    Triple("🎵", "همه‌ی آلارم‌ها", emptyList<String>()),
                    Triple("☕", "استراحت", listOf("break_start", "break_end")),
                    Triple("🍽", "ناهار", listOf("lunch_start", "lunch_end")),
                    Triple("🏁", "پایان کار", listOf("work_end")),
                    Triple("📣", "آلارم مدیر", listOf("custom")),
                )
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    for ((emoji, label, kinds) in groups) {
                        val own = remember(rev) { if (kinds.isEmpty()) Store.ringtone(ctx) else Store.rawRingtoneFor(ctx, kinds[0]) }
                        val effective = own ?: Store.ringtone(ctx) ?: Tones.defaultUri(ctx)
                        val toneName = remember(rev, effective) { Tones.title(ctx, effective) }
                        SettingRow(emoji, if (kinds.isEmpty()) Purple else kindTone(kinds[0]), label, toneName + if (own == null) " · پیش‌فرض" else "", onClick = {
                            pickGroup = kinds
                            ringPick.launch(Intent(RingtoneManager.ACTION_RINGTONE_PICKER).putExtra(RingtoneManager.EXTRA_RINGTONE_TYPE, RingtoneManager.TYPE_ALARM).putExtra(RingtoneManager.EXTRA_RINGTONE_SHOW_SILENT, false)
                                .putExtra(RingtoneManager.EXTRA_RINGTONE_EXISTING_URI, effective?.let { Uri.parse(it) }))
                        }) {
                            Box(Modifier.size(38.dp).clip(CircleShape).background(Brand).clickable { Tones.preview(ctx, effective) }, contentAlignment = Alignment.Center) { Text("▶", fontSize = 14.sp, color = Color.White) }
                            if (own != null) {
                                Spacer(Modifier.width(6.dp))
                                Box(Modifier.size(38.dp).clip(CircleShape).background(MaterialTheme.colorScheme.surface).clickable {
                                    if (kinds.isEmpty()) Store.setRingtone(ctx, null) else kinds.forEach { Store.setRingtoneFor(ctx, it, null) }
                                    onChanged()
                                }, contentAlignment = Alignment.Center) { Text("↺", fontSize = 18.sp, color = MaterialTheme.colorScheme.onSurfaceVariant) }
                            }
                        }
                    }
                }
            }
        }

        item {
            Section("زنگ فوری مدیر", "وقتی مالک یا ادمین زنگ فوری بزند، اگر در شرکت باشید گوشی‌تان زنگ می‌خورد") {
                var live by remember(rev) { mutableStateOf(Store.liveOn(ctx)) }
                SettingRow("🚨", Red, "دریافت زنگ فوری", "فقط وقتی در شرکت هستید یک اعلان کوچک در نوار بالا می‌ماند") {
                    Switch(checked = live, onCheckedChange = {
                        live = it; Store.setLiveOn(ctx, it)
                        if (it) scope.launch(Dispatchers.IO) { try { Presence.apply(ctx, Presence.check(ctx)) } catch (e: Exception) { } } else LiveService.stop(ctx)
                    }, colors = appSwitch())
                }
            }
        }

        item {
            Section("ظاهر", null) {
                SettingRow("🌙", Purple, "حالت تیره", "پیش‌فرض روشن است") {
                    Switch(checked = ThemeState.dark, onCheckedChange = { ThemeState.dark = it; Store.setDark(ctx, it) }, colors = appSwitch())
                }
            }
        }

        item {
            Section("آزمایش و پایداری", "برای اینکه آلارم‌ها همیشه بخورند") {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    SettingRow("🔔", Teal, "آزمایش آلارم", "همین حالا یک آلارم نمونه بزن؛ با «قطع صدا» در بالای صفحه خاموشش کنید", onClick = {
                        androidx.core.content.ContextCompat.startForegroundService(ctx, Intent(ctx, AlarmService::class.java).putExtra("title", "آزمایش آلارم").putExtra("body", "اگر این را می‌شنوید، همه‌چیز درست است"))
                    })
                    if (!exactOk) {
                        SettingRow("⏱", Orange, "اجازه‌ی آلارم دقیق", "برای زمان‌بندی دقیق لازم است؛ اجازه را روشن کنید", onClick = {
                            if (Build.VERSION.SDK_INT >= 31) { try { ctx.startActivity(Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM).setData(Uri.parse("package:" + ctx.packageName))) } catch (e: Exception) { } }
                        })
                    }
                    SettingRow("🔋", Green, "بهینه‌سازی باتری", "آن را برای این برنامه خاموش کنید تا آلارم‌ها قطع نشوند", onClick = {
                        try { ctx.startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)) } catch (e: Exception) { }
                    })
                }
            }
        }

        item {
            PCard {
                Row(
                    Modifier.fillMaxWidth().clickable {
                        scope.launch { withContext(Dispatchers.IO) { try { Store.token(ctx)?.let { Api.logout(it) } } catch (e: Exception) { }; Presence.cancel(ctx); Avatar.clear(ctx); Store.clearLogin(ctx); try { Scheduler.rescheduleAll(ctx) } catch (e: Exception) { } }; onLogout() }
                    }.padding(16.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    ToneIcon("🚪", Red, 40.dp)
                    Spacer(Modifier.width(12.dp))
                    Text("خروج از حساب", Modifier.weight(1f), fontSize = 14.sp, fontWeight = FontWeight.Bold, color = Red, maxLines = 1)
                }
            }
        }
        item {
            Column(Modifier.fillMaxWidth().padding(bottom = 12.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                Text("آلارم فراز · نسخه‌ی ۲", fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.fillMaxWidth(), textAlign = TextAlign.Center)
                Text(
                    "Created by Erfan Etesami", fontSize = 12.sp, fontWeight = FontWeight.Bold,
                    color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.Center, modifier = Modifier.padding(top = 6.dp),
                )
                Text(
                    "linkedin.com/in/erfanetesamii", fontSize = 12.sp, color = BrandText, textAlign = TextAlign.Center,
                    textDecoration = androidx.compose.ui.text.style.TextDecoration.Underline,
                    modifier = Modifier
                        .clickable { try { ctx.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("https://www.linkedin.com/in/erfanetesamii/"))) } catch (e: Exception) { } }
                        .padding(vertical = 8.dp, horizontal = 12.dp),
                )
            }
        }
    }
}
