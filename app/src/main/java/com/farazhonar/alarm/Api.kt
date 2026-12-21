package com.farazhonar.alarm

import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

class ApiException(val status: Int, override val message: String) : Exception(message)

/** ارتباط ساده با سرور حضور و غیاب (بدون کتابخانه‌ی اضافه). همه‌ی تابع‌ها باید روی ترد پس‌زمینه صدا زده شوند. */
object Api {
    private fun call(method: String, path: String, token: String?, body: JSONObject? = null, timeoutMs: Int = 8000): JSONObject {
        val conn = URL(BuildConfig.BASE_URL + path).openConnection() as HttpURLConnection
        try {
            conn.requestMethod = method
            conn.connectTimeout = timeoutMs
            conn.readTimeout = timeoutMs
            conn.setRequestProperty("Accept", "application/json")
            if (token != null) conn.setRequestProperty("Authorization", "Bearer $token")
            if (body != null) {
                conn.doOutput = true
                conn.setRequestProperty("Content-Type", "application/json; charset=utf-8")
                conn.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }
            }
            val status = conn.responseCode
            val stream = if (status in 200..299) conn.inputStream else conn.errorStream
            val text = stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() } ?: ""
            val json = try { JSONObject(text) } catch (ignored: Exception) {
                // پاسخ ۲۰۰ ولی غیر JSON (صفحه‌ی ورود وای‌فای/پروکسی): نباید «داده‌ی خالی» حساب شود (وگرنه «غایب» ثبت و برنامه‌ی آلارم پاک می‌شد)
                if (status in 200..299 && text.isNotBlank()) throw java.io.IOException("پاسخ غیر JSON از سرور ($status)")
                JSONObject()
            }
            if (status !in 200..299) throw ApiException(status, json.optString("error", "خطای سرور ($status)"))
            return json
        } finally {
            conn.disconnect()
        }
    }

    fun login(code: String, deviceName: String): JSONObject =
        call("POST", "/api/app/login", null, JSONObject().put("code", code).put("deviceName", deviceName))

    /** ورود بدون کد: درخواست جفت‌سازی (لینک بات تلگرام را برمی‌گرداند). */
    fun pairStart(deviceName: String): JSONObject = call("POST", "/api/app/pair/start", null, JSONObject().put("deviceName", deviceName))

    /** وضعیت جفت‌سازی: pending | approved (با token) | expired. */
    fun pairStatus(id: String): JSONObject = call("GET", "/api/app/pair/status?id=$id", null, timeoutMs = 6000)

    /** عکس پروفایل (بایت‌ها)؛ ثبت نشده ⇒ null. */
    fun avatar(token: String): ByteArray? {
        val conn = URL(BuildConfig.BASE_URL + "/api/app/avatar").openConnection() as HttpURLConnection
        try {
            conn.connectTimeout = 8000; conn.readTimeout = 12000
            conn.setRequestProperty("Authorization", "Bearer $token")
            if (conn.responseCode != 200) return null
            return conn.inputStream.use { it.readBytes() }
        } finally { conn.disconnect() }
    }

    /** زنگ فوری (فقط مالک/ادمین). */
    fun ring(token: String, title: String, body: String): JSONObject =
        call("POST", "/api/app/ring", token, JSONObject().put("title", title).put("body", body))

    /** دریافت زنگ فوری: سرور تا ۲۵ ثانیه پاسخ را نگه می‌دارد (long-poll). since=-1 ⇒ فقط همگام‌سازی. */
    fun rings(token: String, since: Long, waitSec: Int): JSONObject =
        call("GET", "/api/app/rings?since=$since&wait=$waitSec", token, timeoutMs = (waitSec + 10) * 1000)

    /** تسک‌های امروز؛ برای مالکِ بدون تسک demo=true (نمونه‌ی ظاهری). */
    fun tasks(token: String): JSONObject = call("GET", "/api/app/tasks", token)
    fun taskDone(token: String, id: Long): JSONObject = call("POST", "/api/app/tasks/done", token, JSONObject().put("taskId", id))
    fun taskUndo(token: String, id: Long): JSONObject = call("POST", "/api/app/tasks/undo", token, JSONObject().put("taskId", id))

    fun schedule(token: String): JSONObject = call("GET", "/api/app/schedule", token)

    /** در لحظه‌ی آلارم: مهلت کوتاه‌تر تا آلارم عقب نیفتد. */
    fun presence(token: String): JSONObject = call("GET", "/api/app/presence", token, timeoutMs = 6000)

    fun logout(token: String) { try { call("POST", "/api/app/logout", token, JSONObject()) } catch (ignored: Exception) { } }
}
