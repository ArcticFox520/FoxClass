package com.foxclass.app.notification

import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import androidx.core.app.ServiceCompat

/**
 * Foreground service that keeps the single notification updated across boundaries while a
 * course is current/upcoming. It sleeps until the next computed change and stops when nothing
 * is left today; alarms cover process death and the next day.
 */
class CourseNotificationService : Service() {
    private val handler = Handler(Looper.getMainLooper())
    private val tick = object : Runnable {
        override fun run() {
            val delay = try {
                NotificationRuntime.get(applicationContext).reevaluate(manageService = false)
            } catch (_: Throwable) {
                null
            }
            if (delay == null) {
                stopForegroundNow()
                stopSelf()
            } else {
                handler.postDelayed(this, delay)
            }
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val title = intent?.getStringExtra(EXTRA_TITLE)
        val body = intent?.getStringExtra(EXTRA_BODY)
        if (title.isNullOrBlank() || body.isNullOrBlank()) {
            stopSelf()
            return START_NOT_STICKY
        }
        val notification = CourseNotificationManager.build(this, title, body)
        try {
            ServiceCompat.startForeground(
                this,
                CourseNotificationManager.NOTIFICATION_ID,
                notification,
                foregroundServiceType(),
            )
        } catch (_: Throwable) {
            // Background FGS start restrictions: degrade to the scheduled alarm path.
            stopSelf()
            return START_NOT_STICKY
        }
        handler.removeCallbacks(tick)
        handler.post(tick)
        return START_STICKY
    }

    override fun onDestroy() {
        handler.removeCallbacks(tick)
        super.onDestroy()
    }

    private fun stopForegroundNow() {
        runCatching {
            ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
        }
    }

    private fun foregroundServiceType(): Int =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
        } else {
            0
        }

    companion object {
        const val EXTRA_TITLE = "foxclass_notification_title"
        const val EXTRA_BODY = "foxclass_notification_body"
    }
}
