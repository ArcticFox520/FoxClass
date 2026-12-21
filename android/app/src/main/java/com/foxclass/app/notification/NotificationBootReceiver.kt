package com.foxclass.app.notification

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import com.foxclass.app.keepalive.KeepAliveRuntime

/** Restores the persisted notification plan/optional keep-alive after boot or app update. */
class NotificationBootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val action = intent.action
        if (action != Intent.ACTION_BOOT_COMPLETED && action != Intent.ACTION_MY_PACKAGE_REPLACED) return
        val pending = goAsync()
        Thread {
            try {
                runCatching { KeepAliveRuntime.get(context).apply() }
                runCatching { NotificationRuntime.get(context).reevaluate(manageService = true) }
            } finally {
                pending.finish()
            }
        }.start()
    }
}
