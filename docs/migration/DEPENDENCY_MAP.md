# 依赖与调用链图谱（阶段 1）

> 路径简写：`M = XingClass/android/app/src/main/java/com/xingclass/app`，`T = XingClass/android/app/src/test/java/com/xingclass/app`。
> 覆盖：旧工程内部模块依赖、关键调用链、第三方依赖与许可证、构建/发布依赖、3.0 新增依赖方向约束。

## 1. 模块依赖图

```text
                        ┌──────────────────────────────┐
                        │ MainActivity / XingClassRoot │
                        │  ui/screens/* / ui/components│
                        └──────────────┬───────────────┘
                                       │ ViewModel 构造注入
             ┌─────────────────────────┼─────────────────────────┐
             ▼                         ▼                         ▼
     RootViewModel            ScheduleViewModel           LoginViewModel / SettingsViewModel
             │                         │                         │
             └──────────────┬──────────┴──────────┬──────────────┘
                            ▼                     ▼
                   AuthManager / CourseRepository / SettingsRepository / DiagnosticsRepository
                            │                     │
             ┌──────────────┴───────────┐         │
             ▼                          ▼         ▼
     DataSourceRegistry        CourseCache / File store / SharedPreferences
             │
             ├─ ChaoxingDataSource ─ ChaoxingAuthProvider ─ ChaoxingApiClient ─ OkHttp + CookieJar
             │                         └─ ChaoxingCourseProvider ─ RemoteDataSource ─ Parser/Mapper/Merger
             │
             └─ CquetDataSource ─ CquetAuthProvider ─ CquetApiClient ─ OkHttp + CookieJar
                                   └─ CquetCourseProvider ─ HTML Parser

     NotificationCoordinator ─ CourseNotificationCalculator┬─ CourseNotificationManager/Scheduler/Service
     KeepAliveManager ─ OverlayKeepAlive / BatteryOptimizationManager / BootReceiver
     Security: CredentialStore / EncryptedCookieStore ─ KeystoreSecureStorage ─ Android Keystore
     Core: AppClock/AppError/AppResult/Logger/DiagnosticsLog/LogSanitizer
```

依赖规则（旧版实际存在但部分被破坏）：

- 依赖方向总体为 `UI → ViewModel → Domain 接口/状态 → Data/Security 实现`；`domain` 应不依赖具体数据源，但 `domain/auth/AuthManager` 依赖 `CourseDataSource` 抽象，`domain/model/Course` 使用 `kotlinx.serialization`。
- `ui` 通过接口访问业务，但 `ui/root/RootViewModel` 注入 `startup: suspend () -> Unit`（迁移逻辑），`ui/util/ExportSharing`、`SettingsViewModel` 直接依赖 `Context`/Activity/系统 API。
- `data` 是装配与协议实现集中区；`di/AppContainer` 是唯一对象装配点（手工 DI）。
- `notification`/`keepalive` 属于平台能力层，依赖数据访问接口与 Android SDK；`XingClassApp`/Receivers 作为后台入口。
- 源码包名/字符串、通知 action/extra、SharedPreferences/日志/导出文件名均硬编码 `xingclass` 或 `com.xingclass.app`；新工程需统一改为 `foxclass`/`com.foxclass.app`。

## 2. 关键调用链

### 2.1 启动到课表

```text
XingClassApp.onCreate
  ├─ DefaultAppContainer(context)
  ├─ keepAliveManager.applyFromSettings()
  └─ applicationScope: legacyMigration.migrate(); notificationCoordinator.onAppStarted()
MainActivity.onCreate
  ├─ handleIntent (EXTRA_FOCUS_TODAY)
  ├─ request POST_NOTIFICATIONS (Android 13+，一次)
  └─ setContent -> XingClassRoot
       └─ RootViewModel.bootstrap()
            ├─ startup() = legacyMigration.migrate()（异常吞掉）
            ├─ authManager.savedUsername()
            └─ authManager.bootstrap()
                 ├─ hasLocalSession? -> checkSession() -> VALID/INVALID/UNKNOWN/ABSENT
                 ├─ INVALID/ABSENT -> recoverOrFallbackLocked / attemptRecoveryLocked
                 └─ 结果 UNAUTHENTICATED -> LOGIN；其余 -> SCHEDULE
       └─ ScheduleRoute -> ScheduleViewModel.init
            ├─ 读 authManager.state（CACHED_ONLY 同步）
            ├─ courseRepository.getCachedCourses() -> FileCourseCacheStore.read()
            └─ refreshCourses(null) -> 远端 fetchWeek -> 写缓存 -> onCoursesChanged -> 通知重评估
```

### 2.2 登录与凭据

```text
LoginScreen -> LoginViewModel
  ├─ 密码表单 -> AuthManager.loginWithPassword(username, password)
  │    └─ activeSource.authProvider.loginWithPassword()
  │         └─ ChaoxingApiClient.login -> POST fanyalogin (AES/CBC/Base64)
  │    └─ 成功 -> credentials.save(StoredCredential(password)) -> AuthState.AUTHENTICATED
  ├─ 验证码表单 -> requestLoginCode(username) / loginWithSmsCode(username, code)
  │    └─ CquetAuthProvider/CquetApiClient -> SSO OAuth + deviceCode + 发码/登录 + jw 握手
  │    └─ 成功 -> 保存 username + METHOD_SMS（不保存密码/验证码）
  └─ 切换数据源 -> AuthManager.switchDataSource(id) -> activeSource.setActiveSource
```

### 2.3 会话失效与自动恢复

```text
CourseRepositoryImpl.refreshCourses(targetWeek)
  ├─ source.courseProvider.fetchWeek(targetWeek)
  ├─ 若 Failure(SessionExpired):
  │    ├─ authManager.recoverAfterExpiry()
  │    │    ├─ state=EXPIRED; authProvider.clearSession()
  │    │    └─ attemptRecoveryLocked(): 检查预算/凭据/调用 loginWithPassword
  │    ├─ 成功 -> 重试 fetchWeek 一次
  │    └─ 再失败/SessionExpired -> 不重试；缓存保留；CACHED_ONLY + 一次性提示
  └─ 其他 Failure -> 缓存不动，返回失败
```

旧版恢复预算：`automaticallyAttemptUsed` 进程内一次，手动登录/有效会话检查/登出/重登/切源后重置；只对保存了 username+password 且 `supportsAutomaticRecovery=true` 的源生效（当前仅学习通）。CQUET 不支持密码登录/自动恢复。

### 2.4 通知/保活

```text
App 启动 / BootReceiver / 闹钟 Receiver / 缓存变化 / 设置变化
  └─ CourseNotificationCoordinator.reevaluate() (Mutex 串行)
       ├─ SettingsRepository.notificationsEnabled 检查
       ├─ CourseNotificationManager.isEnabled() 检查系统权限
       ├─ CourseRepository.getCurrentWeekCourses()（active source 当前周快照）
       ├─ CourseNotificationCalculator.calculate(now)
       ├─ Manager.show/cancel + Scheduler.scheduleAt(nextChangeAt)
       └─ 必要时启动/停止 CourseNotificationService（固定通知 ID 前台服务）
```

保活：`XingClassApp.onCreate`/`BootReceiver`/`SettingsViewModel` 调 `KeepAliveManager.applyFromSettings()` → 有悬浮窗权限则显示 `OverlayKeepAlive` 1px 窗口；电池优化/自启动仅提供系统设置跳转，不保证后台常驻。

### 2.5 设置/导出/退出

```text
SettingsViewModel
  ├─ 主题/通知/保活 -> SettingsRepository（SharedPreferences）
  ├─ 登录密钥 -> ChaoxingKey.normalize/isValid -> SettingsRepository.setCryptoKey
  ├─ 诊断导出 -> DiagnosticsRepositoryImpl.exportLogs/exportCourses
  │                  -> ExportSharing.write + FileProvider + ACTION_SEND
  ├─ 清除缓存 -> CourseRepository.clearCourses()（当前 active source）
  ├─ 退出登录 -> AuthManager.logout()（当前源会话+凭据）
  │              -> CourseRepository.clearCourses()（尽力，异常不阻塞）
  └─ 权限/账号标签刷新
```

## 3. 第三方与构建依赖

| 依赖 | 版本 | 用途 | 许可证（公开信息） | 备注 |
|---|---|---|---|---|
| AndroidX Core KTX | 1.15.0 | Android 基础 Kotlin 扩展 | Apache-2.0 | |
| AndroidX Activity Compose | 1.9.3 | Compose 宿主/edge-to-edge | Apache-2.0 | |
| AndroidX Lifecycle | 2.8.7 | ViewModel/生命周期/StateFlow | Apache-2.0 | |
| Compose BOM / UI / Material3 / Icons | 2024.12.01 | Compose UI | Apache-2.0 | 3.0 不再使用 Compose 作为主 UI |
| kotlinx-coroutines-android | 1.9.0 | 协程 | Apache-2.0 | |
| kotlinx-serialization-json | 1.7.3 | JSON 序列化 | Apache-2.0 | 3.0 Kotlin Native 侧仍需 |
| OkHttp | 4.12.0 | HTTP + CookieJar | Apache-2.0 | 可继续用于 Native 数据源 |
| AndroidX Security Crypto | 1.1.0-alpha06 | Keystore + EncryptedSharedPreferences | Apache-2.0 | 维护模式；3.0 需评估替代/使用自有 Keystore 封装 |
| JUnit | 4.13.2 | JVM 测试 | EPL-1.0 | 新工程 JS 测试将引入 Vitest 等，需审查许可证 |
| MockWebServer | 4.12.0 | 网络测试 | Apache-2.0 | 仅测试 |
| AGP / Kotlin / Gradle | 8.7.3 / 2.0.21 / 8.11.1 | 构建 | Apache-2.0 等 | 新工程按 Capacitor/Android 兼容版本重新锁定 |

- 旧工程无 SQLite/Room、无 Hilt、无 Navigation、无 WorkManager、无 Compose UI 测试库、无节点 Web 构建链。
- 3.0 预计新增：Node/Vite（前端构建）、Capacitor（容器）、JS 测试框架（建议 Vitest）、SQLite 访问方案（待阶段 3 验证：社区插件或自研薄原生插件）、必要的 Capacitor 官方插件（文件/分享/设备信息等）。新增依赖前需检查维护状态、许可证、权限和 arm64-v8a 兼容性，并提交 lockfile。
- 构建工具链需锁定：JDK 17、Android Platform 35、Build-Tools 35.0.0、Gradle/AGP/Capacitor 版本需在阶段 3 安装后验证。

## 4. 3.0 目标依赖方向约束

```text
Presentation (HTML/CSS/JS pages, components, controllers)
        │ 只调用 Application 用例/服务
        ▼
Application (session coordinator, import coordinator, semester/course use cases, notification plan sync)
        │
        ├──────────────► Domain (pure JS: semester/week, course/meeting, manual edit rules,
        │                       layout, merge/display, conflict engine, notification plan, errors)
        ▼
Data (Repository interfaces + SQLite implementations + source snapshot DTO validation)
        │
        ▼
Platform adapters (Capacitor/Native Bridge wrappers)
        │
        ▼
Native Kotlin plugins:
  - SchoolSourcePlugin (auth/network/cookie/credential silent relogin)
  - Secure credential/session storage (Keystore)
  - NotificationPlanPlugin (plan persistence + AlarmManager/service/boot)
  - KeepAlive / Permissions / Share / DeviceInfo
  - SQLite engine (if custom) or community plugin binding
```

规则：

1. Presentation 不得直接访问 HTTP、SQLite、Keystore、Android API。
2. Domain 不依赖 DOM、WebView、Capacitor、SQLite 驱动、Android SDK；可被 Node 测试直接运行。
3. Data 通过 Repository 暴露接口给 Application；数据源原始网络/认证留在 Native，JS 通过平台适配器获取规范化来源快照 DTO。
4. 敏感凭据/密码/Cookie 只存在于 Native 安全存储与 Native 内存；JS 不接收密码回显，不持久化敏感值。
5. 通知等系统能力由 Native 执行；JS 只生成/同步纯数据的通知计划，不依赖 WebView 存活或 JS 定时器。
6. 新工程不得引入旧 `xingclass` 包名/前缀、旧缓存格式兼容、旧 SharedPreferences key 或 `LegacyDataMigration` 依赖。
