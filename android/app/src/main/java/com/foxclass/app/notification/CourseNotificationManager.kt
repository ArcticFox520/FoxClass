package com.foxclass.app.notification

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import com.foxclass.app.MainActivity
import com.foxclass.app.R
import java.time.Instant
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter

/** Android presentation of the single fixed course notification. */
class CourseNotificationManager(private val context: Context) {
    init {
        ensureChannel(context)
    }

    fun isEnabled(): Boolean =
        runCatching { NotificationManagerCompat.from(context).areNotificationsEnabled() }
            .getOrDefault(false)

    fun content(plan: NotificationPlan, selection: NotificationSelection): Pair<String, String>? {
        val item = selection.item ?: return null
        val start = formatTime(item.startAt, plan.timezoneOffsetMinutes)
        val end = formatTime(item.endAt, plan.timezoneOffsetMinutes)
        val title = if (selection.kind == NotificationKind.CURRENT) {
            context.getString(R.string.notification_current_title, item.title)
        } else {
            context.getString(R.string.notification_upcoming_title, item.title)
        }
        val time = if (selection.kind == NotificationKind.CURRENT && end.isNotBlank()) {
            "$start - $end"
        } else {
            start
        }
        val parts = listOfNotNull(
            time.takeIf { it.isNotBlank() },
            item.location?.takeIf { it.isNotBlank() },
            item.teacher?.takeIf { it.isNotBlank() },
        )
        val body = parts.joinToString(" · ").ifBlank { item.title }
        return title to body
    }

    fun show(title: String, body: String): Boolean {
        if (!isEnabled()) return false
        return runCatching {
            NotificationManagerCompat.from(context).notify(
                NOTIFICATION_ID,
                build(context, title, body),
            )
            true
        }.getOrDefault(false)
    }

    fun cancel() {
        runCatching { NotificationManagerCompat.from(context).cancel(NOTIFICATION_ID) }
    }

    companion object {
        const val NOTIFICATION_ID = 0x5843
        const val CHANNEL_ID = "foxclass_course_schedule"
        private const val REQUEST_CODE = 0x5844
        private val clockFormatter = DateTimeFormatter.ofPattern("HH:mm")

        fun build(context: Context, title: String, body: String): Notification {
            ensureChannel(context)
            return NotificationCompat.Builder(context, CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_stat_course)
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(NotificationCompat.BigTextStyle().bigText(body))
                .setContentIntent(openScheduleIntent(context))
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setSilent(true)
                .setShowWhen(false)
                .setCategory(NotificationCompat.CATEGORY_STATUS)
                .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .build()
        }

        fun ensureChannel(context: Context) {
            val manager = context.getSystemService(NotificationManager::class.java) ?: return
            if (manager.getNotificationChannel(CHANNEL_ID) != null) return
            val channel = NotificationChannel(
                CHANNEL_ID,
                context.getString(R.string.notification_channel_name),
                NotificationManager.IMPORTANCE_LOW,
            ).apply {
                description = context.getString(R.string.notification_channel_description)
                setSound(null, null)
                enableVibration(false)
                enableLights(false)
                setShowBadge(false)
                lockscreenVisibility = Notification.VISIBILITY_PRIVATE
            }
            manager.createNotificationChannel(channel)
        }

        private fun openScheduleIntent(context: Context): PendingIntent {
            val intent = Intent(context, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
                putExtra(NotificationNavigation.EXTRA_OPEN_SCHEDULE, true)
            }
            return PendingIntent.getActivity(
                context,
                REQUEST_CODE,
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
        }

        private fun formatTime(epochMs: Long, offsetMinutes: Int): String = runCatching {
            Instant.ofEpochMilli(epochMs)
                .atOffset(ZoneOffset.ofTotalSeconds(offsetMinutes * 60))
                .format(clockFormatter)
        }.getOrDefault("")
    }
}
