# 功能清单（阶段 1）

> 范围：旧工程 `XingClass`（Kotlin/Compose，1.3.0）已发现功能 + FoxClass 3.0 确认新增功能。
> 路径简写：`M = XingClass/android/app/src/main/java/com/xingclass/app`，`T = XingClass/android/app/src/test/java/com/xingclass/app`。
> 仅记录源码可确认的行为；外部 API 文档与代码冲突处单独标注。

## 1. 旧版用户功能清单

| ID | 功能 | 入口/核心实现 | 依赖与数据流 | 现有测试覆盖 | 3.0 去向 |
|---|---|---|---|---|---|
| F-01 | 应用启动与顶层导航 | `M/MainActivity.kt:20-30`、`M/XingClassApp.kt:19-36`、`M/ui/root/RootViewModel.kt:25-120`、`M/ui/root/XingClassRoot.kt:45-97` | `CHECKING → LOGIN/SCHEDULE/SETTINGS`；启动执行迁移、保活、通知重评估；只有 `UNAUTHENTICATED` 进登录页 | 无 ViewModel/根导航测试 | 重建为 Web 路由/启动流程；`UNAUTHENTICATED` 强制登录逻辑需为本地手动课调整（见风险） |
| F-02 | 课表一屏 7×10 展示 | `M/ui/screens/schedule/ScheduleScreen.kt`、`M/ui/components/schedule/ScheduleGrid.kt:46-209`、`M/domain/model/GridSpec.kt` | `CourseRepository.getCachedCourses → CourseWeek`；固定 7 天 × 10 节无主滚动；左侧节次栏、星期/日期列 | `ScheduleLayoutCalculatorTest`、`ScheduleUiStateTest`、`CourseCardLayoutTest` | 按 `endfield-ui` 重做；保留多源/学期/周次语义，网格规则按新数据模型扩展 |
| F-03 | 周次切换与“回到本周” | `M/ui/screens/schedule/ScheduleViewModel.kt:83-97`、`M/ui/schedule/ScheduleUiState.kt`、`M/ui/util/DateLabels.kt` | 依赖服务器返回的 `week/realCurrentWeek/maxWeek`；切周需要联网请求，失败保留旧周 | `ScheduleUiStateTest`、`DateLabelsTest`；ViewModel 无测试 | 改为本地学期日历驱动：开学日期 + 总周数 + 节次时间；支持离线切周 |
| F-04 | 课程卡片/合并/颜色/重叠布局 | `M/domain/model/CourseMerger.kt`、`M/ui/schedule/ScheduleLayoutCalculator.kt`、`M/ui/components/schedule/CourseCard.kt`、`M/ui/components/schedule/CourseCardLayout.kt`、`M/data/mapper/CourseMapper.kt:61-91` | Chaoxing 远端的同内容连续课程按间隔 ≤30 分钟合并；重叠课程按区间贪心分列；标题哈希决定 8 色板；卡片按高度/字号裁剪标题与地点行数 | `CourseMergerTest`、`ScheduleLayoutCalculatorTest`、`CourseCardLayoutTest`、`CourseMapperTest` | 纯算法迁移 JS 并测试；合并需按“同源/同课程”限制，避免跨源/手动课错误合并；颜色策略重定 |
| F-05 | 单日课程抽屉 | `M/ui/screens/schedule/ScheduleScreen.kt:117-126`、`M/ui/components/schedule/DayDrawer.kt` | 点星期 Tab/课程卡片打开当日抽屉；按节次排序；显示起止时间、楼/教室、教师；返回键先关抽屉 | 无 UI 测试；`LocationTextTest`、`CourseCardLayoutTest` 覆盖部分纯逻辑 | Web 重建；保留“点击日期/课程查看当日详情”的交互目标，具体按 endfield-ui 设计 |
| F-06 | 三态主题与自动切换 | `M/domain/model/ThemeMode.kt`、`M/ui/root/RootViewModel.kt:68-84`、`M/ui/screens/settings/SettingsSections.kt:139-166` | 自动/白天/黑夜；AUTO 按本地小时 08:00–22:00 浅色；每分钟检查；顶栏循环与设置页同步 | `AutoThemeTest` | 迁移 JS 逻辑与设置存储；视觉系统替换为 endfield-ui 明暗主题 |
| F-07 | 登录页与数据源选择器 | `M/ui/screens/login/LoginScreen.kt`、`M/ui/screens/login/LoginViewModel.kt`、`M/ui/components/login/DataSourceSelector.kt` | 按 `LoginUiSpec` 渲染密码/验证码表单；登录页可切换当前数据源；切源重置表单并预填账号 | 无 UI/ViewModel 测试；`DefaultDataSourcesTest`、`DataSourceRegistryTest` | Web 重建；多源并存改为“多数据源管理页”，不再只有一个 active source |
| F-08 | 学习通账号密码登录 | `M/data/datasource/chaoxing/ChaoxingAuthProvider.kt`、`M/data/remote/ChaoxingApiClient.kt:54-89`、`M/security/ChaoxingCrypto.kt` | 账号/密码经 AES/CBC/Base64 后 POST `passport2.chaoxing.com/fanyalogin`；共享 CookieJar 保存 Set-Cookie；成功后 AuthManager 保存账号+密码加密凭据 | `ChaoxingApiClientTest`、`ChaoxingCryptoTest`、`ChaoxingKeyTest`；AuthProvider 无直测 | 保留 Kotlin 认证适配，通过 Native Bridge 暴露；密码本地加密记忆 + 会话失效静默重登（F-N04） |
| F-09 | 学校教务账号 + 企业微信验证码登录 | `M/data/datasource/cquet/CquetAuthProvider.kt`、`M/data/datasource/cquet/CquetApiClient.kt:217-315` | 账号 + 短期验证码；发码前建立 SSO 会话/设备码；登录后完成 jw OAuth 握手；验证码不落盘、不存密码；不支持密码/自动恢复 | `CquetApiClientTest`(10)、`CquetAuthProviderTest`(11)、`CquetCourseProviderTest`(6)、`CquetScheduleParserTest`(11)；无真实/集成测试 | 保留独立 Native Adapter；协议需按 DR-01 确认（旧 jsxsd/SSO HTML 与外部文档 jwxtwx JSON/JWT 不一致） |
| F-10 | 登录诊断日志 | `M/data/diagnostics/DiagnosticsLoginDiagnostics.kt:17-41`、`LoginScreen.kt:444-525` | 从持久日志筛选认证相关事件，最近 150 条，支持滚动/复制/截图；不记录账号/验证码/Cookie/Token | `DiagnosticsLoginDiagnosticsTest` | JS 诊断视图 + 固定事件码；Native 只回传脱敏事件/错误码 |
| F-11 | 学习通登录加密密钥编辑 | `M/domain/model/ChaoxingKey.kt`、`M/security/ChaoxingCrypto.kt`、`M/ui/components/CryptoKeyEditor.kt`、`SettingsSections.kt:226-242` | 默认公开常量密钥，可在登录前/设置页修改（trim 后恰 16 字符），下次登录生效；存 SharedPreferences | `ChaoxingKeyTest`、`ChaoxingCryptoTest` | 设置/登录前可编辑；不存敏感凭据；存 SQLite settings 或安全偏好 |
| F-12 | 统一认证状态机与会话检查/恢复 | `M/domain/auth/AuthManager.kt:33-312`、`M/domain/model/AuthState.kt`、`M/domain/model/SessionStatus.kt` | `VALID/INVALID/UNKNOWN/ABSENT` + `AuthState`；网络异常不误登出；SessionExpired 最多自动重登一次并重试取课表一次；失败保留缓存；一次性 LoginExpired 提示 | `AuthManagerTest`(18)、`CourseRepositoryImplTest`(13) | 状态机迁移 JS；新增/强化静默密码重登规则与预算（F-N04）；凭据读取留 Native |
| F-13 | Cookie 与凭据安全存储 | `M/data/remote/EncryptedCookieStore.kt`、`M/data/remote/ChaoxingCookieJar.kt`、`M/security/KeystoreSecureStorage.kt`、`M/security/CredentialStore.kt` | 每源独立 CookieJar + 加密 key：`credential.<id>.v1`、`session.<id>.cookies.v1`；Keystore AES-256-GCM MasterKey + AES-SIV/GCM EncryptedSharedPreferences；失败 fail-closed 到进程内存储 | `ChaoxingCookieJarTest`、`EncryptedCookieStoreTest`、`CredentialStoreTest`（均用内存/抽象存储，未验证真实 Keystore） | Kotlin Native 保留并重写为新包命名空间；JS 不接触原文；增加真机安全存储集成测试 |
| F-14 | Cache First + 远程刷新 | `M/data/repository/CourseRepositoryImpl.kt:41-147`、`M/data/local/CourseCacheStore.kt`、`M/ui/screens/schedule/ScheduleViewModel.kt:33-208` | 先读本地 JSON 快照再刷新；成功覆盖缓存，失败保留旧缓存；仅成功且 `week==realCurrentWeek` 写 `current-week` 副本；清缓存只清当前 active source | `CourseCacheStoreTest`(9)、`CourseRepositoryImplTest`(13)、`LegacyDataMigrationTest`(4) | 替换为 SQLite Repository + 多学期/多源；旧 JSON 缓存不迁移；保留“离线可读、失败不清数据”原则 |
| F-15 | 课程通知 | `M/domain/notification/CourseNotificationCalculator.kt`、`M/notification/CourseNotificationCoordinator.kt`、`CourseNotificationManager/Scheduler/Receiver/Service` | 基于 active source 当前周缓存计算“正在上课/下一节课”；固定单条通知；AlarmManager `setAndAllowWhileIdle` 非精确闹钟；前台服务 `specialUse`；开机/应用更新广播恢复；无课/关闭/无权限取消通知 | `CourseNotificationCalculatorTest`(17)；通知 Android 组件无测试 | 计算迁移 JS，生成通知计划快照；Native 负责计划持久化、闹钟/服务/开机恢复；通知内容改为当前学期全部来源聚合课表 |
| F-16 | 后台保活 | `M/keepalive/KeepAliveManager.kt`、`OverlayKeepAlive.kt`、`BatteryOptimizationManager.kt`、`KeepAliveStrategy.kt`、`BootReceiver.kt` | 可选 1px 透明不可触摸悬浮窗、忽略电池优化跳转、自启动页跳转、开机/应用更新恢复；无 WakeLock | 无测试 | 保留为独立 Native 插件（待 DR-04 确认是否保留）；权限缺失必须优雅降级 |
| F-17 | 设置页 | `M/ui/screens/settings/SettingsScreen.kt`、`SettingsSections.kt`、`SettingsViewModel.kt` | 外观、账号、登录密钥、通知与后台、数据（同步时间/清缓存）、诊断（导出）、关于；返回页刷新权限；退出二次确认 | 无 ViewModel/UI 测试 | Web 重建为设置/数据源管理；多源独立账号与登录状态；设置项按 3.0 功能重排 |
| F-18 | 诊断日志与导出分享 | `M/core/DiagnosticsLog.kt`、`M/core/Logger.kt`、`M/data/repository/DiagnosticsRepositoryImpl.kt`、`M/ui/util/ExportSharing.kt` | 固定事件名/异常类名日志；单文件 256KB 截断、内存 500 条；日志/课程 JSON 导出至 `cacheDir/exports` 经 FileProvider 分享；24h 后下次导出清理 | `DiagnosticsLogTest`、`Logger`/Sanitizer 相关测试、`DiagnosticsRepositoryImplTest` | 日志/导出内容生成迁移 JS；文件写入/分享留 Native；课程导出需带新 schema/学期/来源并脱敏 |
| F-19 | 清除缓存 / 重新登录 / 退出登录 | `M/ui/screens/settings/SettingsViewModel.kt:155-165,248-263`、`M/domain/auth/AuthManager.kt:195-214` | “重新登录”保留缓存/凭据；“退出登录”清当前源会话+凭据+课表缓存；“清除课表缓存”仅清当前源缓存；日志/导出/设置保留 | 部分 AuthManager/CourseRepository 测试 | 语义重定：退出登录只清该源凭据/会话（含记住的密码），已导入课程保留；清除该源导入数据为单独操作 |
| F-20 | 通知权限与系统设置跳转 | `M/MainActivity.kt:44-50`、`M/keepalive/KeepAliveManager.kt:82-93` | Android 13+ 启动时请求一次 `POST_NOTIFICATIONS`；设置页跳系统通知/悬浮窗/电池优化/应用详情 | 无测试 | Native 权限插件 + Web 权限引导；拒绝后不崩溃并明确显示状态 |
| F-21 | 关于与外部链接 | `M/ui/screens/settings/SettingsSections.kt:483-563` | 版本/架构说明、作者主页、反馈 QQ 链接经系统浏览器打开 | 无测试 | Web 重建；外链经 Native/系统打开；审核外链可配置 |

## 2. FoxClass 3.0 新增功能（当前旧代码中不存在）

| ID | 新功能 | 说明 | 数据/逻辑归属 |
|---|---|---|---|
| F-N01 | 学期管理 | 多学期保存、当前学期、开学日期、总周数、节次时间、学期切换；课程归属学期 | JS Domain + SQLite Repository + Web UI |
| F-N02 | 手动课程编辑 | 新增/编辑/删除手动课程；支持课程基础信息与多个上课时间安排；手动课程不被导入影响 | JS Domain/Application + SQLite + Web UI |
| F-N03 | 多数据源并存 | 多个数据源可同时登录/导入到同一学期；课表聚合展示并按来源标记/筛选；默认不自动跨源去重 | JS Application/Data + Native Adapters + Web UI |
| F-N04 | 导入预览与冲突处理 | 同源稳定 ID 匹配、字段级本地覆盖、来源更新/删除冲突、预览 → 解决 → 事务应用、幂等重复导入 | JS Domain/Application + SQLite + Native Adapter DTO |
| F-N05 | 本地记住密码与会话失效静默重登 | 密码登录成功后密码加密存储于 Native 安全存储；会话失效/缺失时，若来源支持密码登录则静默使用已存密码重新登录并重试取课表一次；失败保留本地数据并标记需重新登录 | Native 安全存储/数据源登录 + JS AuthCoordinator 状态机；短信验证码源不支持静默重登 |

## 3. 明确不在当前范围（与旧 README/规范一致）

- 独立后端服务、注册、云同步、成绩分析、社交。
- 跨数据源自动合并/自动去重（默认不自动去重；后续独立需求）。
- 旧版 XingClass 数据迁移、旧版覆盖升级、旧签名/旧包名兼容。
- 旧新拟物视觉复刻（按 `endfield-ui` 重做）。
- 未提供接口规范/测试环境的功能不编造实现；CQUET 协议与 Chaoxing 接口差异见 `DECISIONS_REQUIRED.md`。
