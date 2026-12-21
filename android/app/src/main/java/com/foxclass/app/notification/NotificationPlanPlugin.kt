package com.foxclass.app.notification

import android.Manifest
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.app.NotificationManagerCompat
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback

@CapacitorPlugin(
    name = "NotificationPlanPlugin",
    permissions = [Permission(strings = [Manifest.permission.POST_NOTIFICATIONS], alias = "notifications")],
)
class NotificationPlanPlugin : Plugin() {
    private val runtime: NotificationRuntime
        get() = NotificationRuntime.get(context)

    private val navigationListener: () -> Unit = {
        notifyListeners(
            "notificationOpened",
            JSObject().put("target", "schedule").put("currentWeek", true),
            true,
        )
    }

    override fun load() {
        super.load()
        NotificationNavigation.setListener(navigationListener)
        Thread {
            runCatching { runtime.reevaluate(manageService = true) }
        }.start()
    }

    override fun handleOnDestroy() {
        NotificationNavigation.clearListener(navigationListener)
        super.handleOnDestroy()
    }

    @PluginMethod
    fun syncPlan(call: PluginCall) {
        val plan = call.getData().optJSONObject("plan")
        if (plan == null) {
            call.reject("通知计划无效", "VALIDATION")
            return
        }
        val json = plan.toString()
        try {
            NotificationPlans.parse(json)
        } catch (error: NotificationPlanException) {
            call.reject(error.message ?: "通知计划无效", "VALIDATION")
            return
        }
        try {
            runtime.savePlan(json)
            call.resolve(JSObject().put("ok", true))
        } catch (_: Throwable) {
            call.reject("通知计划保存失败", "STORAGE")
        }
    }

    @PluginMethod
    fun clearPlan(call: PluginCall) {
        runCatching { runtime.clearPlan() }
            .onSuccess { call.resolve(JSObject().put("ok", true)) }
            .onFailure { call.reject("清除通知计划失败", "STORAGE") }
    }

    @PluginMethod
    fun getPermissionStatus(call: PluginCall) {
        call.resolve(permissionPayload())
    }

    @PluginMethod
    fun requestPermission(call: PluginCall) {
        val granted = Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
            getPermissionState("notifications") == PermissionState.GRANTED
        if (granted) {
            call.resolve(permissionPayload())
        } else {
            requestPermissionForAlias("notifications", call, "notificationPermissionCallback")
        }
    }

    @PermissionCallback
    fun notificationPermissionCallback(call: PluginCall) {
        Thread {
            runCatching { runtime.reevaluate(manageService = true) }
        }.start()
        call.resolve(permissionPayload())
    }

    @PluginMethod
    fun openNotificationSettings(call: PluginCall) {
        try {
            val intent = Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                .putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            val activity = getActivity()
            if (activity != null) activity.startActivity(intent) else context.startActivity(intent)
            call.resolve(JSObject().put("opened", true))
        } catch (_: Throwable) {
            // Fallback to the standard app details screen.
            try {
                val fallback = Intent(
                    Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                    Uri.parse("package:${context.packageName}"),
                ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                val activity = getActivity()
                if (activity != null) activity.startActivity(fallback) else context.startActivity(fallback)
                call.resolve(JSObject().put("opened", true))
            } catch (_: Throwable) {
                call.reject("无法打开系统通知设置", "PERMISSION_DENIED")
            }
        }
    }

    @PluginMethod
    fun getPendingNavigation(call: PluginCall) {
        val pending = NotificationNavigation.consumePending()
        call.resolve(
            JSObject()
                .put("pending", pending)
                .put("target", "schedule")
                .put("currentWeek", true),
        )
    }

    @PluginMethod
    fun getStatus(call: PluginCall) {
        runCatching {
            call.resolve(runtime.status().toJson())
        }.onFailure {
            call.reject("无法读取通知状态", "UNKNOWN")
        }
    }

    private fun permissionPayload(): JSObject = JSObject().put(
        "notificationsEnabled",
        runCatching { NotificationManagerCompat.from(context).areNotificationsEnabled() }.getOrDefault(false),
    )
}
