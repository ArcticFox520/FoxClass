package com.foxclass.app.notification

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** Alarm entry point: evaluate the persisted plan without opening the WebView. */
class CourseNotificationReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != ACTION_REEVALUATE) return
        val pending = goAsync()
        Thread {
            try {
                NotificationRuntime.get(context).reevaluate(manageService = true)
            } catch (_: Throwable) {
                // Never crash from a background alarm; the next boundary/app start retries.
            } finally {
                pending.finish()
            }
        }.start()
    }

    companion object {
        const val ACTION_REEVALUATE = "com.foxclass.app.action.REEVALUATE_COURSE_NOTIFICATION"
    }
}
