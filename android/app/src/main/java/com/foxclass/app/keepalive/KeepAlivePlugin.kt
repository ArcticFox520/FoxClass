package com.foxclass.app.keepalive

import android.annotation.SuppressLint
import android.content.Intent
import android.net.Uri
import android.provider.Settings
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

@CapacitorPlugin(name = "KeepAlivePlugin")
class KeepAlivePlugin : Plugin() {
    private val runtime: KeepAliveRuntime
        get() = KeepAliveRuntime.get(context)

    override fun load() {
        super.load()
        runCatching { runtime.apply() }
    }

    @PluginMethod
    fun getStatus(call: PluginCall) {
        runCatching {
            runtime.apply()
            val status = runtime.status()
            call.resolve(statusToJson(status))
        }.onFailure {
            call.reject("无法读取后台能力状态", "UNKNOWN")
        }
    }

    @PluginMethod
    fun setEnabled(call: PluginCall) {
        val enabled = call.getBoolean("enabled", false) ?: false
        runCatching {
            runtime.setEnabled(enabled)
            call.resolve(statusToJson(runtime.status()))
        }.onFailure {
            call.reject("无法更新后台保活设置", "UNKNOWN")
        }
    }

    @PluginMethod
    fun requestOverlayPermission(call: PluginCall) {
        try {
            val intent = Intent(
                Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                Uri.parse("package:${context.packageName}"),
            )
            startSettingsIntent(intent)
            call.resolve(JSObject().put("opened", true))
        } catch (_: Throwable) {
            call.reject("无法打开悬浮窗权限设置", "PERMISSION_DENIED")
        }
    }

    @SuppressLint("BatteryLife")
    @PluginMethod
    fun requestBatteryOptimizationExemption(call: PluginCall) {
        try {
            if (runtime.isIgnoringBatteryOptimizations()) {
                call.resolve(JSObject().put("opened", false).put("alreadyGranted", true))
                return
            }
            val direct = Intent(
                Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                Uri.parse("package:${context.packageName}"),
            )
            val opened = runCatching { startSettingsIntent(direct) }.isSuccess
            if (!opened) {
                startSettingsIntent(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS))
            }
            call.resolve(JSObject().put("opened", true))
        } catch (_: Throwable) {
            call.reject("无法打开电池优化设置", "PERMISSION_DENIED")
        }
    }

    @PluginMethod
    fun openAutostartSettings(call: PluginCall) {
        try {
            val intent = Intent(
                Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                Uri.parse("package:${context.packageName}"),
            )
            startSettingsIntent(intent)
            call.resolve(JSObject().put("opened", true))
        } catch (_: Throwable) {
            call.reject("无法打开应用设置", "PERMISSION_DENIED")
        }
    }

    private fun startSettingsIntent(intent: Intent) {
        val activity = getActivity()
        if (activity != null) {
            activity.startActivity(intent)
        } else {
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(intent)
        }
    }

    private fun statusToJson(status: KeepAliveStatus): JSObject = JSObject()
        .put("enabled", status.enabled)
        .put("overlayGranted", status.overlayGranted)
        .put("batteryOptimizationIgnored", status.batteryOptimizationIgnored)
        .put("notificationsEnabled", status.notificationsEnabled)
}
