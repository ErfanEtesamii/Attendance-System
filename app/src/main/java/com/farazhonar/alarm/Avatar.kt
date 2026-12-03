package com.farazhonar.alarm

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import java.io.File

/** عکس پروفایل کاربر: از سرور گرفته و در حافظه‌ی اپ نگه داشته می‌شود. */
object Avatar {
    private fun file(ctx: Context) = File(ctx.filesDir, "avatar.img")

    fun load(ctx: Context): Bitmap? = try { if (file(ctx).exists()) BitmapFactory.decodeFile(file(ctx).path) else null } catch (e: Exception) { null }

    /** روی ترد پس‌زمینه: اگر سرور عکس دارد دانلود، وگرنه فایل محلی پاک می‌شود. */
    fun sync(ctx: Context) {
        val token = Store.token(ctx) ?: return
        try {
            if (!Store.hasAvatar(ctx)) { file(ctx).delete(); return }
            val bytes = Api.avatar(token) ?: return
            file(ctx).writeBytes(bytes)
        } catch (e: Exception) { /* آفلاین: عکس قبلی می‌ماند */ }
    }

    fun clear(ctx: Context) { try { file(ctx).delete() } catch (e: Exception) { } }
}
