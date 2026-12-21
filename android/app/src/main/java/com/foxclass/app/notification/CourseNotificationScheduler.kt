package com.foxclass.app.notification

import android.app.AlarmManager
import android.app.job.JobInfo
import android.app.job.JobScheduler
import android.app.PendingIntent
import android.content.ComponentName
import android.content.Context
import android.content.Intent

/** Inexact backup wake-up for course boundaries; no exact-alarm permission is requested. */
class CourseNotificationScheduler(private val context: Context) {
    fun scheduleAt(triggerAtMillis: Long) {
        val alarmManager = context.getSystemService(AlarmManager::class.java) ?: return
        val trigger = triggerAtMillis.coerceAtLeast(System.currentTimeMillis() + 1_000L)
        runCatching {
            alarmManager.setAndAllowWhileIdle(
                AlarmManager.RTC_WAKEUP,
                trigger,
                pendingIntent(),
            )
        }
        runCatching {
            val delay = (trigger - System.currentTimeMillis()).coerceAtLeast(1_000L)
            val job = JobInfo.Builder(JOB_ID, ComponentName(context, NotificationJobService::class.java))
                .setPersisted(true)
                .setMinimumLatency(delay)
                .build()
            context.getSystemService(JobScheduler::class.java)?.schedule(job)
        }
    }

    fun cancel() {
        val alarmManager = context.getSystemService(AlarmManager::class.java) ?: return
        runCatching { alarmManager.cancel(pendingIntent()) }
        runCatching { context.getSystemService(JobScheduler::class.java)?.cancel(JOB_ID) }
    }

    private fun pendingIntent(): PendingIntent = PendingIntent.getBroadcast(
        context,
        REQUEST_CODE,
        Intent(context, CourseNotificationReceiver::class.java)
            .setAction(CourseNotificationReceiver.ACTION_REEVALUATE),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )

    private companion object {
        const val REQUEST_CODE = 0x5845
        const val JOB_ID = 0x5846
    }
}
