package com.foxclass.app.notification

import android.content.Context
import android.content.Intent
import androidx.core.content.ContextCompat
import com.getcapacitor.JSObject
import org.json.JSONObject

/**
 * WebView-independent notification executor. The plan is the only persisted input; no account,
 * cookie or token is ever written here.
 */
class NotificationRuntime private constructor(context: Context) {
    private val appContext = context.applicationContext
    private val prefs = appContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    private val manager = CourseNotificationManager(appContext)
    private val scheduler = CourseNotificationScheduler(appContext)
    private val lock = Any()

    fun getPlanJson(): String? = prefs.getString(PLAN_KEY, null)

    fun savePlan(planJson: String): Long? {
        // Validate before persisting so corrupt/oversized input never reaches the executor.
        NotificationPlans.parse(planJson)
        synchronized(lock) {
            if (!prefs.edit().putString(PLAN_KEY, planJson).commit()) {
                throw IllegalStateException("notification plan commit failed")
            }
            return reevaluateLocked(manageService = true)
        }
    }

    fun clearPlan() {
        synchronized(lock) {
            prefs.edit().remove(PLAN_KEY).commit()
            cancelAll(stopService = true)
        }
    }

    fun reevaluate(manageService: Boolean): Long? = synchronized(lock) {
        reevaluateLocked(manageService)
    }

    private fun reevaluateLocked(manageService: Boolean): Long? {
        val json = prefs.getString(PLAN_KEY, null)
        if (json.isNullOrBlank()) {
            cancelAll(stopService = manageService)
            return null
        }
        val plan = runCatching { NotificationPlans.parse(json) }.getOrNull()
        if (plan == null) {
            cancelAll(stopService = manageService)
            return null
        }
        val now = System.currentTimeMillis()
        if (NotificationPlans.isExpired(plan, now) || plan.items.isEmpty()) {
            cancelAll(stopService = manageService)
            return null
        }
        if (!manager.isEnabled()) {
            cancelAll(stopService = manageService)
            return null
        }
        val selection = NotificationPlans.select(plan, now)
        val nextChangeAt = selection.nextChangeAt
        if (selection.kind == NotificationKind.NONE || nextChangeAt == null) {
            manager.cancel()
            val hasFutureItem = plan.items.any { it.startAt > now }
            if (hasFutureItem && nextChangeAt != null) {
                scheduler.scheduleAt(nextChangeAt)
            } else {
                scheduler.cancel()
            }
            if (manageService) stopService()
            return null
        }
        val content = manager.content(plan, selection)
        if (content == null) {
            cancelAll(stopService = manageService)
            return null
        }
        val shown = manager.show(content.first, content.second)
        scheduler.scheduleAt(nextChangeAt)
        if (manageService && shown) {
            startService(content.first, content.second)
        }
        val delay = (nextChangeAt - now).coerceAtLeast(1_000L)
        return if (manageService) delay else delay
    }

    private fun cancelAll(stopService: Boolean) {
        manager.cancel()
        scheduler.cancel()
        if (stopService) stopService()
    }

    private fun startService(title: String, body: String) {
        val intent = Intent(appContext, CourseNotificationService::class.java)
            .putExtra(CourseNotificationService.EXTRA_TITLE, title)
            .putExtra(CourseNotificationService.EXTRA_BODY, body)
        runCatching { ContextCompat.startForegroundService(appContext, intent) }
    }

    private fun stopService() {
        runCatching { appContext.stopService(Intent(appContext, CourseNotificationService::class.java)) }
    }

    fun status(now: Long = System.currentTimeMillis()): NotificationRuntimeStatus {
        val json = prefs.getString(PLAN_KEY, null)
        val plan = json?.let { runCatching { NotificationPlans.parse(it) }.getOrNull() }
        val enabled = runCatching { manager.isEnabled() }.getOrDefault(false)
        if (plan == null) {
            return NotificationRuntimeStatus(false, 0, NotificationKind.NONE, null, enabled)
        }
        val selection = NotificationPlans.select(plan, now)
        val expired = NotificationPlans.isExpired(plan, now)
        return NotificationRuntimeStatus(
            planLoaded = true,
            itemCount = plan.items.size,
            kind = if (expired) NotificationKind.NONE else selection.kind,
            nextChangeAt = if (expired) null else selection.nextChangeAt,
            notificationsEnabled = enabled,
        )
    }

    companion object {
        private const val PREFS_NAME = "foxclass_notification_plan_v1"
        private const val PLAN_KEY = "plan.v1"

        @Volatile
        private var instance: NotificationRuntime? = null

        fun get(context: Context): NotificationRuntime {
            val existing = instance
            if (existing != null) return existing
            synchronized(this) {
                val current = instance
                if (current != null) return current
                val created = NotificationRuntime(context)
                instance = created
                return created
            }
        }
    }
}

data class NotificationRuntimeStatus(
    val planLoaded: Boolean,
    val itemCount: Int,
    val kind: NotificationKind,
    val nextChangeAt: Long?,
    val notificationsEnabled: Boolean,
) {
    fun toJson(): JSObject = JSObject()
        .put("planLoaded", planLoaded)
        .put("itemCount", itemCount)
        .put("kind", kind.name)
        .put("nextChangeAt", nextChangeAt ?: JSONObject.NULL)
        .put("notificationsEnabled", notificationsEnabled)
}
