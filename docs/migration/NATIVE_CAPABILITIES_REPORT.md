# 原生能力验收报告（阶段 8）

> 日期：2026-12-17
> 结论：T8.01/T8.02/T8.03 的核心实现完成，前台通知、权限降级、当前周跳转、可选保活、导出分享与安全存储探针已验证；**真实系统重启/包替换恢复、真实账号静默重登尚未完整验证**，阶段 8 门禁记为“部分通过”。

## 1. 实现内容

### T8.01 通知计划 Native 执行器

- `notification/NotificationPlan.kt`：纯 Kotlin 计划解析/校验、当天课程选择、确定性重叠排序、过期判断。
- `notification/NotificationRuntime.kt`：计划持久化（应用私有 SharedPreferences，仅非敏感课程展示字段）、通知/闹钟评估与调度；`NONE` 状态保留下一本地午夜闹钟，不再错误取消后续提醒。
- `notification/CourseNotificationManager.kt`：固定通知 ID `22595`（0x5843）、低重要性静音渠道、`正在上课`/`下一节课` 文案、点击启动课表。
- `notification/CourseNotificationScheduler.kt` + `CourseNotificationReceiver.kt`：非精确 `setAndAllowWhileIdle` 闹钟 + persisted `JobScheduler`（`NotificationJobService`）双重唤醒，无 WebView 依赖。
- `notification/CourseNotificationService.kt`：前台服务，复用同一条通知；在下一课程边界更新，无当天课程后停止，闹钟负责下一天/进程重建。
- `notification/NotificationBootReceiver.kt`：`BOOT_COMPLETED` / `MY_PACKAGE_REPLACED` 恢复持久化计划与可选保活。
- `notification/NotificationPlanPlugin.kt`：`syncPlan`、`clearPlan`、`getPermissionStatus`、`requestPermission`、`openNotificationSettings`、`getPendingNavigation`、`getStatus`；Android 13+ 通知权限通过 Capacitor `@Permission` 请求；`notificationOpened` 事件与 pending navigation 双通道；设置页显示真实计划/下一提醒状态。
- `notification/NotificationNavigation.kt` + `MainActivity`：通知点击携带新包名 extra，前台/后台/冷启动均能通知 JS 跳回当前周课表。

JS 侧：
- `src/platform/native-capabilities.js` 提供 Notification/KeepAlive/ExportShare 客户端。
- `src/presentation/app.js` 使用 `buildNotificationPlan` 生成未来 60 天/学期结束计划（上限 1900 条，仅当前学期可见课程、非敏感字段），在课程/学期/导入/刷新变化后去抖同步；设置页提供通知开关、权限状态、计划状态与系统设置入口；开启通知时自动请求权限；通知点击自动回到当前周。
- `selectNotificationState` 与 Native 均只把**当天**课程作为当前/下一节，避免跨天错误显示。

### T8.02 / T8.03 平台能力

- `keepalive/KeepAliveRuntime.kt` + `KeepAlivePlugin.kt`：可选后台保活（默认关闭），1px 透明不可触悬浮窗、电池优化设置、自启动/应用设置入口；缺少权限自动隐藏/降级，不崩溃。
- `export/ExportSharePlugin.kt`：文件名白名单/内容大小/MIME 类型校验，缓存 `exports/` 写入，24 小时旧文件清理，FileProvider 临时授权分享；不记录内容。
- 设置页新增通知、后台、导出/诊断区；课程导出与诊断导出只包含非敏感字段。
- Manifest 只使用新包名组件/action/extra/authority，新增通知、前台服务、开机恢复、悬浮窗/电池优化权限声明；`file_paths.xml` 仅暴露 `cache/exports/`。
- Keystore 安全存储沿用 `SecureCredentialStore`/`NativeCredentialStore`；新增 debug 可用的原生安全存储探针，不改变凭据边界。

## 2. 验证证据

### 2.1 自动化

- JS：`node --test` **76/76 通过**（新增 `native-capabilities`、通知当天选择、表单/学期/刷新等测试）。
- Android JVM：**36 项测试，34 通过，2 项 Live 跳过，0 失败**（新增 `NotificationPlanTest`：校验、当天/下一节/午夜、重叠确定性、计划过期）。
- `pnpm build`、`cap sync android`、`assembleDebug` 成功。
- 最新 Debug APK SHA-256：`97e6f6459dc5d5ab3b12af29f34cad1da33cbb37695ce1081d941d2fcf8b36f2`。

### 2.2 真机（HUAWEI BMH-AN10，Android 12，424×892）

- 三个新插件注册并调用成功：`NotificationPlanPlugin` 权限状态 `notificationsEnabled=true`；`KeepAlivePlugin` 返回完整状态；`ExportSharePlugin` 可调用。
- 合成当前时段课程（标题 `Synthetic Notif Course`，非真实数据）同步计划后，系统通知栏出现固定 ID `22595`、标题“正在上课 · Synthetic Notif Course”；`dumpsys activity services` 显示 `CourseNotificationService` `isForeground=true foregroundId=22595`；`dumpsys alarm` 显示 `REEVALUATE_COURSE_NOTIFICATION` 非精确闹钟。
- 设置页关闭课程通知后通知被清除，重新开启后同一 ID 恢复；`notificationPermission`/设置持久化正常。
- 通过发送携带 `com.foxclass.app.extra.OPEN_SCHEDULE=true` 的 Activity Intent 模拟通知点击：前台从设置页跳回课表当前周（`route=schedule`, `selectedWeek=当前周`），pending navigation 消费后为 false。
- 保活：通过 `appops` 授权悬浮窗后 `overlayGranted=true`，开关启用/禁用和无权限状态均不崩溃，权限撤销后恢复降级；测试后关闭保活并撤销授权。
- 导出：设置页“导出课程数据”打开系统分享面板，缓存生成 `cache/exports/foxclass-courses-*.json`（804 bytes，合成数据）；返回后仍在设置页，随后清理导出缓存。
- 安全存储探针：写入 -> force-stop 重启 -> 读取匹配 -> 清除，全部通过；JS 未收到任何真实密码/Cookie/Token。
- 测试数据清理后重启应用：无学期、无课程、无残留通知；日志扫描无 FATAL/崩溃；未出现真实账号、Cookie、Token 测试数据。

### 2.3 真机未验证/限制

- **系统重启恢复未验证成功**：`adb reboot` 后系统 `BOOT_COMPLETED` 已发出，但 Huawei 设备未启动 `NotificationBootReceiver`（logcat 无本应用接收记录），应用进程未启动、通知未自动恢复；`adb install -r` 时系统日志显示 `shouldPreventSendBroadcast second BroadcastRecord{MY_PACKAGE_REPLACED}`（系统去重/拦截），因此包替换恢复也未取得通过证据。代码与 Manifest 已注册 `BOOT_COMPLETED` / `MY_PACKAGE_REPLACED`，但需在关闭 OEM 自启动限制或 AOSP 模拟器上复验。
- 真实账号的密码保存/静默重登全链路仍需通过 `FOXCLASS_*_TEST_*` 环境变量复验；合成单测与 AuthCoordinator 测试覆盖逻辑，不代表真实服务端已通过。
- 通知为 Android 非精确调度；未申请精确闹钟权限，系统休眠/OEM 省电可能延迟。前台服务使用 `specialUse` 类型，发布前需确认目标商店政策。
- 通知计划覆盖未来 14 天；超过后需重新打开应用同步，属于当前实现边界。
- 真实通知点击（从系统通知 shade 点击）未用物理点击验证；已通过等价 Intent 验证 Activity/JS 跳转链路。

## 3. 截图

- 设置页通知/后台/导出入口：`docs/migration/ui/settings-stage8.png`。

## 4. UI 2.0 同步修复（2026-12-17）

- 修复当天无当前/下一节课时错误取消次日闹钟的问题；`NONE` 现在会安排下一本地午夜闹钟，并通过 persisted `NotificationJobService` 增加重启/进程恢复冗余。
- 通知计划窗口扩展到 60 天/学期结束（上限 1900 条）；新增 `NotificationPlanPlugin.getStatus`，设置页展示真实计划条数与下一次提醒。
- 开启通知时自动请求系统权限（仅首次）；权限仍被拒绝时提示用户打开系统通知设置。
- 真机复验：当前课程显示通知；切换到无提醒时段后通知清除，`dumpsys alarm` 下一午夜时间与 `dumpsys jobscheduler` 任务均存在。系统重启/包替换恢复仍受 Huawei 限制，状态不变。
- 最新 APK SHA-256 见 `UI_2_0_REPORT.md`（`462531e152b1d273441e61cfff21960ffb1bd0c3bfd59753dec29e0c8f5e2bb4`）。
