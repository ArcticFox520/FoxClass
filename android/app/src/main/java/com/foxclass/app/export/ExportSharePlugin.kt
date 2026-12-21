package com.foxclass.app.export

import android.content.Intent
import androidx.core.content.FileProvider
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import java.io.File

/** Writes user-triggered, already-sanitized text exports into app cache and opens the share sheet. */
@CapacitorPlugin(name = "ExportSharePlugin")
class ExportSharePlugin : Plugin() {
    @PluginMethod
    fun shareTextFile(call: PluginCall) {
        val fileName = call.getString("fileName")?.trim().orEmpty()
        val mimeType = call.getString("mimeType")?.trim().orEmpty()
        val content = call.getString("content") ?: ""
        val title = call.getString("title")?.trim().orEmpty().ifBlank { "FoxClass 导出" }
        if (!isSafeFileName(fileName)) {
            call.reject("导出文件名无效", "VALIDATION")
            return
        }
        if (mimeType !in ALLOWED_MIME_TYPES) {
            call.reject("不支持的导出类型", "VALIDATION")
            return
        }
        if (content.isEmpty() || content.length > MAX_CONTENT_CHARS) {
            call.reject("导出内容为空或过大", "VALIDATION")
            return
        }
        val activity = getActivity()
        if (activity == null) {
            call.reject("导出需要前台页面", "NOT_SUPPORTED")
            return
        }
        try {
            val directory = File(context.cacheDir, EXPORTS_DIR).apply { mkdirs() }
            val cutoff = System.currentTimeMillis() - RETENTION_MS
            directory.listFiles()?.forEach { old ->
                if (old.isFile && old.lastModified() < cutoff) old.delete()
            }
            val file = File(directory, fileName)
            file.writeText(content, Charsets.UTF_8)
            val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", file)
            val send = Intent(Intent.ACTION_SEND).apply {
                type = mimeType
                putExtra(Intent.EXTRA_STREAM, uri)
                putExtra(Intent.EXTRA_SUBJECT, fileName)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            val chooser = Intent.createChooser(send, title)
            activity.runOnUiThread {
                try {
                    activity.startActivity(chooser)
                    call.resolve(JSObject().put("shared", true))
                } catch (_: Throwable) {
                    call.reject("无法打开分享面板", "NOT_SUPPORTED")
                }
            }
        } catch (_: Throwable) {
            call.reject("导出失败，请稍后重试", "STORAGE")
        }
    }

    private fun isSafeFileName(value: String): Boolean =
        value.isNotEmpty() &&
            value.length <= 96 &&
            value.matches(Regex("[A-Za-z0-9][A-Za-z0-9._-]*")) &&
            !value.contains("..")

    companion object {
        private const val EXPORTS_DIR = "exports"
        private const val RETENTION_MS = 24L * 60 * 60 * 1000
        private const val MAX_CONTENT_CHARS = 2_000_000
        private val ALLOWED_MIME_TYPES = setOf(
            "application/json",
            "text/plain",
            "text/csv",
        )
    }
}
