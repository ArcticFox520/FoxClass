# FoxClass 3.0 迁移进度（PROGRESS）

> 最后更新：2026-12-17 20:10
> 当前阶段：**阶段 3–8 + UI 2.0 完成（真实账号/重启恢复待复验）**；下一阶段为阶段 9（回归、安装与发布准备）。
> 决策前提：全新应用 `com.foxclass.app`；不迁移旧数据/不兼容旧版；新增手动课程、学期管理、多数据源并存、导入冲突处理；本地加密记住密码并在凭证失效时静默重登重试；UI 按 `endfield-ui`。
> 版本控制：`FoxClass/` 已初始化为独立 Git 仓库（`main` 分支），阶段 3 产物已提交/即将提交到本地仓库。

## 1. 阶段状态

| 阶段 | 状态 | 说明 |
|---|---|---|
| 0 仓库与环境确认 | **完成（新工程）** | 旧工程 `XingClass` 保持只读，回退点 `v1.3.0` / `d14b82f`；新工程已独立 Git 初始化；新工程构建工具链与设备环境已就绪。旧工程自身历史基线构建未运行，不影响全新 3.0 交付。 |
| 1 现状审计 | **已完成，待负责人评审** | 六份审计文档；关键协议问题已由负责人决策。 |
| 2 目标架构与迁移计划 | **已确认** | 负责人确认 DR-01/02/07/08 与 DR-03/04/05/06 默认项；文档已同步。 |
| 3 新工程与 Native Bridge 骨架 | **已完成，通过门禁** | T3.01/T3.02/T3.03 全部完成：Web/APK 构建、真机安装启动、Native Bridge、Keystore 安全存储跨重启探针、SQLite 建表/事务回滚 Smoke 均在真机验证通过。 |
| 4 领域模型与业务逻辑迁移 | **已完成** | T4.01–T4.06 完成：错误/模型/学期周次、布局合并、导入冲突、AuthCoordinator 静默重登、通知计划、`DOMAIN_MIGRATION.md`；Node 测试 38/38 通过。 |
| 5 本地数据层与安全存储 | **已完成** | SQLite Schema v1、迁移框架、Repository/事务、导入预览/冲突应用、安全存储凭据命名空间；T5.03 已由阶段 7 SchoolSourcePlugin 接入并补齐退出清除。 |
| 6 UI 与交互迁移 | **核心完成（T6.07 设置/通知/保活/导出已接入）** | 应用壳/路由/主题、课表主页、课程编辑、学期管理、数据源登录/导入预览/冲突处理、设置通知/后台/导出 UI 与真机验收完成。 |
| 7 数据源与 API 集成 | **部分通过：协议校正、验证码、交互与当前周刷新完成，真实账号环境待复验** | 学习通路径/POST/双重编码修正，学习通点选验证码与教务图片验证码实现；自动学期元数据、居中弹窗、多字段校验、无滚动课表、当前周自动/手动刷新完成；JVM 30 通过/2 Live 跳过，JS 73/73。 |
| 8 Android 原生能力 | **部分通过：通知/保活/导出/安全探针实现与真机前台验证完成** | 通知计划插件、固定通知/前台服务/闹钟、权限/设置、点击跳转、可选保活、FileProvider 导出、Keystore 探针已验证；系统重启/包替换恢复受 Huawei 限制未通过、真实账号静默重登待复验。 |
| 9 回归、安装与发布准备 | 未开始 | 依赖阶段 6–8、签名/发布环境。 |
| 10 收尾与文档 | 未开始 | 最终交付阶段。 |

## 2. 阶段 3 完成情况与验证证据（真机：HUAWEI BMH-AN10，Android 12 / API 31，arm64-v8a）

| 任务 | 结果 | 证据 |
|---|---|---|
| T3.01 环境与工程初始化 | 完成 | 工具链 JDK 21、SDK Platform 35 / Build-Tools 35.0.0、Gradle 8.11.1、Node 24.22.3/pnpm 11.28.5；Vite 8.4.4 + Capacitor 7.6.11 工程；`com.foxclass.app`、3.0.0/versionCode 30000、minSdk 26、compile/target 35、仅 arm64-v8a。`pnpm build`、`assembleDebug` 成功。 |
| T3.02 SQLite 引擎 Spike | 完成 | 选定 `@capacitor-community/sqlite` 7.0.3；真机 Smoke：创建 `foxclass_smoke`、建表、DELETE/INSERT、SELECT 校验、显式 `beginTransaction/rollbackTransaction` 回滚验证均通过（`sqlite.ok=true`）。 |
| T3.03 Native Bridge 与安全存储 Smoke | 完成 | Kotlin 插件 `FoxClassBridge` 注册成功：`getBridgeInfo` 返回 `bridgeVersion=1, appId=com.foxclass.app, implementation=android, pluginVersion=0.1.0`；`ping` 通过；`secureStorageSmokeTest` roundTrip/removed 通过；Keystore AES-GCM 加密写入 probe 后 force-stop 重启，第二次启动读取匹配并清理（`phase=restart-verify, exists=true, matches=true, cleared=true`）。 |
| 真机安装/启动 | 完成 | `adb install` 成功，`MainActivity` 成为 `mResumedActivity`，界面显示“FoxClass 3.0 · 运行时自检通过”。 |
| 测试 | 通过 | JS：`node --test` 9/9 通过；Android JVM：`testDebugUnitTest` 通过（`BridgeContractTest` 2 项）；设备运行日志 `[FOXCLASS_SMOKE]` 两次启动均 `ok=true`。 |

- 最终 Debug APK：`android/app/build/outputs/apk/debug/app-debug.apk`（arm64-v8a，SHA-256 `7cbe35600409d5c24a081c5ed162d40fcee12eada8f6436857f815febb841846`）。
- 设备 Smoke 日志（第二次启动）：`{"bridge":{...,"pong":true},"secureStorage":{"phase":"restart-verify","exists":true,"matches":true,"cleared":true,"immediate":{"ok":true,"roundTrip":true,"removed":true}},"sqlite":{"ok":true,"valueMatched":true,"rollbackOk":true},"errors":[],"ok":true,"mode":"android"}`。
- 安全存储验证：应用私有 `foxclass_secure_prefs.xml` 中明文 probe 值未出现；验证完成后探针已清理。

## 3. 已完成文档产物

`docs/migration/` 下：`BASELINE.md`、`FEATURE_INVENTORY.md`、`CODEBASE_AUDIT.md`、`DATA_AUDIT.md`、`DEPENDENCY_MAP.md`、`MODULE_DISPOSITION.md`、`RISK_REGISTER.md`、`ARCHITECTURE_V2.md`、`MIGRATION_PLAN.md`、`NATIVE_BOUNDARY.md`、`DATA_MIGRATION_PLAN.md`、`DECISIONS_REQUIRED.md`、`DEVELOPMENT_WORKFLOW.md`、`EXECUTION_LEDGER.md`、`PROGRESS.md`。

## 4. 已确认决策摘要

- D-001～D-009：全新应用 `com.foxclass.app`；不迁移旧数据/不要求旧版升级；UI 按 `endfield-ui`；新增手动课程/学期/多源/导入冲突；旧工程只读参考。
- D-007：本地加密记住密码；凭证失效且来源为密码登录时静默用密码重登并重试取课表；短信验证码/无密码方式不适用。
- D-019：CQUET 采用外部文档 `jwxtwx.cquet.edu.cn` JSON/JWT 协议。
- D-020：学习通采用外部文档，支持密码/验证码。
- D-021：新仓库只使用脱敏结构/样本。
- D-022：测试账号仅运行时环境变量注入，不写入仓库/文档/日志。
- D-023：DR-03/04/05/06 按默认执行。

## 5. 阶段 4 完成情况（2026-12-17）

| 任务 | 结果 | 产物 |
|---|---|---|
| T4.01 领域基础 | 完成 | `src/domain/errors.js`、`src/domain/models.js`、`tests/domain-models.test.js`（6 项） |
| T4.02 课程显示/合并/布局 | 完成（卡片文本预算留阶段 6） | `src/domain/schedule.js`、`tests/domain-schedule.test.js`（4 项） |
| T4.03 导入冲突纯逻辑 | 完成 | `src/domain/conflict.js`、`tests/domain-conflict.test.js`（7 项） |
| T4.04 AuthCoordinator/静默重登 | 完成（Native 真实集成留阶段 7/8） | `src/app/auth-coordinator.js`、`tests/auth-coordinator.test.js`（8 项） |
| T4.05 通知计划 | 完成（Native 执行器留阶段 8） | `src/domain/notification-plan.js`、`tests/domain-notification.test.js`（4 项） |
| T4.06 旧逻辑样本与差异报告 | 完成 | `docs/migration/DOMAIN_MIGRATION.md` |

- 测试：`node --test` 全量 38/38 通过（阶段 3 9 项 + 阶段 4 29 项）。
- 约束检查：Domain 模块不依赖 DOM/Capacitor/SQLite/Android；未写入真实账号/课表；未复制外部文档敏感原值。

## 6. 阶段 5 完成情况（2026-12-17）

| 任务 | 结果 | 产物 |
|---|---|---|
| T5.01 SQLite Schema v1 与迁移框架 | 完成 | `src/data/schema.js`、`src/data/migrations.js`、`tests/data-migrations.test.js`（4 项） |
| T5.02 Repository 与事务 | 完成 | `src/data/repository.js`、`src/platform/sqlite-driver.js`、`tests/data-repository.test.js`（7 项）、`src/app/data-layer-smoke.js` |
| T5.03 Native 安全存储与凭据命名空间 | 部分完成（SchoolSourcePlugin 接入留阶段 7） | `SecretStore.kt`、`NativeCredentialStore.kt`、`NativeCredentialStoreTest.kt`（3 项）；`SecureCredentialStore` 真机跨重启已验证 |

- 验收报告：`docs/migration/DATA_MIGRATION_REPORT.md`。
- 真机最终 Smoke：`dataLayer.ok=true`（schema v1、手动课程、导入、冲突保留本地、清理），整体 `ok=true`。
- 最新 APK SHA-256：`1957c45ec37e12b299192e6b75454aad914306490762c915dad10f5b053cd104`。

## 7. 阶段 6 完成情况（2026-12-17）

| 任务 | 结果 | 产物/证据 |
|---|---|---|
| T6.01 应用壳/路由/主题 | 完成 | `index.html`、`src/main.js`、`src/presentation/app.js`、`theme.js`、`src/styles/app.css`、endfield-ui 资源；Saira 自托管；底部标签栏 + 顶栏 + 返回 + 主题自动/浅/深；原生返回键处理。 |
| T6.02 课表主页 | 基本完成（刷新/静默重登反馈待阶段 7，通知跳转待阶段 8，日期抽屉未单独实现） | 7×可配置节次网格、当前学期/周/日期、来源筛选、周切换、课程详情对话框、空/错误状态；截图 `docs/migration/ui/schedule-light.png`、`schedule-dark.png`。 |
| T6.03 课程编辑 | 完成 | 手动 CRUD、多 meeting、添加/移除安排保留表单值、校验；导入课程字段级覆盖、隐藏/恢复；截图 `course-editor-dark.png`。 |
| T6.04 学期管理 | 完成 | 列表/新建/编辑/当前开关/删除确认；周一与周数校验；节次时间编辑；级联删除；真机验证通过。 |
| T6.05 数据源/登录 UI | 基本完成（阶段 7 补齐） | 数据源能力/状态/脱敏账号/密码与验证码登录/记住密码/退出；真实图形验证码点选与真实账号环境待验证。 |
| T6.06 导入预览/冲突 UI | 已完成（阶段 7 补齐） | 新增/更新/无变化/冲突/删除候选/隐藏分类、逐项/批量 resolution、应用/取消；真机合成快照验收通过。 |
| T6.07 设置/诊断/导出 | 部分完成（原生/诊断/导出待阶段 8） | 主题、数据统计、隐藏课程恢复、关于；诊断/导出/通知/保活/登录密钥未做。 |
| T6.08 Web 适配与真机验收 | 核心完成（多宽度/横屏/键盘/大字体/性能待补） | 真机 360dp 浅/深主题、手动/导入编辑、筛选、周切换、返回键等通过 CDP 真实交互与截图验证。 |

- 验收报告：`docs/migration/UI_MIGRATION_REPORT.md`；完整测试：`node --test` 54/54。
- 最新 APK SHA-256：`8aa8b04c757147376ed47dfbee1c8532e055d39d04f418367e765adf039e26dd`。
- 真机测试后本地数据已清理，设备停留在课表空状态。

### 2026-12-17 课程表主页布局重构

- 按 `endfield-ui` 与 `SCHEDULE_LAYOUT_REFACTOR.md` 完成课程表主页重构：A 顶栏操作区（Auto Sync 本地状态/主题/设置）、B 紧凑学期信息带、C 三列对称周次导航、D 从属来源筛选、E 单一共享 Grid 课表主体。
- 日期表头/时间轴/背景网格/日叠加层全部落入同一个 CSS Grid，共享 `--time-col-w`/`--periods`/`--period-h`；课程块严格按真实节次与 lane 定位；重叠 narrow lane 使用竖排标题；新增单日详情对话框。
- 真机几何断言通过（7 列表头与叠加层 x/宽差 0、10 行时间轴与课程区行高一致、无外层滚动）；360/390/430 模拟无横向溢出，较矮视口内容区独立滚动。
- 验证：`node --test` 54/54；`pnpm build`、`assembleDebug` 成功；截图 `docs/migration/ui/schedule-before.png`、`schedule-after-light.png`、`schedule-after-dark.png`、`schedule-after-overlap.png`、`schedule-after-day-detail.png`。

### 2026-12-17 固定壳层与局部滚动

- 将全应用改为固定壳层：`html/body` 高度锁定且 `overflow:hidden`，`#app` 为 `100dvh` 纵向 flex；`.screen` 内顶部栏 `flex:none`、中间 `.content` `flex:1 + overflow-y:auto`，底部 `.ef-tabbar` 在滚动容器外且 `flex:none`。
- 底部导航在所有路由固定显示（编辑页高亮父级标签）；移除 body padding / schedule-route 特殊滚动补偿；弹窗面板与单日详情列表本地滚动。
- 真机验证：文档/body 无整体滚动；课程编辑页内容区 `clientHeight=710 / scrollHeight=1299`，`scrollTop=300` 时 `window.scrollY=0`、顶部栏与底部栏位置不变；360×500 模拟设置页内容独立滚动且窗体不滚动。
- 详细记录见 `docs/migration/APP_SHELL_SCROLL.md`；截图 `docs/migration/ui/app-shell-scroll.png`；最新 APK SHA-256 `dc267a2c566c5e4e93a11e0bd1d129eab78ef864e542e3facdb00cc23bd45a47`。

## 8. 阶段 7 完成情况（2026-12-17）

| 任务 | 结果 | 产物/证据 |
|---|---|---|
| T7.01 协议清单与契约基线 | 完成 | `SOURCE_INTEGRATION.md`；脱敏端点/字段/状态映射；JVM/JS 契约测试；Live 测试默认跳过 |
| T7.02 学习通 Native Adapter | 部分完成（真实环境/图形点选验证码未验证） | `source/ChaoxingSourceAdapter.kt`、`ChaoxingCrypto.kt`、`CookieJar.kt`；密码/短信/会话/整学期聚合/静默重登/退出；5 项单测 |
| T7.03 教务 Native Adapter | 部分完成（真实环境/企业微信 OAuth 未验证） | `source/CquetSourceAdapter.kt`、`CquetCrypto.kt`；jwxtwx 密码/JWT/周课表/静默重登；4+1 项单测 |
| T7.04 导入端到端 | 已完成（合成源/真机 UI） | `SchoolSourcePlugin.kt`、`school-source.js`、`source-service.js`、`source-import.js`、导入预览/冲突 UI；JS 63/63，真机合成快照登录/预览/冲突/应用/取消通过 |

- 验收报告：`docs/migration/SOURCE_INTEGRATION_REPORT.md`。
- 截图：`docs/migration/ui/sources-login.png`、`import-preview.png`、`schedule-imported.png`。
- 最新 Debug APK SHA-256：`5dd9e8919a986830898fd3040c270e21a6d0bdc9a7a63e8f3458442d121b7321`。
- 真机测试数据已清理，应用停留在空课表；真实账号环境测试未运行（无环境变量），阶段 7 门禁待复验。

## 9. 下一步（阶段 9）

1. 在关闭 OEM 自启动限制或 AOSP 环境复验系统重启/包替换通知恢复，并在安全环境注入 `FOXCLASS_CHAOXING_TEST_*`/`FOXCLASS_CQUET_TEST_*` 复验真实数据源/图形验证码。
2. 执行 T9.01 全功能回归矩阵，补多宽度/横屏/软键盘/大字体/无障碍/性能回归。
3. 准备签名/Release APK 与最终交付文档，明确通知非精确调度、OEM 保活限制与真实账号未验证项。

### 2026-12-17 阶段 7.1 完成情况

- 学习通：ProxyPin 校正 `getMyLessons` 路径、`booleanCode` POST、短信 `verCode` 双重编码；实现图形点选验证码挑战/校验与 `validate` 复用。
- 教务：适配图片验证码；`classWeek` 多段解析；按真实 `nodesLst` 结构改为课程起止时间可推导时补充节次时间。
- 学期自动填充：接口返回当前周/总周数/开学日期时，完整导入自动创建学期，刷新自动更新，无需用户手动填写。
- 交互：系统注意弹窗居中且恢复焦点；课程/学期/登录字段缺失一次标记全部并聚焦首个；弹窗遮罩关闭；顶栏 33.6px、底栏 33.6px；课表页 10/12 节均无滚动。
- 刷新：自动（前台每 5 分钟/启动/回前台）+ 手动顶栏按钮，均只刷新当前周；Repository 不删除缺席课程、不改 meetings，提示需完整导入的新增/时段变化；设置页可开关自动刷新。
- 验证：JS 73/73；Android JVM 32（30 通过、2 Live 跳过）；APK SHA-256 `32e117c31b4a4f73e32abc612053837a65e9de9e7f3d8ffdc22362aca5b4d91d`；详情见 `SOURCE_INTEGRATION_REPORT.md` 第 5 节，截图 `docs/migration/ui/home-compact.png`。
- 真实账号环境、真实验证码、教务真实服务端差异仍待环境变量复验；后台刷新仍属阶段 8。

### 2026-12-17 阶段 8 完成情况

- 通知：Kotlin `NotificationPlan` 解析/校验/当天选择/重叠确定性/过期；`NotificationPlanPlugin` + 持久化 + 固定通知/渠道 + 非精确闹钟 + 前台服务 + 开机/包替换恢复声明 + 权限/系统设置 + 点击 pending navigation；JS 14 天计划同步与设置 UI。
- 真机：合成当前课程显示固定通知（ID 22595，“正在上课”）；前台服务 `isForeground=true foregroundId=22595`；非精确闹钟已注册；关闭/开启通知开关可清除/恢复；等价通知 Intent 可从设置跳回课表当前周；无崩溃/无敏感数据。
- 保活：`KeepAlivePlugin` 支持可选 1px 透明悬浮窗、电池优化/自启动设置入口；无权限自动降级；真机通过 appops 验证授权/撤销切换。
- 导出：`ExportSharePlugin` 校验文件名/大小/MIME，写 `cache/exports/` 并清理 24h 旧文件，FileProvider 分享；真机导出课程生成 JSON 并打开系统分享面板。
- 安全：Keystore 探针写入→force-stop 重启→校验→清除通过；日志无崩溃；导出/诊断内容脱敏。
- 验证：JS 76/76；Android JVM 36（34 通过、2 Live 跳过）；APK SHA-256 `97e6f6459dc5d5ab3b12af29f34cad1da33cbb37695ce1081d941d2fcf8b36f2`；详情见 `NATIVE_CAPABILITIES_REPORT.md`，截图 `docs/migration/ui/settings-stage8.png`。
- 未通过/待复验：Huawei 真机 `adb reboot` 后系统未触发本应用 BootReceiver；`adb install -r` 的系统日志显示重复 `MY_PACKAGE_REPLACED` 被系统拦截，包替换恢复未取得通过证据；真实账号密码保存/静默重登未执行。

### 2026-12-17 UI 2.0 与四项问题修复

- 通知：修复无当前/下一节时错误取消次日闹钟的问题；保留下一本地午夜闹钟并增加 persisted `NotificationJobService`；通知计划扩展为 60 天/学期结束（上限 1900 条）；新增 `getStatus` 与设置页计划/下一提醒状态；开启通知自动请求权限。
- 切换应用：移除 `visibilitychange` 自动刷新；轻量刷新不再改已有学期开学日期/总周数；按学期持久化查看周并重启恢复。真机验证切换应用 fetch 0 次、周次保持、重启恢复。
- 页面过渡：路由 `.screen-enter` 170ms、对话框 150ms、面板展开与按钮/开关/分段/底栏 120–180ms，支持 reduced-motion；同路由重渲染保留滚动位置。
- 导入预览：改为数据源页内 `import-dialog` 弹窗；遮罩/Esc 取消批次；应用/取消替换历史项。
- UI 2.0：统一浅/深色 token、组件类、设置页八模块、数据源卡片/登录方式切换/状态系统、数字统计仪表盘、底部导航 48dp 命中区（视觉仍约 34px）与技术信息布局。
- 验证：JS 76/76；Android JVM 36（34 通过、2 Live 跳过）；`pnpm build`、`assembleDebug` 成功；APK SHA-256 `516c56dbb199f33a782baf55a0db6a4757c16785ac86d9f11bf60104ec1531d9`；详情见 `UI_2_0_REPORT.md`，截图 `docs/migration/ui/ui2-settings.png`、`ui2-settings-dark.png`、`ui2-sources.png`；测试数据已清理。

### 2026-12-18 短信登录崩溃修复与提示文案清理

- 短信登录失败根因：真机日志 `NoSuchMethodError`，`HttpTransport.urlEncode` 使用 `URLEncoder.encode(String, Charset)`（API 33+），Android 12 设备在 `requestLoginCode` → `queryEncode` 处崩溃；Android Lint 同样报 `NewApi`。
- 修复：改用 API 1+ 的 `URLEncoder.encode(value, StandardCharsets.UTF_8.name())`；新增 `HttpTransportEncodingTest`（检查编译 class 不引用 API 33 重载，修复前失败、修复后通过）。
- 真机验证：调用 `requestLoginCode` 不再崩溃并返回 `AUTH_REQUIRES_VERIFICATION`；UI 点击发送验证码可打开图形验证码弹窗；无 `NoSuchMethodError`/FATAL。真实短信接收仍需真实手机号环境。
- 清理提示性文案：移除设置/数据源/学期与课程编辑页的静态说明与能力标签，仅保留状态、错误/警告、空态、确认和 Native/About 信息；更新三张 UI 截图。
- 验证：JS 76/76；Android JVM 38（36 通过、2 Live 跳过）；`pnpm build`、`assembleDebug` 成功；APK SHA-256 `462531e152b1d273441e61cfff21960ffb1bd0c3bfd59753dec29e0c8f5e2bb4`。
