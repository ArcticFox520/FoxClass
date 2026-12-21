# 现有代码审计（阶段 1）

> 审计对象：`XingClass/android`（Kotlin + Jetpack Compose，1.3.0）。
> 方式：只读源码、配置、测试与文档；未修改旧工程。路径简写：`M = android/app/src/main/java/com/xingclass/app`，`T = android/app/src/test/java/com/xingclass/app`，相对 `XingClass/`。
> 注意：外部接口文档与源码严重不一致，且外部文档含敏感原值；详见本文件第 8 节与 `DECISIONS_REQUIRED.md`。

## 1. 工程结构概览

```text
XingClass/
├─ .github/workflows/          debug.yml / release.yml
├─ docs/                       API.md / BUILD.md / DATASOURCES.md
└─ android/
   ├─ build.gradle.kts, settings.gradle.kts, gradle.properties
   ├─ gradle/libs.versions.toml, wrapper/
   └─ app/
      ├─ build.gradle.kts, lint.xml, proguard-rules.pro
      └─ src/
         ├─ main/java/com/xingclass/app/
         │  ├─ MainActivity.kt, XingClassApp.kt
         │  ├─ core/           AppClock/AppError/AppResult/Logger/DiagnosticsLog/LogSanitizer
         │  ├─ di/             AppContainer.kt
         │  ├─ domain/         model/auth/datasource/notification/repository
         │  ├─ data/           local/remote/repository/datasource/mapper/diagnostics/remote/dto
         │  ├─ security/       KeystoreSecureStorage/CredentialStore/ChaoxingCrypto
         │  ├─ notification/   Manager/Coordinator/Scheduler/Receiver/Service
         │  ├─ keepalive/      KeepAliveManager/Overlay/Battery/BootReceiver
         │  └─ ui/             root/screens/components/schedule/theme/util
         ├─ main/res/          strings/theme/launcher icons/FileProvider xml
         └─ test/java/...      35 个测试/辅助文件，239 个 @Test
```

- 主源码：106 个 `.kt` 文件、11,356 行；测试：35 个 `.kt` 文件（33 个测试类 + 2 个辅助类）、4,361 行、239 个 `@Test`。
- 单 Activity + Compose 状态机，无 Navigation 组件、无 Hilt/KSP、无 Room/SQLite/DataStore/WorkManager/Robolectric。
- 包结构按 old README 的 `core/domain/data/security/notification/keepalive/ui/di` 分层，但层内存在遗留命名与职责混杂。

## 2. 分层与依赖方向

旧工程实际依赖方向：

```text
MainActivity / XingClassRoot
        │
        ▼
ViewModels (Root/Schedule/Login/Settings)
        │ 依赖接口与少量具体类型
        ▼
domain: model / auth / datasource / notification / repository
        ▲
        │ 实现
data: datasource(chaoxing,cquet) / remote / local / repository / mapper / diagnostics
        │
        ├─> security (Keystore / EncryptedSharedPreferences / AES)
        └─> Android SDK / OkHttp / kotlinx.serialization
notification / keepalive  ──> Android 系统组件 + 应用级容器
```

**存在的层次偏差**：

- `XingClassApp` 创建 `DefaultAppContainer`，直接触发 `LegacyDataMigration`、`notificationCoordinator`、`keepAliveManager`（`M/XingClassApp.kt:19-36`）。
- `ui/root/RootViewModel.kt:204-215` 的构造参数直接注入 `startup: suspend () -> Unit`（实际为迁移），把数据迁移混入 UI 层启动流程。
- `NotificationCoordinator` 直接依赖 `CourseRepository`、`SettingsRepository`、通知组件；`keepalive` 依赖 Android `Settings`/`WindowManager`。
- `CquetApiClient` 等网络实现直接依赖 `Logger` 与 `LogSanitizer`；日志脱敏靠调用者约定而非统一类型约束。
- `CourseRepositoryImpl` 在刷新成功后直接回调 `onCoursesChanged` 驱动通知；多源并存时该回调需要重构。
- `data/repository/SharedPreferencesSettingsRepository` 实现 `SettingsRepository` 同时持有 `StateFlow`，依赖具体 Android `Context`。
- `domain/model/Course.kt` 带 `@Serializable`，领域模型直接耦合序列化库；`CourseDeserializer` 校验依赖缓存层而非领域层。

## 3. 入口、组件与生命周期

- `XingClassApp.onCreate`（`M/XingClassApp.kt:19-36`）：创建容器、记录 `APP_STARTED`、应用保活、后台协程执行迁移与通知重评估，不打开 UI、不登录。
- `MainActivity`（`M/MainActivity.kt:15-55`）：edge-to-edge；处理通知 intent 的 `EXTRA_FOCUS_TODAY`；Android 13+ 启动即请求一次 `POST_NOTIFICATIONS`；`setContent { XingClassRoot }`。
- `XingClassRoot`（`M/ui/root/XingClassRoot.kt:45-97`）：按 `RootDestination` 渲染 Boot/Login/Schedule/Settings；以 `sessionKey` 为 key 重建子 ViewModel；主题与系统栏动态更新。
- 后台/系统入口：
  - `CourseNotificationService`：`START_STICKY` 前台服务，`specialUse`，与课程通知共用固定通知 ID；课程全部结束/关闭/权限丢失时停止。
  - `CourseNotificationReceiver`：`goAsync()` 后迁移 + 通知重评估。
  - `BootReceiver`：`BOOT_COMPLETED`/`MY_PACKAGE_REPLACED` 后迁移 + 保活 + 通知重评估。
  - `MainActivity` 的 `EXTRA_FOCUS_TODAY` 处理通知点击回跳。
- 关键状态流：`AuthManager.state/events` → `RootViewModel`/`ScheduleViewModel`；`SettingsRepository` StateFlows → `RootViewModel`/`SettingsViewModel`；`CourseRepository` 查询缓存/远端 → `ScheduleViewModel`/`NotificationCoordinator`。
- 没有进程级后台网络定时器；刷新由页面打开/手动触发；通知重评估由本地缓存/闹钟/服务循环触发。

## 4. 关键实现审计

### 4.1 认证与数据源

- 统一 `AuthProvider` / `CourseProvider` / `CourseDataSource` 接口与 `DataSourceDescriptor` 能力声明（`M/domain/datasource/CourseDataSource.kt`、`M/domain/model/DataSourceDescriptor.kt`）。
- `DataSourceRegistry` 校验非空、id 唯一、至多一个默认源（`M/domain/datasource/DataSourceRegistry.kt:12-45`）。
- 两个源：
  - `chaoxing`：`AccountPassword`、支持密码登录/自动恢复/后台刷新/手动刷新、`ON_OPEN`（`M/data/datasource/chaoxing/ChaoxingDataSource.kt:19-36`）。
  - `cquet`：`AccountSmsCode`、不支持密码/自动恢复、支持短信验证码、`ON_OPEN`（`M/data/datasource/cquet/CquetDataSource.kt:23-41`）。
- `AuthManager`：
  - `bootstrap()` 状态分支；`UNKNOWN` 有缓存→`CACHED_ONLY`，无缓存→`AUTHENTICATED`（`M/domain/auth/AuthManager.kt:95-103`）。
  - 自动恢复预算 `automaticAttemptUsed` 为进程内字段，不是严格全进程一次，在手动登录/登出/重登/切源/有效会话检查时重置（`AuthManager.kt:48-53,83-86,196-227,292-298`）。
  - `recoverAfterExpiry()` 对**任何源**先 `clearSession()`，再由 `attemptRecoveryLocked()` 检查 username/password；该方法本身不再次检查 `supportsPasswordLogin/supportsAutomaticRecovery`（`AuthManager.kt:186-193,248-290`）。当前 CQUET 无密码凭据故不触发登录，但契约存在隐患。
  - `CourseRepositoryImpl.refreshCourses` 收到 `SessionExpired` 后最多恢复一次并重试一次（`M/data/repository/CourseRepositoryImpl.kt:52-67`）。
- 凭据存储：`CredentialStore` 以 `credential.<sourceId>.v1` 存 JSON；登录成功才保存，密码解密失败/损坏即删 key（`M/security/CredentialStore.kt:16-56`）。
- Cookie：`ChaoxingCookieJar` 通用实现，按 domain/path/expiry 管理并持久化；每源独立 `EncryptedCookieStore` key（`M/data/remote/ChaoxingCookieJar.kt`、`EncryptedCookieStore.kt`、`M/di/AppContainer.kt:106,135,240-241`）。
- 注意：CQUET `savedUsername()` 返回 null，`AuthManager.savedUsername()` 回退读凭据 username（`CquetAuthProvider.kt:120`、`AuthManager.kt:62-71`）。

### 4.2 缓存与刷新

- `FileCourseCacheStore` 是每源 JSON 文件快照，v4 envelope 含 `version/sourceId/savedAtMillis/courses/week/realCurrentWeek/maxWeek/lessonTimes`；v3 仅 chaoxing 可读；损坏/未知版本默认删除文件（迁移读取时禁用删除）（`M/data/local/CourseCacheStore.kt:44-187`）。
- 写入 `.tmp` + rename，失败降级 copy 覆盖；主缓存与 `*-current.json` 分别写入，无跨文件事务；无锁/fsync。
- 读取校验 `isPlausible`：day 0..6、start 1..10、span≥1、start+span-1≤10、title 非空；非法课程被静默过滤，不报错（`CourseCacheStore.kt:159-164`）。
- `CourseRepositoryImpl.refreshCourses` 成功才写缓存，失败保留旧缓存；成功且 `week==realCurrentWeek` 才写 current-week；`clearCourses` 只清 active source；`getCurrentWeekCourses` 当前周副本优先（`CourseRepositoryImpl.kt:52-131`）。
- `ScheduleViewModel`：先读缓存后总刷新；切周需要网络；`SessionExpired` 不跳登录，保留缓存并显示 CACHED_ONLY；普通失败保留旧课表；60 秒 tick 更新今日（`M/ui/screens/schedule/ScheduleViewModel.kt:33-208`）。

### 4.3 领域算法与校验

- `CourseMerger`：同内容 (`day/title/location/teacher` 全等，不比较 id/color/span) 且连续/重叠（间隔 ≤30 分钟，缺失时间视为连续）合并；合并后 `id = "last.id+course.id"`、保留 last 的 color/字段；只与最后一条比较（`M/domain/model/CourseMerger.kt:11-61`）。跨源合并存在串源风险。
- `ScheduleLayoutCalculator`：过滤 day 0..6/start 1..10；span 钳制到剩余节次；按重叠/相邻分 cluster，cluster 内贪心分列并共享列数；同一 cluster 内非重叠段也会变窄；不提示课程冲突（`M/ui/schedule/ScheduleLayoutCalculator.kt:25-103`）。
- `CourseCardLayout`：基于可用高度/行高/字体缩放决定标题 1..5 行与地点 0/1/2 行（`M/ui/components/schedule/CourseCardLayout.kt:18-50`）。
- `PeriodTimes`：解析 `"HH:mm-HH:mm"`（支持 `- ~ — –`），前 10 条，非法项保持 null；`forCourse` 取首起末止；`gapMinutes` 反向/非法返回 null（`M/domain/model/PeriodTime.kt`）。
- `CourseNotificationCalculator`：仅当天课程；按开始时间升序→时长降序→title→id；当前课 `[start,end)`；无当前取下一节开始时间；无课/结束返回 NONE，下次变化次日零点；时间缺失/非法课程忽略（`M/domain/notification/CourseNotificationCalculator.kt:26-101`）。
- `DateLabels`：以周一为一周起点，按 `selectedWeek - realCurrentWeek` 推算所选周日期，无学期起始日期（`M/ui/util/DateLabels.kt:15-38`）。
- `LocationText` 拆分楼名/房号；`AccountMask` 脱敏账号；`ThemeMode/AutoTheme` 按 8–22 点自动切换。

### 4.4 原生能力

- 通知：固定通知 ID/channel，LOW/无声/无震动/PRIVATE；内容由当前/下一节课组成；`AlarmManager.setAndAllowWhileIdle` 非精确闹钟；前台服务 `specialUse`；开机/应用更新/闹钟 receiver 恢复；权限缺失/服务启动失败捕获降级；渠道已存在不更新配置（`M/notification/*`）。
- 保活：可选 1px/alpha 0.01/不可触摸 `TYPE_APPLICATION_OVERLAY`；忽略电池优化引导；自启动跳应用详情；无 WakeLock（`M/keepalive/*`）。
- 导出：写入 `cacheDir/exports`，FileProvider 临时授权分享；24h 旧文件仅下次导出清理（`M/ui/util/ExportSharing.kt:18-43`）。
- 日志：单文件 256KB 尾部截断（字符截断，非原子）、内存 500 条；固定事件名约定但 `Logger` 不强制过滤任意字符串；服务端消息经 `LogSanitizer`（`M/core/*`）。

## 5. 构建、依赖与发布

- Gradle 8.11.1、AGP 8.7.3、Kotlin 2.0.21；compile/target SDK 35、minSdk 26；arm64-v8a 过滤；debug 包名后缀 `.debug`、versionName 后缀 `-debug`；release 开启 minify/shrinkResources。
- Release 无完整签名配置直接失败，不回退 debug；密钥材料通过环境变量/`keystore.properties` 注入，`.gitignore` 排除。CI debug 校验 APK 仅含 `lib/arm64-v8a/` 原生库并上传 artifact；release 校验版本标签/签名/tag/Release。
- CI 未显式安装 Android SDK platform/build-tools，依赖 runner 预装；没有 instrumented/UI 测试作业。
- 无数据库依赖与迁移框架；`androidx.security:security-crypto 1.1.0-alpha06` 处于维护模式并封装在 `KeystoreSecureStorage`。

## 6. 测试审计

- 已有纯逻辑与数据层测试质量较好：通知计算、布局、合并、时间解析、主题、账号脱敏、日期、位置、缓存读写、Chaoxing API/解析/Cookie/加密、AuthManager、Repository 刷新/恢复、CQUET SSO/验证码/HTML 解析、诊断/日志清洗。
- 唯一实网测试 `LiveChaoxingApiTest` 依赖环境变量，默认跳过；无 CQUET 真实测试；所有网络测试基于 MockWebServer/Fake，断言的是代码自身预期，不能证明与真实服务端/外部文档一致。
- 主要缺口：
  - 所有 ViewModel（Root/Schedule/Login/Settings）无单元测试；无 Compose UI/仪器测试。
  - `ChaoxingAuthProvider`、`ChaoxingCourseRemoteDataSource`、CQUET fetchWeek/headers/redirect 细节、Keystore/EncryptedSharedPreferences 真机行为、通知 Android 组件、保活、FileProvider/分享均无测试。
  - 缓存原子写失败/并发/未知版本/current-week 不一致、日志轮转/半行截断/并发、导出文件清理等无测试。
  - 旧版无导入冲突/手动课程/学期/多源聚合测试；这些是 3.0 新功能，需全新测试体系。

## 7. 代码质量与结构性结论

**可复用资产**：
- 纯逻辑规则与测试样本（课程合并/布局/通知计算/周期时间/位置/账号脱敏/主题）可作为 JS 行为对照；
- 数据源适配、CookieJar、AES、Keystore 封装、HTML/JSON 解析和 OkHttp 配置可重构进新包 Kotlin Adapter；
- 手动 DI、每源隔离、Cache First/失败不清数据、脱敏日志、Release 签名门禁、备份关闭等工程原则可延续。

**必须重构/替换的结构性问题**：
1. 单 active source 贯穿 `ActiveDataSourceStore → CourseRepository → ScheduleViewModel → NotificationCoordinator → SettingsViewModel`；与多源并存冲突。
2. 单周 JSON 快照 + 服务器 `realCurrentWeek`，无学期/起止周/周次范围/本地日历；无法支撑学期管理与离线切周。
3. `Course` 无来源、周次范围、稳定业务主键与教师/地点来源信息；课程 id 由源内槽位+hash 生成，跨源合并/冲突不可靠。
4. 合并规则不区分来源，跨源同名同地同时段可能被错误合并。
5. 根门禁 `UNAUTHENTICATED → LOGIN` 假设必须登录才能使用；3.0 允许本地手动课程/多源管理，需要新启动策略（例如有本地数据仍可进主页）。
6. 旧 UI 组件与新拟物 token 全部与 Compose 绑定；Web 重建工作量集中在页面与交互；Android 返回键/安全区/键盘需重新实现。
7. 缺 SQLite、导入批次、冲突、手动编辑、学期管理基础设施。
8. 旧版兼容逻辑（迁移、v3 缓存、旧 key、旧包名 action/extra）与新应用隔离；不应继续背负。
9. 旧 UI/ViewModel 生命周期依赖 Activity/ViewModel；新 WebView 环境下需明确 Capacitor 生命周期、返回键、前后台、配置变更和状态恢复。

## 8. 源码与外部 API 文档的重大不一致

1. **CQUET 两套系统/协议**：
   - 旧代码使用 `jw.cquet.edu.cn/jsxsd`（HTML 课表、Cookie 会话）+ `sso.cquet.edu.cn`（OAuth + 企业微信验证码）`M/data/datasource/cquet/CquetApiClient.kt:28-63`、`docs/API.md:338-463`。
   - 工作区外部文档描述 `jwxtwx.cquet.edu.cn/cqdzgczyxy` 的 JSON API + JWT(HS512, 4h) 请求头，支持账号密码（AES-128-ECB）与企业微信 OAuth；不存在旧代码的 `jsxsd` HTML 协议。
   - 必须由负责人确认 3.0 以哪套系统为准（DR-01），属于阶段 7 的关键阻塞。
2. **Chaoxing 接口差异**：
   - 代码：`GET kb.chaoxing.com/pc/curriculum/getMyLessons?curTime=&week=`（`M/data/remote/ChaoxingEndpoints.kt:16`、`ChaoxingApiClient.kt:112-163`）；外部文档：`GET kb.chaoxing.com/curriculum/getMyLessons` 参数含 `currentCampusId/kd_fidenc/curTime/onlyJwKb=1`，未记录 `week`。
   - 代码：`GET passport2.chaoxing.com/getauthstatus/v2` 无参数（`ChaoxingEndpoints.kt:15`、`ChaoxingApiClient.kt:91-110`）；外部文档该路径为扫码登录轮询 POST（带 `enc/uuid/...`）。当前会话校验可能长期返回 UNKNOWN，实际失效依赖课程接口。
   - 外部文档还有验证码服务（点选/短信/扫码），旧代码未实现；账号密码登录遇验证码只能返回 LoginFailed，会影响自动重登与用户登录。
3. **数据模型/能力差异**：外部 CQUET JSON 课表有教师、11 节/多节次模式、课程号/教学任务 ID/在线课堂等，旧模型固定 7×10、CQUET 解析无教师、9-11 节裁剪到 10 节。
4. **外部文档含敏感原值**：两份文档保存 HAR 原始值（真实个人/账号/凭据示例），与旧仓库文档“已脱敏”声明冲突；不得复制到新仓库/测试/日志。

## 9. 结论

旧工程是一套完成度较高、以“单用户 + 单 active 数据源 + 当前周缓存 + 通知/保活”为中心的 Android 原生应用。其主要资产是纯领域规则、数据源协议适配、安全存储封装和测试样本；其主要技术债是旧包/旧兼容数据模型、单源单周假设、UI 与状态机强绑定 Compose、以及接口文档与真实协议存在未决差异。FoxClass 3.0 应在全新工程中保留可验证的领域逻辑与 Native 能力，重建多学期/多源/手动课程/导入冲突/SQLite 数据架构和 Web UI，不迁入旧版兼容代码。
