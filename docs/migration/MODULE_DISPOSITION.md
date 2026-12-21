# 模块迁移分类（阶段 1）

> 分类定义（遵循规范）：
> `KEEP_NATIVE` 保留 Kotlin/Android 原生实现；`MIGRATE_JS` 迁移为 JavaScript 业务模块；`REBUILD_WEB` 用 HTML/CSS/JS 重写 UI；`ADAPT_BRIDGE` 保留底层实现/能力并通过 Native Bridge 暴露；`REPLACE` 由新技术替换；`DEPRECATE` 不再需要；`NEEDS_DECISION` 待负责人确认。
>
> **前提**：FoxClass 3.0 为全新应用 `com.foxclass.app`，不迁移旧数据、不要求旧版升级兼容。即使结论为 `ADAPT_BRIDGE`/`KEEP_NATIVE`，也按新包名与清洁代码重构，不携带旧包名、旧 key、旧迁移逻辑。
> 路径相对 `XingClass/android/app/src/main/java/com/xingclass/app`（`M`）。

## 1. 旧模块处置表

| 模块/文件 | 结论 | 依据 | 依赖影响 | 风险 | 验证方法 |
|---|---|---|---|---|---|
| `MainActivity.kt`、`XingClassApp.kt` | `REPLACE` | 新应用由 Capacitor 容器 Activity 与 Web 启动流程承载；旧 Activity 的 Compose/edge-to-edge/通知 intent 逻辑不适用 | 需要新的启动路由、返回键、权限与通知点击事件桥接 | 启动/通知点击/配置变化行为差异 | 真机冷启动、通知点击、返回键、旋转/重建测试 |
| `core/AppClock.kt`、`AppError.kt`、`AppResult.kt` | `MIGRATE_JS` | 纯错误模型/时钟抽象，适合 JS 领域/应用层 | 新 JS 错误码需与 Bridge 错误码对齐 | 错误分类不一致导致 UI/重试逻辑偏差 | JS 单元测试 + Bridge 错误映射测试 |
| `core/Logger.kt`、`DiagnosticsLog.kt`、`LogSanitizer.kt` | `MIGRATE_JS` | 事件、日志、脱敏、导出文本可在 JS 数据层生成；文件/分享由 Native 执行 | Native 侧只提供固定事件码/脱敏信息，不传敏感原文 | 日志脱敏遗漏、WebView/JS 日志泄露 | 脱敏单测、导出内容审计、真机日志抽取检查 |
| `di/AppContainer.kt` | `REPLACE` | 手工 DI 装配点改为 JS 组合根 + Native 插件注册；Native 内部保留最小依赖装配 | 双端各自装配，Bridge 只暴露所需能力 | 依赖边界泄漏（UI 直连 Native/SQLite） | 代码依赖检查 + 集成测试 |
| `domain/model/Course.kt`、`CourseWeek.kt`、`CourseCacheSnapshot.kt`、`CourseColor.kt`、`GridSpec.kt`、`PeriodTime.kt`、`ThemeMode.kt`、`NotificationCourseState.kt`、`CourseMerger.kt` | `MIGRATE_JS` | 纯模型/算法可迁移；但需扩展为学期、来源、周次范围、多源、冲突等领域模型 | 新 Domain 不依赖旧缓存/单源结构；合并算法需按同源限制 | 直接照搬旧合并逻辑会跨源合并；周次依赖服务器而非学期日历 | JS 单元测试 + 旧测试样本差异比对 + 新规则用例 |
| `domain/model/AuthState.kt`、`SessionStatus.kt`、`DataSourceDescriptor.kt`、`ExportDocument.kt` | `MIGRATE_JS` | 认证状态/数据源能力描述/导出文档模型属于 JS 应用/领域层；登录 UI 仍由能力描述驱动而非具体源 id | 需新增 `supportsSilentPasswordRelogin`/密码记忆相关能力 | 旧版能力描述与自动恢复实现不一致（capability 门控缺口） | JS 状态机测试 + 数据源 capability 契约测试 |
| `domain/model/StoredCredential.kt` | `KEEP_NATIVE`（不跨 Bridge） | 凭据结构含密码/敏感字段；只允许 Native 安全存储序列化，JS 不得获得 | 需在 Native 侧重新定义，不沿用旧 key/字段兼容 | 若误序列化到 Bridge/JS 日志将泄露 | 安全存储单测 + Bridge 返回 schema 审计 + 真机 Keystore 测试 |
| `domain/model/ChaoxingKey.kt` | `MIGRATE_JS`（配置值） | 默认密钥为公开常量，可由用户在 JS 设置界面编辑并传给 Native 登录适配器；不存敏感用户秘密 | Native 登录适配器需接收/校验当前密钥（或由 Native 设置存储读取） | 校验规则（16 字符）与旧版不一致导致登录失败 | 密钥校验单测 + 登录 Mock 测试 |
| `domain/auth/AuthManager.kt`、`CredentialRepository.kt`、`LoginDiagnostics.kt` | `MIGRATE_JS` | 认证状态机/恢复编排/诊断视图属于应用层；但凭据读取/登录执行由 Native 完成；新需求要增强静默密码重登 | JS `AuthCoordinator` 调 Native `silentRelogin/fetchCourses`；密码读取留 Native | 静默重登循环/失败误清数据；短信源不可静默重登 | JS 状态机测试（成功/失败/预算/冷却）、Native 集成测试 |
| `domain/datasource/CourseDataSource.kt`、`DataSourceRegistry.kt` | `MIGRATE_JS` | 能力描述与数据源注册在 JS 应用层；Native 只按 `sourceId` 提供适配器能力 | 需要固定 `sourceId` 契约（`chaoxing`/`cquet` 或新 id）但不沿用旧数据命名空间 | 新源增加需 Bridge 与前端同时注册 | 契约测试 + 数据源列表/能力 UI 测试 |
| `domain/notification/CourseNotificationCalculator.kt` | `MIGRATE_JS` | 纯计算逻辑迁移 JS，生成通知计划；不依赖 WebView/定时器执行 | 输出通知计划快照交给 Native 调度；多源聚合由 JS 完成 | 计划过期/时区/跨周边界；重叠课程选择规则 | JS 单测（旧用例迁移 + 多源/学期用例）+ 真机时间边界测试 |
| `domain/notification/NotificationSchedulerContract.kt` | `REPLACE` | 改为版本化通知计划 Bridge 契约，不沿用旧调度接口 | Native 新插件实现计划持久化/闹钟/服务/开机恢复 | 计划同步时机遗漏导致通知过期 | Bridge 契约测试 + 进程死亡/重启测试 |
| `domain/repository/Repositories.kt`（Course/Settings/Diagnostics 接口） | `REPLACE`（新接口） | 旧接口按单 active source 和单周快照设计，不能支持多源/学期/来源/冲突 | 新 JS Repository 接口覆盖学期、课程、来源绑定、覆盖、导入、冲突、设置、诊断 | 接口拆分不当导致 UI 直连数据层 | 应用层契约测试 + 依赖方向检查 |
| `data/datasource/chaoxing/**`（DataSource/AuthProvider/CourseProvider） | `ADAPT_BRIDGE` | DR-02 确认学习通以外部文档为准，支持密码/验证码；旧 Kotlin 实现的 AES/Cookie/解析可参考，但端点/鉴权/验证码流程需按外部文档修正 | JS 通过 `SchoolSourcePlugin` 调 login/checkSession/fetchCourses/silentRelogin；返回规范化来源快照 DTO；密码登录保存密码用于静默重登 | 真实环境与文档差异、验证码流程实现复杂度、必须锁新包名/新存储 | 脱敏 Mock 单测 + 真实环境集成（标记未验证项）+ Bridge 契约测试 |
| `data/datasource/cquet/**`（DataSource/AuthProvider/CourseProvider/Parser） | `DEPRECATE`（旧 `jsxsd`/SSO 实现不迁入） | DR-01 确认采用外部文档 `jwxtwx.cquet.edu.cn` JSON/JWT 协议；旧实现是企业微信验证码 + SSO OAuth + `jw.cquet.edu.cn/jsxsd` HTML 抓取，架构/协议均不兼容 | 阶段 7 在 Native `source/cquet` 全新实现 JSON/JWT 适配器（账号密码 AES-128-ECB、企业微信 OAuth、token 请求头、课表 JSON）；支持密码登录/静默重登能力 | 外部文档与真实服务差异；JWT 过期/错误码；token 安全存储；11 节/教师字段映射 | 按脱敏文档 Mock 测试 + 真实环境集成（环境变量账号）+ 字段完整性/失效恢复测试 |
| `data/remote/**`（ChaoxingApiClient、ChaoxingCookieJar、ChaoxingEndpoints、EncryptedCookieStore、DTO/Parser、CourseRemoteDataSource） | `ADAPT_BRIDGE` | 保留为 Native 数据源底层；CookieJar/解析器/加密工具可复用；需去掉旧包名/旧迁移 key | 新安全存储/新 sourceId 命名空间；返回 canonical source snapshot DTO | 旧 `EncryptedCookieStore` 默认旧 key 残留；CQUET 新协议不适用；网络/认证错误需重映射 | 单测（Cookie/加解密/解析/错误映射）+ Bridge DTO 校验 |
| `data/mapper/CourseMapper.kt`、`CourseTimeParser.kt` | `ADAPT_BRIDGE`（内含 `KEEP_NATIVE` 解析） | 数据源特有映射放 Native 适配层输出 canonical DTO；`CourseTimeParser` 可复用 | 需扩展周次/教师/多源外部 ID；不再直接生成旧 `Course` 缓存模型 | 映射丢失来源/教师/周次字段；旧 id 规则跨源冲突 | 映射单测 + 外部 ID 稳定性测试 + 导入去重测试 |
| `data/local/CourseCacheStore.kt`（含 FileCourseCacheStore） | `REPLACE` | JSON 单周快照无法支持学期/多源/来源/冲突；由 SQLite Repository 替代 | 无旧数据迁移；旧 v3/v4 读取逻辑不迁入 | 仍沿用单周快照思维导致模型缺失 | SQLite 数据层测试 + 离线/重启测试 |
| `data/local/LegacyDataMigration.kt` | `DEPRECATE` | 仅用于旧包/旧缓存兼容；FoxClass 3.0 是全新应用且不迁移旧数据 | 删除后无兼容负担 | 误用旧文件/key 导致新应用读取意外数据 | 代码搜索确认无旧迁移调用/旧 key 引用 |
| `data/repository/CourseRepositoryImpl.kt` | `REPLACE` | 旧实现绑定 active source/JSON 缓存/旧通知回调；新 Repository 需支持多源、学期、字段覆盖、事务 | 应用层重新实现缓存优先/失败不清空/导入冲突 | 并发事务/缓存与通知计划不一致 | Repository 集成测试（SQLite）+ 并发/失败注入测试 |
| `data/repository/SharedPreferencesSettingsRepository.kt` | `REPLACE` | 设置改存 SQLite（或轻量 JS 存储），敏感项仍 Native 安全存储；旧文件/key 不带入 | 主题/通知/保活/登录密钥设置需重新建模 | 设置与敏感密钥混存 | 设置读写/重启测试 |
| `data/repository/DiagnosticsRepositoryImpl.kt`、`data/diagnostics/DiagnosticsLoginDiagnostics.kt` | `MIGRATE_JS`（分享/文件留 Native） | 导出内容生成/日志过滤/脱敏规则在 JS；文件写入与分享桥接 Native | 新导出 schema 需含版本/学期/来源，不含敏感数据 | 导出信息泄露或旧格式混入 | 导出单测 + 脱敏审计 + 分享集成测试 |
| `data/datasource/SharedPreferencesActiveDataSourceStore.kt` | `DEPRECATE` | 单 active source 模型与新“多数据源并存”冲突 | 不再有全局唯一 active source；改为来源启用/筛选与每源状态 | UI/通知仍按单 active 源查询 | 多源聚合/筛选/通知测试 |
| `security/KeystoreSecureStorage.kt`、`SecureStorage.kt`、`CredentialStore.kt` | `ADAPT_BRIDGE` | 凭据/Cookie/密码需 Android Keystore 安全存储，JS 不接触原文；按新包/新命名空间重写清洁版本 | Native 插件提供登录/静默重登；JS 只拿到脱敏状态 | security-crypto alpha 维护状态；初始化失败可能丢全部加密文件；需真机验证 | 真机 Keystore 集成测试（读写/重启/损坏恢复/失败不落明文） |
| `security/ChaoxingCrypto.kt` | `KEEP_NATIVE` | AES/CBC/Base64 为学习通协议细节，留在 Native 适配器内部 | 仅由学习通适配器使用；密钥值可由 JS 设置传入 | 密钥错误/服务端轮换；不暴露算法实现给 JS | 独立向量单测 + Mock/真实登录测试 |
| `notification/**`（Manager/Coordinator/Scheduler/Receiver/Service） | `REPLACE`/`ADAPT_BRIDGE`（Native 执行器） | 通知可靠性必须由 Native 承担；旧 Coordinator 单源/单周逻辑迁移 JS；Native 改为执行 JS 生成的通知计划快照 | 新 `NotificationPlanPlugin` + 闹钟/服务/开机接收器；WebView 不参与执行 | Android 12+/14+ 限制、渠道不可变、权限拒绝、计划过期、重复逻辑 | 原生集成测试 + 真机后台/杀进程/重启/跨课程边界测试 |
| `keepalive/**`（KeepAliveManager/Overlay/Battery/Strategy/BootReceiver） | `ADAPT_BRIDGE`（待 DR-04 确认保留范围） | 悬浮窗/电池优化/自启动能力需 Native；是否保留全部策略待负责人确认 | 独立 KeepAlivePlugin；权限缺失降级；不能影响核心课表/通知 | Play 政策/OEM 限制；用户设备兼容性 | 权限授予/拒绝/撤销测试、重启/后台测试 |
| `ui/**`（root/screens/components/schedule/theme/util） | `REBUILD_WEB` | 新 UI 使用 HTML/CSS/原生 JS + Vite + `endfield-ui`；旧 Compose/新拟物不迁入 | 页面全部重建：课表、课程编辑、学期管理、登录/数据源、导入预览/冲突、设置、诊断 | 交互遗漏、可读性/触控/安全区/返回键/性能 | 页面清单对照验收 + 真机交互/无障碍/性能测试 |
| `res/**`（strings/themes/colors/icons/FileProvider xml） | `REBUILD_WEB`（Native 资源最小化） | 文本进入 Web i18n/资源；旧主题/新拟物 token 丢弃；保留/重制通知小图标、FileProvider 配置 | 新包名 authority、通知渠道/action 改用 `com.foxclass.app` | 残留 `com.xingclass.app` 字符串/权限/action | 资源/Manifest 审计 + 全仓库 `xingclass` 搜索 |
| `src/test/**`（旧 JVM 测试） | `MIGRATE_JS`（纯逻辑样本/用例）/`DEPRECATE`（兼容/旧缓存/旧迁移相关） | 纯逻辑测试和脱敏样本可转成 JS 测试/fixtures；旧缓存/迁移/旧包单测无意义 | 新测试体系需补 JS 单元/SQLite 数据层/原生集成/UI E2E | 只迁移测试断言未迁移行为假设 | 用例清单对照 + 测试运行记录 |
| 旧工程名/包名标识（`com.xingclass.app`、`xingclass_*`、`XingClass` 应用名、action/extra） | `DEPRECATE` | 与全新应用/包名隔离要求冲突 | 全部替换为 `com.foxclass.app`/`foxclass`；FileProvider authority 使用 `${applicationId}` | 遗漏会导致崩溃、数据串用或旧数据被读取 | 全仓库搜索 + 安装包检查 + 真机启动测试 |

## 2. 3.0 必须新建、旧工程不存在的模块

| 新模块 | 归属层 | 说明 |
|---|---|---|
| 学期管理（`Semester` 领域/应用/页面） | Domain + Application + SQLite + Presentation | 多学期、当前学期、开学日期、总周数、节次时间、本地周次计算 |
| 手动课程编辑（`Course`/`CourseMeeting` 编辑用例/页面） | Domain + Application + SQLite + Presentation | 手动课程 CRUD；导入课程字段覆盖/隐藏；手动课程不受导入影响 |
| 多数据源聚合（来源适配/来源筛选/每源账号） | Application + Data + Presentation | 同一学期内聚合多来源课程；来源标记/筛选；不自动跨源去重 |
| 导入与冲突（预览/字段级差异/冲突解决/事务应用/批次） | Domain + Application + SQLite + Presentation | 同源外部 ID 匹配、字段覆盖、来源更新/删除、幂等批次 |
| 静默密码重登（记住密码、会话失效自动重登+重试一次） | Native 安全存储/数据源 + JS AuthCoordinator | 仅密码登录源；失败保留数据并停止循环；登出清密码 |
| 通知计划（JS 生成计划→Native 执行） | Domain/Application + Native Bridge/Plugin | 支持多源/学期/手动课程；不依赖 WebView 存活或 JS 定时器 |
| SQLite Schema/迁移框架 | Data + Native SQLite 引擎 | 版本化、事务、未来 3.x 迁移；无旧数据迁移 |
| 安全 Bridge 骨架/契约 | Platform/Native | 版本协商、错误码、超时/取消、隐私边界 |
