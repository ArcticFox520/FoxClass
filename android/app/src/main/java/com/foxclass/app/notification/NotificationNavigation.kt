package com.foxclass.app.notification

import android.content.Intent

/**
 * Single in-process handoff for notification taps. Pending state survives until JS consumes it;
 * when the activity is already alive, an attached listener notifies the WebView immediately.
 */
object NotificationNavigation {
    const val EXTRA_OPEN_SCHEDULE = "com.foxclass.app.extra.OPEN_SCHEDULE"

    @Volatile
    private var pending = false

    @Volatile
    private var listener: (() -> Unit)? = null

    @Synchronized
    fun handleIntent(intent: Intent?) {
        if (intent?.getBooleanExtra(EXTRA_OPEN_SCHEDULE, false) == true) {
            intent.removeExtra(EXTRA_OPEN_SCHEDULE)
            markOpen()
        }
    }

    @Synchronized
    fun markOpen() {
        pending = true
        val current = listener
        if (current != null) {
            runCatching { current() }
        }
    }

    @Synchronized
    fun setListener(newListener: (() -> Unit)?) {
        listener = newListener
    }

    @Synchronized
    fun clearListener(target: (() -> Unit)?) {
        if (listener === target) listener = null
    }

    @Synchronized
    fun consumePending(): Boolean {
        val value = pending
        pending = false
        return value
    }
}
