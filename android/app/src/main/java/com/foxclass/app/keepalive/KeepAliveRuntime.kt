package com.foxclass.app.keepalive

import android.content.Context
import android.graphics.PixelFormat
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.provider.Settings
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.widget.FrameLayout
import androidx.core.app.NotificationManagerCompat

data class KeepAliveStatus(
    val enabled: Boolean,
    val overlayGranted: Boolean,
    val batteryOptimizationIgnored: Boolean,
    val notificationsEnabled: Boolean,
)

/**
 * Optional keep-alive support. Disabled by default; every operation degrades when permission
 * is missing. The tiny overlay is never focusable or touchable.
 */
class KeepAliveRuntime private constructor(context: Context) {
    private val appContext = context.applicationContext
    private val prefs = appContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    private val mainHandler = Handler(Looper.getMainLooper())
    private var overlayView: View? = null

    fun isEnabled(): Boolean = prefs.getBoolean(KEY_ENABLED, false)

    fun setEnabled(enabled: Boolean) {
        prefs.edit().putBoolean(KEY_ENABLED, enabled).commit()
        apply()
    }

    fun status(): KeepAliveStatus = KeepAliveStatus(
        enabled = isEnabled(),
        overlayGranted = canDraw(),
        batteryOptimizationIgnored = isIgnoringBatteryOptimizations(),
        notificationsEnabled = notificationsEnabled(),
    )

    fun canDraw(): Boolean = runCatching { Settings.canDrawOverlays(appContext) }.getOrDefault(false)

    fun isIgnoringBatteryOptimizations(): Boolean = runCatching {
        val power = appContext.getSystemService(PowerManager::class.java) ?: return false
        power.isIgnoringBatteryOptimizations(appContext.packageName)
    }.getOrDefault(false)

    fun notificationsEnabled(): Boolean = runCatching {
        NotificationManagerCompat.from(appContext).areNotificationsEnabled()
    }.getOrDefault(false)

    /** Idempotent apply after boot, setting toggle, or returning from a permission screen. */
    fun apply() {
        if (!isEnabled()) {
            hideOverlay()
            return
        }
        if (!canDraw()) {
            hideOverlay()
            return
        }
        showOverlay()
    }

    private fun showOverlay() {
        mainHandler.post {
            if (overlayView != null) return@post
            val windowManager = appContext.getSystemService(WindowManager::class.java) ?: return@post
            val view = FrameLayout(appContext).apply {
                alpha = 0.01f
                isClickable = false
                isFocusable = false
                setBackgroundColor(0x00000000)
            }
            val params = WindowManager.LayoutParams(
                SIZE_PX,
                SIZE_PX,
                WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                    WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE or
                    WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL or
                    WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
                PixelFormat.TRANSLUCENT,
            ).apply {
                gravity = Gravity.TOP or Gravity.START
                x = 0
                y = 0
            }
            runCatching {
                windowManager.addView(view, params)
                overlayView = view
            }
        }
    }

    private fun hideOverlay() {
        mainHandler.post {
            val current = overlayView ?: return@post
            overlayView = null
            runCatching {
                appContext.getSystemService(WindowManager::class.java)?.removeView(current)
            }
        }
    }

    companion object {
        private const val PREFS_NAME = "foxclass_keepalive_v1"
        private const val KEY_ENABLED = "enabled"
        private const val SIZE_PX = 1

        @Volatile
        private var instance: KeepAliveRuntime? = null

        fun get(context: Context): KeepAliveRuntime {
            val existing = instance
            if (existing != null) return existing
            synchronized(this) {
                val current = instance
                if (current != null) return current
                val created = KeepAliveRuntime(context)
                instance = created
                return created
            }
        }
    }
}
