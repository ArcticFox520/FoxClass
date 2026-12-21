# 执行 Ledger（阶段 3 起）

> Plan: `FoxClass/docs/migration/MIGRATION_PLAN.md`
> 说明：当前执行环境拒绝在 `FoxClass/` 初始化 `.git`（`.git: Permission denied`），因此无法使用标准 git worktree/commit 记录；本文件作为执行账本，记录任务状态、验证命令结果与偏离计划的 Ruling。

## 前置确认（2026-12-16）

- 负责人确认阶段 2：DR-01=CQUET `jwxtwx` JSON/JWT；DR-02=学习通外部文档、支持密码/验证码；DR-07=新仓库只用脱敏结构；DR-08=测试账号已提供（仅运行时环境变量，禁止落地仓库/日志）；DR-03/04/05/06 按默认执行。
- 环境补齐（进行中）：
  - 本机找到 Corretto JDK 17（`D:/FOX/ESP32/Espressif/tools/amazon-corretto-11-x64-windows-jdk/jdk17.0.6_10`），但 Capacitor 7.6.11/AGP 模板要求 Java 21；本地 `D:/FOX/APP/JAVA/jdk-21-jre` 为 JRE，已从清华镜像下载完整 JDK 21 到 `.tools/`。
  - 从 Google 镜像并行下载并解压 Android SDK：cmdline-tools（146.5MB 解压后）、platforms/android-35、build-tools/35.0.0 到 `D:/FOX/VScode/FoxClass/.tools/android-sdk`；无 `package.xml`（待 Gradle 验证是否足够）。
  - 从华为镜像下载 Gradle 8.11.1 到 `.tools/gradle-dist/gradle-8.11.1`。
  - Node v24.22.3 + pnpm v11.28.5 使用工作区内 `.pnpm-store`（store 位于项目内避免 Windows symlink EPERM）；npm 走 npmmirror。已安装 Vite 8.4.4、Capacitor 7.6.11、@capacitor-community/sqlite 7.0.3。
  - `.gitignore` 已忽略 `node_modules/`、`dist/`、`.pnpm-store/`、`.tmp/`、Android 构建目录与签名文件。

## 任务记录

- Task T3.01（部分）: 新工程初始化 — Web 构建已通过（`vite build` exit 0，dist 生成）；Capacitor Android 工程已生成（`com.foxclass.app`，minSdk 26，compile/target 35，versionName 3.0.0/versionCode 30000）；Debug APK 待 Gradle/Android SDK 验证。
  - Ruling: 选择 Capacitor 7.6.11（而非 9.2.0） — 9.2.0 模板要求 compileSdk 37/AGP 9.4.1/Gradle 9.8.2/Java 21，而当前可稳定获取的 SDK 为 35 且计划基线为 35；7.6.11 模板匹配 compileSdk 35/AGP 8.7.2/Gradle 8.11.1，仅需 Java 21（已本地准备） — 风险：后续如升级 Capacitor 需同步升级 SDK/AGP/Gradle。
  - Ruling: 本机 npmjs 网络不稳定，使用 npmmirror 与 Aliyun Maven/Gradle 镜像作为下载源；项目 `.npmrc` 指向 npmmirror；不影响代码接口 — 风险：镜像可用性依赖第三方镜像，CI 可改回官方源。

- Task T3.01（构建部分完成，门禁未过）: 环境与构建验证 —
  - 负责人已确认阶段 2 决策；DR-01/CQUET=`jwxtwx` JSON/JWT、DR-02 学习通外部文档（密码/验证码）、DR-07 只使用脱敏结构、DR-08 测试账号仅运行时环境变量、DR-03/04/05/06 按默认执行，已更新 `DECISIONS_REQUIRED.md`/架构/计划/风险文档。
  - 下载并解压 Android 平台/构建工具到 `.tools/android-sdk`（Platform 35、Build-Tools 35.0.0、cmdline-tools）；JDK 21 从清华镜像下载到 `.tools/jdk21`；Gradle 8.11.1 从华为镜像下载到 `.tools/gradle-dist`。
  - Vite 8.4.4 构建成功：`dist/index.html` + `dist/assets/index-*.js`。
  - Gradle `assembleDebug` 成功（118 tasks），Debug APK 复制到 `FoxClass/android/app/build/outputs/apk/debug/app-debug.apk`；校验：`com.foxclass.app`、versionCode 30000、versionName 3.0.0、compileSdk 35、minSdk 26、targetSdk 35；原生库仅 `lib/arm64-v8a/libsqlcipher.so`；SHA-256 `184762d75493260dd85de8d63baecc6b2a505fb934f0477e8b1a6ac2c63cf73b`。
  - Ruling: Capacitor 7.6.11（而非 9.2.0）— 与已确定的 compile/targetSdk 35 基线兼容；9.2.0 需要 compileSdk 37/AGP 9.4.1/Gradle 9.8.2 且 SDK 37 不可稳定获取 — 风险：后续升级需同步升级工具链。
  - Ruling: 使用 JDK 21（Capacitor 7.6.11 与 SQLite 插件编译选项要求 JavaVersion.VERSION_21）— 风险：开发/CI 环境需固定 JDK 21。
  - Ruling: 本机使用 Aliyun/npmmirror/Huawei/Tuna 镜像与本地 `.tools` 工具链；通过直接 Java 启动 Gradle、`--project-cache-dir`、init 脚本重定向 buildDir 到 `.tools/build-out`、把 `ANDROID_USER_HOME`/`GRADLE_USER_HOME`/`java.io.tmpdir` 指向 `.tools` 来绕开当前 DSH/Windows 环境的目录写入限制 — 风险：这是本机环境适配，不是项目标准构建方式；常规环境应按 `DEVELOPMENT_WORKFLOW.md` 使用 `./gradlew` + 本地 SDK，CI 需在正常环境中验证。
  - Ruling: 配置 `ndk.abiFilters "arm64-v8a"` 保持旧版仅 arm64 产品约束；SQLite 插件默认会带入 4 个 ABI，过滤后仅 `lib/arm64-v8a/libsqlcipher.so` — 风险：x86 模拟器无法安装该 APK（需要时另配测试变体）。
  - Ruling: `android/build.gradle` 通过 subprojects 统一设置 buildToolsVersion 35.0.0，并在 app module 显式设置 — 因 AGP 8.7.2 默认请求 Build-Tools 34.0.0，与已安装 35.0.0 不一致 — 风险：升级 AGP 时需复核默认 Build-Tools 版本。
  - 未完成：T3.02 SQLite 真机 Smoke（无设备）、T3.03 Native Bridge/安全存储 Smoke（未实现）、APK 安装启动（`adb devices` 无设备）、Git 初始化（环境拒绝 `.git`）。
- 阶段 3 门禁状态：**未通过**（Web/APK 构建通过，但缺设备运行期验收与 Bridge/安全存储 Smoke）；下一步执行 T3.03 并等待设备。

## 2026-12-17 阶段 3 收尾（Git 初始化 + 真机验证）

- Git：在 `FoxClass/` 执行 `git init -b main` 成功，初始提交 `d9e5e27`（阶段 0-3 已有文档与骨架）；后续桥接/测试/文档变更另行提交。此前 `.git: Permission denied` 由旧沙箱策略导致，当前策略下已解决。
- 设备：`adb devices` 发现 `ANP4C201...`（HUAWEI BMH-AN10，Android 12/API 31，arm64-v8a）。
- T3.02 完成：`@capacitor-community/sqlite` 7.0.3 真机 Smoke 通过；SQLite 事务验证使用插件显式 API `beginTransaction/rollbackTransaction`（不再用 SQL `BEGIN/ROLLBACK` 字符串，避免插件自动事务冲突）。
- T3.03 完成：新增 Kotlin `BridgeContract`（含 2 项 JVM 单元测试）、`SecureCredentialStore`（Android Keystore AES-256-GCM + SharedPreferences 密文）、`FoxClassBridgePlugin`（getBridgeInfo/ping/安全存储探针）、`MainActivity` 插件注册；JS 新增 `native-bridge.js`、`sqlite-smoke.js`、`startup-smoke.js` 和 9 项 Node 测试，`main.js` 在原生环境自动运行自检并显示状态。
- 验证证据：`pnpm build` 成功；`pnpm exec cap sync android` 成功；`testDebugUnitTest` 通过；`assembleDebug` 成功；设备安装启动成功；第一次启动 `secureStorage.phase=prepare`、`ok=true`；force-stop 后第二次启动 `secureStorage.phase=restart-verify, matches=true, cleared=true`、`sqlite.ok=true`、`bridge.pong=true`、整体 `ok=true`；界面显示“FoxClass 3.0 · 运行时自检通过”。
- Ruling: Kotlin 增量缓存/投影目录（`.kotlin`）与 Gradle 用户目录继续放在工作区 `.tools` 下（`-Pkotlin.project.persistent.dir`、`--project-cache-dir`、`buildDir` 重定向），避免当前 Windows 工具目录低完整性级别导致 Java 进程无法写入项目目录；标准环境仍按 `DEVELOPMENT_WORKFLOW.md` 使用 `./gradlew` — 风险：本机命令与项目标准构建略有差异，CI/负责人环境需实际运行验证。
- Ruling: 阶段 3 临时 `main.js` 展示运行时自检结果；阶段 6 将被正式页面替换，当前仅为骨架验证，不构成最终 UI — 风险：若误发布此骨架，用户看到的是自检页而非产品界面。
- 阶段 3 门禁状态：**通过**（Web/APK 构建、真机安装启动、Native Bridge、Keystore 跨重启、SQLite 事务 Smoke 均通过）。

## 2026-12-17 阶段 4 完成

- T4.01：新增 `src/domain/errors.js`、`src/domain/models.js`，测试 6 项通过（错误码/FoxError、Semester 周一校验、当前周前后边界、周日期范围、周期时间解析、Course/Meeting 周次/单双周校验）。
- T4.02：新增 `src/domain/schedule.js`，测试 4 项通过（按学期周次/隐藏/单双周展开；7×N 重叠分列与 span 截断；同 courseId+sourceId 才合并、30 分钟规则；跨源/不同课程不合并）。
- T4.03：新增 `src/domain/conflict.js`，测试 7 项通过（新增/无变化、字段自动更新、字段冲突与本地保留、来源回退清除覆盖、来源删除候选 vs 本地修改冲突、墓碑跳过、跨源隔离）。
- T4.04：新增 `src/app/auth-coordinator.js`，测试 8 项通过（成功/失效静默重登并单次重试/无密码源/无效凭据阻塞/暂时失败可重试/再次失效停止/网络失败保持状态/退出登出清凭据）。
- T4.05：新增 `src/domain/notification-plan.js`，测试 4 项通过（按学期/时区生成绝对时间计划、隐藏/单双周/非法时间过滤、当前/下一节/无课选择、重叠确定性排序）。
- T4.06：新增 `docs/migration/DOMAIN_MIGRATION.md`，记录旧新行为差异与旧测试对照；未复制真实敏感数据。
- 全量 JS 测试：`node --test` 38/38 通过（耗时约 0.3s）；`testDebugUnitTest` 仍通过（Kotlin 未改动）。
- 阶段 4 门禁状态：**通过**（纯逻辑与差异已处理；真实 Native/数据源集成按计划留阶段 7/8）。

## 2026-12-17 阶段 5 完成

- T5.01：新增 `src/data/schema.js`（Schema v1：semesters/courses/course_meetings/source_links/course_overrides/import_batches/import_conflicts/settings/schema_migrations）、`src/data/migrations.js`（事务迁移/失败回滚/幂等）；`tests/data-migrations.test.js` 4 项通过（含未来 v2 迁移模拟与失败回滚）。
- T5.02：新增 `src/data/repository.js`、`src/platform/sqlite-driver.js`、`src/app/data-layer-smoke.js`、`tests/helpers/node-sqlite-driver.js`；Repository 测试 7 项通过（学期当前唯一/级联、手动 CRUD、导入幂等/更新/删除、字段冲突 keep_local/accept_source、来源删除冲突、墓碑、事务回滚、关闭重开持久化）；全量 JS 测试 50/50 通过。
- T5.03：新增 `SecretStore.kt`、`NativeCredentialStore.kt`；`SecureCredentialStore` 实现 `SecretStore`；Kotlin `NativeCredentialStoreTest` 3 项通过（与 `BridgeContractTest` 2 项合计 5 项）；凭据/会话按 sourceId 命名空间隔离，密码只留 Native，登出/清除接口就绪；SchoolSourcePlugin 接入留阶段 7。
- 真机：重新构建、安装并启动（APK SHA-256 `1957c45ec37e12b299192e6b75454aad914306490762c915dad10f5b053cd104`）；`[FOXCLASS_SMOKE]` 中 `dataLayer.ok=true`、`schemaVersions=[1]`、`manualCourseCreated/importApplied/conflictKeptLocal/cleanedUp` 全部 true，整体 `ok=true`。
- 阶段 5 数据层门禁：**通过**（数据层/事务/迁移/离线/重启/导入冲突验证通过；T5.03 安全存储与阶段 7 数据源插件接口衔接）。

## 2026-12-17 阶段 6 核心 UI 完成

- 读取并应用 `endfield-ui`：引入自托管 `endfield.css`、Saira 变量字体（含许可证）、等高线资源、`fx.js`、`variant.js`；变体卡为 `yellow / neutral / standard / contours / standard / calm`；应用壳/页面均为移动优先 `ef-*` 组件。
- T6.01：`index.html` 替换为正式应用壳；`src/presentation/app.js` 实现路由/底部标签栏/顶栏/主题/对话框/历史栈；`theme.js` 实现自动/浅/深；`MainActivity.onBackPressed` 接入 WebView 返回；浏览器模式明确降级提示；无远程字体/脚本。
- T6.02：课表主页对接 `FoxClassRepository` + 领域布局：当前学期/周、日期、7×可配置节次、今日列、来源筛选、周切换、课程详情对话框、空/错误状态。
- T6.03：课程编辑：手动课程 CRUD、多 meeting 编辑、导入课程字段级覆盖（仅变更字段、事务提交）、隐藏/恢复；校验与确认完整。
- T6.04：学期管理：列表/新建/编辑/当前开关/删除确认/节次时间文本编辑/周一与周数校验；删除级联；真机验证。
- T6.05/T6.06：数据源与导入页面仅诚实占位，明确说明未接入；等待阶段 7 `SchoolSourcePlugin`/真实课表快照后补齐 UI（数据层引擎阶段 5 已具备）。
- T6.07：设置页完成主题、数据统计、隐藏课程恢复、关于/原生说明；通知/保活/诊断/导出/登录密钥待阶段 8。
- T6.08：HUAWEI BMH-AN10 真机通过 CDP 完成真实 DOM 交互验收（创建学期、课程详情/编辑/添加安排/校验/创建/删除、导入隐藏/恢复、筛选、周切换、主题、学期编辑/非法日期/删除、硬件返回键、对话框返回）；测试数据已清理；截图存 `docs/migration/ui/`；报告 `UI_MIGRATION_REPORT.md`。
- 自动化：新增 `tests/presentation-state.test.js` 4 项（课表视图/来源筛选/周日期/主题自动）；`node --test` 54/54 通过；`pnpm build`、`assembleDebug` 成功。
- 阶段 6 门禁状态：**核心页面通过**（数据源登录/导入 UI 与原生诊断/导出按计划随阶段 7/8；T6.05/T6.06 未宣称完成）。

## 2026-12-17 课程表主页布局重构

- 分析并记录当前 DOM/几何问题于 `docs/migration/SCHEDULE_LAYOUT_REFACTOR.md`：原实现为 `.schedule-head` / `.schedule-body` 两套独立 Grid，列宽/行高重复定义，日列内课程块绝对定位；无单日详情，内容随 body 滚动。
- 重构 `src/presentation/app.js` 课表渲染与 `src/styles/app.css`：单一 `.schedule-grid` 共享 `grid-template-columns` / `grid-template-rows`；表头、时间轴、背景网格、日叠加层均为同一 Grid 显式项；课程块按真实 `rowIndex/rowSpan/columnIndex/columnCount` 定位；移除整列淡黄装饰；右侧加入真实 `AUTO SYNC / 本地` 状态、主题、设置；A–E 信息带紧凑化；新增切角日期按钮与单日详情对话框；课表内容独立滚动、底部导航固定。
- 真机几何断言：`passed=true`，7 日表头与叠加层 x/宽差 0，10 行时间轴 45.99px/行与 46px `--period-h` 一致，8 个课程块 2 节高度 90px 且 top 对应对齐，无外层滚动；重叠 lane 24.35px 位于 52.7px 日列内并竖排可读。
- 响应式模拟：360/390/430 宽无横向溢出，表头/叠加层对齐不变；较矮视口 `.schedule-content` 独立滚动。真机 424×892 下 10 节完整可见。
- 功能回归：来源筛选、周切换/回到本周、单日详情→课程详情→编辑→返回、主题切换、设置页往返均通过 CDP 真机验证；`node --test` 54/54；`pnpm build`/`assembleDebug` 成功。
- 截图：`docs/migration/ui/schedule-before.png`、`schedule-after-light.png`、`schedule-after-dark.png`、`schedule-after-overlap.png`、`schedule-after-day-detail.png`；最新 APK SHA-256 `8aa8b04c757147376ed47dfbee1c8532e055d39d04f418367e765adf039e26dd`。

## 2026-12-17 固定壳层与局部滚动

- 重构 `src/presentation/app.js` 渲染壳层与 `src/styles/app.css`：移除 `ef-has-tabbar`/`ef-schedule-route` 切换和 body 滚动依赖；`html/body` `height:100%; overflow:hidden`，`#app` `height:100dvh; display:flex; flex-direction:column; overflow:hidden`；`.screen` `flex:1; min-height:0; display:flex; flex-direction:column; overflow:hidden`；`.ef-topbar` `flex:none; position:relative`；`.content` `flex:1; min-height:0; overflow-y:auto`；`.ef-tabbar` `position:static; flex:none` 且所有路由渲染，编辑页高亮父级标签；弹窗面板 `max-height + overflow-y:auto`。
- 真机（424×892）CDP 验证：四标签页面文档/body 均无整体滚动（doc/body scrollHeight=clientHeight=892，body overflow hidden），`window.scrollTo(0,200)` 后 `scrollY=0`，顶部栏 `y=0`、底部栏 `bottom=892.35` 不变；课程编辑页内容 `clientHeight=710/scrollHeight=1299`，`scrollTop=300` 时 window/html 滚动仍为 0，顶部/底部栏位置不变。
- 360×500 模拟：设置页内容区 `clientHeight=318/scrollHeight=712`，`scrollTop=160` 生效，window/html 滚动为 0，顶部栏 y=0、底部栏 bottom=500。
- 验证：`node --test` 54/54；`pnpm build`、`assembleDebug` 成功；最新 APK SHA-256 `dc267a2c566c5e4e93a11e0bd1d129eab78ef864e542e3facdb00cc23bd45a47`；截图 `docs/migration/ui/app-shell-scroll.png`；记录 `docs/migration/APP_SHELL_SCROLL.md`。

## 2026-12-17 阶段 7 数据源集成

- T7.01：新增 `SOURCE_INTEGRATION.md`（脱敏端点/字段/状态/限制）与 `SOURCE_INTEGRATION_REPORT.md`；契约测试使用合成数据与 fake `HttpTransport`；真实环境测试 `LiveSourceAdaptersTest` 通过 `Assume` 默认跳过，凭据环境变量不落仓库。
- T7.02：新增 `HttpTransport.kt`、`CookieJar.kt`、`SourceModels.kt`、`WeekPatterns.kt`、`ChaoxingCrypto.kt`、`ChaoxingSourceAdapter.kt`；实现密码/短信验证码登录、Cookie 会话、`getToken` 会话检查、按周获取并合并整学期课表、静默重登、退出清除；5 项单测通过。
- T7.03：新增 `CquetCrypto.kt`、`CquetSourceAdapter.kt`；实现 `jwxtwx` 密码登录（AES-128-ECB+双层 Base64）、JWT 会话、4 小时过期本地检查、教学周/节次模式/按周课表映射、401 会话失效、静默重登、退出清除；4+1 项单测通过；企业微信 OAuth 未实现。
- Bridge：新增 `SchoolSourcePlugin.kt`，`MainActivity` 注册；提供 capabilities/login/requestLoginCode/loginWithSmsCode/checkSession/silentRelogin/fetchCourses/hasStoredPassword/clearSession/logout/getLoginDiagnostics；`capacitor.config.json` 设置 `loggingBehavior: none` 避免调试日志记录插件入参。
- T7.04：新增 `school-source.js`、`source-service.js`、`source-import.js`；Repository 新增 `cancelImportBatch`（含测试）；数据源 UI、登录/验证码表单、记住密码/退出确认、导入预览/冲突/批量 resolution/应用/取消接入真实 Native 契约。
- 测试：JS `node --test` 63/63；Android JVM 27 项（25 通过、2 Live 跳过、0 失败）；`pnpm build`、`assembleDebug` 成功。
- 真机（424×892）验证：`getCapabilities` 返回两个来源；空凭据登录 Native 返回 `VALIDATION` 并显示“请输入账号和密码”；无会话 `fetchCourses` 返回 `SESSION_EXPIRED`、`checkSession` 返回 `ABSENT`；`logout` 成功清凭据；用合成快照走通“导入预览→2 个冲突→批量保留本地→应用→手动课程保留/本地覆盖保留/来源更新生效/新课程添加”；取消预览批次变 `cancelled`；测试数据已清理。
- 最新 APK SHA-256 `5dd9e8919a986830898fd3040c270e21a6d0bdc9a7a63e8f3458442d121b7321`；截图 `docs/migration/ui/sources-login.png`、`import-preview.png`、`schedule-imported.png`。
- 阶段 7 门禁：**部分通过**（实现/契约/桥接/合成真机验收通过；真实账号环境未执行）。

### 阶段 7 Rulings（移植决策）

- Ruling: 学习通图形汉字点选验证码不伪造实现 — 外部文档缺少前端 SDK `token` 派生规范，错误实现可能绕过人机验证/产生错误登录 — 代价：需要图形验证的账号在 App 内会收到 `AUTH_REQUIRES_VERIFICATION`，需后续补齐完整交互。
- Ruling: CQUET 企业微信 OAuth 不纳入本阶段 — DR-01 主协议为账号密码/JWT，文档 06 为附加登录方式，缺少真机 OAuth 链路 — 代价：企业微信免密登录暂不可用。
- Ruling: 整学期课表按 `1..maxWeek` 逐周获取并合并，上限 30 周 — 两个权威接口均按周返回，无法一次取整学期 — 代价：导入请求较多，超过 30 周产生截断 warning。
- Ruling: CQUET `nodesLst` 节次时间采用多字段容错解析，缺失时返回空并加 `LESSON_TIMES_UNAVAILABLE` warning — 外部文档未给出完整字段样例，不编造时间 — 代价：CQUET 导入后学期节次时间可能需用户手动补充/后续按真实响应适配。

## 2026-12-17 阶段 7.1 抓包校正、交互与刷新

- ProxyPin 只读分析（不复制真实值）：修正学习通 `/curriculum/getMyLessons` 路径、`booleanCode` POST、短信 `verCode` 双重 URL 编码；从归档 SDK/HAR 还原学习通图形点选验证码 token/captchaKey/iv/check 流程；确认教务 `nodesLst` 仅含 `nodeName/nodeNumber`、`classWeek` 可含多段，补充教务 `/getVerifyImg` 图形验证码适配与课程起止时间推导。
- 自动学期元数据：新增 `src/app/semester-meta.js`；数据源完整导入/刷新根据 API 返回的 `semesterHint`、当前周自动创建或更新学期名称/开学周一/总周数/空节次时间；完整导入在无学期时自动建学期，不再要求用户填写接口已返回字段。
- 交互：新增持久化居中注意弹窗（不重新渲染页面、关闭恢复焦点）与验证码弹窗（图片点选/图片文本）；字段校验改为纯模块 `form-validation.js`，课程/学期/登录缺字段时一次性全部标记并聚焦首个错误；注意弹窗替代内联错误；所有应用弹窗支持遮罩点击关闭。
- 布局：顶栏修复 `.ef-pair` 标题默认 margin（实测 66.8→33.6px），底栏压缩至 33.6px；课表内容区 `overflow:hidden`，网格使用 `minmax(0,1fr)` 行并以百分比定位课程块；10/12 节真机 `scrollHeight === clientHeight`。
- 刷新：Repository 新增 `refreshCurrentWeek`（更新已有来源课程字段、遵守 override、不删除缺席课程、不修改 meetings、报告待完整导入）；自动刷新前台启动/回到前台/每 5 分钟，设置页可开关；课表顶栏新增手动刷新按钮；手动与自动均只抓当前周；自动失败不抢焦点，手动失败居中弹窗。
- 验证：JS 73/73；Android JVM 32 项（30 通过、2 Live 跳过、0 失败）；`pnpm build`、`assembleDebug` 成功；最新 APK SHA-256 `32e117c31b4a4f73e32abc612053837a65e9de9e7f3d8ffdc22362aca5b4d91d`；真机验证见 `SOURCE_INTEGRATION_REPORT.md` 第 5 节；截图 `docs/migration/ui/home-compact.png`；测试数据已清理。
- 新增 Rulings：手动刷新也只当前周（完整整学期导入仍通过数据源页）；自动刷新仅应用前台；学习通/教务图形验证码均适配；当前周轻量刷新不自动应用新增/时段变化，提示完整导入。

## 2026-12-17 阶段 8 Android 原生能力

- T8.01：新增 `notification/NotificationPlan.kt`（计划解析/校验/当天选择/重叠确定性/过期）、`NotificationRuntime`、`CourseNotificationManager`、`CourseNotificationScheduler`、`CourseNotificationReceiver`、`CourseNotificationService`、`NotificationBootReceiver`、`NotificationNavigation`、`NotificationPlanPlugin`；JS 新增 `native-capabilities.js`、14 天计划同步、设置通知开关/权限状态、点击回到当前周。
- T8.03：新增 `KeepAlivePlugin`/`KeepAliveRuntime`（可选透明悬浮窗、电池优化/自启动入口、权限缺失降级）与 `ExportSharePlugin`（文件名/大小/MIME 校验、cache/exports、24h 清理、FileProvider）；Manifest/权限/资源/MainActivity 使用新包名组件；设置页补齐通知/后台/导出区；`file_paths.xml` 仅暴露 `cache/exports/`。
- 验证：JS 76/76；Android JVM 36（34 通过、2 Live 跳过、0 失败）；`pnpm build`、`cap sync`、`assembleDebug` 成功；APK SHA-256 `97e6f6459dc5d5ab3b12af29f34cad1da33cbb37695ce1081d941d2fcf8b36f2`。
- 真机（424×892）：合成当前课程通知 ID 22595 标题“正在上课 · Synthetic Notif Course”；`CourseNotificationService` 前台运行 `foregroundId=22595`；闹钟 `REEVALUATE_COURSE_NOTIFICATION` 已注册；关闭/开启通知开关清除/恢复同一通知；等价 Intent 点击通知从设置跳回课表当前周（pending 消费为 false）；保活 appops 授权/撤销切换无崩溃；课程导出生成 804B JSON 并打开分享面板；Keystore 探针跨 force-stop 重启校验通过；清理后空数据/无残留通知/无崩溃日志。
- T8.02 限制：Huawei 真机 `adb reboot` 后 `BOOT_COMPLETED` 已发出但本应用 BootReceiver 未被系统启动；`adb install -r` 日志出现 `shouldPreventSendBroadcast second BroadcastRecord{MY_PACKAGE_REPLACED}`，包替换恢复未取得通过证据。真实账号静默重登全链路仍待环境变量复验。
- 新增 Rulings：通知计划使用 14 天覆盖窗口 + 仅当天当前/下一节；使用非精确闹钟（不申请精确闹钟权限）；DR-04 解释为可选保活默认关闭、权限缺失降级；通知前台服务使用 `specialUse` 类型并接受 Android/OEM 限制；导出限定 `application/json`/`text/plain`/`text/csv` 且 24h 清理。

## 2026-12-17 UI 2.0 与修复

- 修复通知：`NotificationRuntime` 在 NONE 时取消闹钟导致次日不提醒的问题；改为保留下一本地午夜闹钟并增加 persisted `NotificationJobService`；计划窗口 14→60 天且上限 1900 条；新增原生 `getStatus`、设置页计划状态、开启通知自动请求权限。
- 修复切换应用：移除 `visibilitychange` 自动刷新；轻量刷新不改已有学期元数据；新增 `viewWeekBySemester` 持久化并在启动恢复。真机验证切换应用不 fetch 且周次保持，force-stop 重启后恢复第 12 周。
- 修复页面过渡：路由入场、对话框、面板展开、按钮/开关/分段/底栏动效；同路由重渲染保留滚动；reduced-motion 关闭。
- 导入预览改为 `import-dialog` 弹窗，数据源页保持在下层；遮罩/Esc 取消未应用批次；应用/取消替换历史。
- UI 2.0：统一色彩/深色 token、`fc-*` 组件类、设置页 8 模块、数据源卡片与密码/短信 tab 登录、状态系统、数字仪表盘、48dp 底栏命中区（视觉 34px）、About 技术信息。
- 验证：JS 76/76；Android JVM 36（34 通过、2 Live 跳过）；`pnpm build`/`assembleDebug` 成功；APK SHA-256 `516c56dbb199f33a782baf55a0db6a4757c16785ac86d9f11bf60104ec1531d9`；真机验证见 `UI_2_0_REPORT.md`；测试数据清理后为空课表。
- 新增 Ruling：底栏以视觉 34px + 向上透明 48dp 命中区兼顾此前“半高”与 UI 2.0 触控要求；通知计划窗口定为 60 天/学期结束（上限 1900 条）；轻量刷新不改学期元数据。

## 2026-12-18 短信登录修复与文案清理

- 根因证据：设备日志 `java.lang.NoSuchMethodError: No static method encode(Ljava/lang/String;Ljava/nio/charset/Charset;)...URLEncoder` at `HttpTransportKt.urlEncode` → `queryEncode` → `ChaoxingSourceAdapter.requestLoginCode`；Android Lint `NewApi` 指向 `HttpTransport.kt:79`（要求 API 33，minSdk 26）。
- 修复：`urlEncode` 改用 `URLEncoder.encode(value, StandardCharsets.UTF_8.name())`；新增 `HttpTransportEncodingTest` 断言 UTF-8 编码输出且 class 不引用 `(String, Charset)` 重载（先红后绿）。
- 真机：`requestLoginCode` 不再崩溃，返回 `AUTH_REQUIRES_VERIFICATION`；发送验证码按钮可正常打开图形验证码弹窗，进程存活、无 FATAL/NoSuchMethodError。
- 提示文案：删除设置页导出/Keystore/自动刷新/主题/通知/保活说明、数据源描述与能力标签、记住密码说明、学期/课程编辑辅助说明；删除对应未使用 CSS。保留动态状态、错误/警告、确认、空态和 Native/About。
- 验证：JS 76/76；Android JVM 38（36 通过、2 Live 跳过）；`pnpm build`/`assembleDebug` 成功；APK SHA-256 `462531e152b1d273441e61cfff21960ffb1bd0c3bfd59753dec29e0c8f5e2bb4`。
- 新增 Ruling：数据源/设置页仅保留必要状态与操作，不展示常驻说明性文案；所有网络表单编码使用 minSdk 可用的 String 编码重载，并加 bytecode 级回归测试。
