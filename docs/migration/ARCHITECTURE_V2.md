# FoxClass 3.0 目标架构（阶段 2）

> 状态：待负责人确认阶段 2 门禁。
> 依据：阶段 1 审计结果（`CODEBASE_AUDIT.md`、`DATA_AUDIT.md`、`DEPENDENCY_MAP.md`、`RISK_REGISTER.md`）与负责人最新要求。
> 已确认前提：全新应用，包名 `com.foxclass.app`；不迁移旧数据、不要求旧版升级兼容；3.0 同时包含手动课程编辑、学期管理、多数据源并存、导入冲突处理；本地记住密码并在凭证失效时静默重试取课表（仅密码登录源）；UI 按 `endfield-ui`。

## 1. 目标与非目标

### 1.1 目标

1. 以 HTML/CSS/原生 JavaScript + Vite 重建前端，以 Capacitor Android + Kotlin 插件保留必要的 Android 能力。
2. 核心领域逻辑（学期、周次、课程/安排、手动编辑规则、显示布局、导入差异/冲突、通知计划）用纯 JS 实现并可独立测试。
3. 使用 SQLite 作为结构化业务数据唯一持久化存储；原生安全存储继续管理凭据、密码、Cookie/Token。
4. 支持多学期、手动课程、多数据源并存、导入预览与字段级冲突处理。
5. 密码登录源支持本地加密记住密码，凭据失效时静默重登并重试取课表一次；失败保留本地数据且不循环。
6. 通知不依赖 WebView 存活或 JS 定时器；核心课表离线可读。
7. 每阶段可验证、可回退；不编造 API/字段/认证行为；未验证项明确标注。

### 1.2 非目标

- 不迁移 XingClass 旧数据，不兼容旧包名/签名/SharedPreferences/JSON 缓存/旧 Keystore 别名。
- 不实现独立后端、云同步、多账号体系、跨数据源自动合并/去重。
- 不保留旧新拟物视觉；不引入 React/Vue/Angular 等大型前端框架。
- 不将学校数据源写回学校系统（只读/导入）。

## 2. 技术栈与工程结构

### 2.1 技术选型

| 层次 | 选型 |
|---|---|
| Web 前端 | HTML5 + CSS3 + 原生 JavaScript（ES Modules）+ Vite |
| Android 容器 | Capacitor（Android） |
| 原生能力 | Kotlin + Android SDK，通过 Capacitor Plugin / Native Bridge 暴露 |
| 数据持久化 | SQLite（驱动在阶段 3 验证：社区 Capacitor SQLite 插件或自研薄原生 SQLite 插件，统一封装为 `DatabaseDriver`）；未来 3.x Schema 迁移 |
| 安全存储 | Android Keystore + 应用私有加密存储（封装为可替换 `SecureCredentialStore`） |
| 网络/认证 | 数据源 Native Adapter（OkHttp + CookieJar/JWT/SSO/HTML/JSON 解析）；普通无特殊认证的远程 API 才能放 JS 数据层 |
| 测试 | JS 单元/集成（建议 Vitest 或等价轻量工具，阶段 3 确认并锁定版本）；Kotlin JUnit/MockWebServer；SQLite 数据层测试；Capacitor Bridge/Native 集成测试；真机/模拟器 UI/E2E |
| 构建 | Vite build → Capacitor sync → Gradle APK；`applicationId/namespace = com.foxclass.app`；版本从 3.0.0 开始独立编号 |

### 2.2 目录结构（建议）

```text
FoxClass/
├─ index.html
├─ package.json / pnpm-lock.yaml / vite.config.js
├─ capacitor.config.*
├─ src/
│  ├─ main.js                      前端入口/组合根
│  ├─ presentation/                页面、组件、样式、路由、i18n/文案
│  │  ├─ pages/                    schedule / course-editor / semesters / sources /
│  │  │                            import-preview / conflicts / settings / diagnostics
│  │  ├─ components/               schedule grid/cards/drawer, forms, dialogs, bars...
│  │  └─ styles/                   endfield-ui token/主题/布局
│  ├─ app/                         用例与应用服务
│  │  ├─ auth/                     AuthCoordinator（状态机、静默重登编排）
│  │  ├─ semester/                 学期管理用例
│  │  ├─ courses/                  课程查询、手动编辑、来源覆盖/隐藏
│  │  ├─ import/                   导入预览/冲突解决/应用协调
│  │  ├─ notifications/            通知计划生成与同步
│  │  └─ diagnostics/              日志/导出服务
│  ├─ domain/                      纯 JS 领域（无 DOM/平台/SQLite）
│  │  ├─ models/                   Semester, Course, CourseMeeting, SourceRef, ...
│  │  ├─ schedule/                 周次/日期计算、布局、合并展示
│  │  ├─ conflict/                 字段级 diff/冲突检测/解决规则
│  │  ├─ notification/             通知计划计算
│  │  ├─ auth/                     状态、错误、能力
│  │  └─ errors/                   统一错误/结果
│  ├─ data/                        Repository 接口与实现、SQLite DTO/事务、来源快照校验
│  └─ platform/                    Capacitor/Native Bridge 适配器（不泄露具体插件细节）
├─ android/                        Capacitor Android 工程（com.foxclass.app）
│  └─ app/src/main/java/com/foxclass/app/...
│     ├─ MainActivity / FoxClassApplication
│     ├─ bridge/                   插件注册、错误/超时/取消、版本协商
│     ├─ source/                   SchoolSourcePlugin + chaoxing/cquet adapters
│     ├─ security/                 SecureCredentialStore（Keystore）
│     ├─ notification/             NotificationPlanPlugin + 闹钟/服务/Receiver
│     ├─ keepalive/                KeepAlivePlugin（若保留）
│     ├─ share/                    Export/Share/FileProvider
│     └─ db/                       （若采用自研 SQLite 插件）
├─ tests/                          JS 单元/领域/数据层/Bridge 契约测试与 fixtures
├─ docs/migration/                 本阶段审计/架构/计划/报告
└─ docs/migration/PROGRESS.md      阶段进度与门禁记录
```

## 3. 分层与依赖规则

```text
Presentation
   │ 调用 app 用例；不直接访问 SQLite/HTTP/Keystore/Android
   ▼
Application
   │ 编排用例、状态、事务边界；调用 domain + repository + platform code
   ├──────────────► Domain（纯 JS 模型/规则/错误；无平台依赖）
   ▼
Data（Repository 实现 + SQLite 事务 + 来源快照 DTO 校验/导入数据转换）
   ▼
Platform（Capacitor/Native Bridge 适配器）
   ▼
Native Kotlin（系统能力、认证/网络、安全存储、通知执行、SQLite 引擎）
```

硬性规则：

1. `domain/` 不得 import 平台/Bridge/SQLite/DOM 模块；可在 Node 测试中直接执行。
2. UI 不直接操作 SQLite 表、HTTP 客户端或 Android API；只能通过 `app` 服务与 Repository。
3. 密码、Cookie、Token 不进入 JS 持久化、Web Storage、SQLite、日志、导出或 Bridge 返回值；登录表单中的密码输入仅瞬时传递给 Native 登录方法，随后清空输入引用。
4. 所有业务写操作在 SQLite 事务内完成；失败回滚；不静默删除/覆盖用户数据。
5. 数据源协议差异由 Native Adapter + JS `SourceDescriptor` 能力描述承载；UI 不写 `if (sourceId === ...)`。

## 4. 领域模型

核心实体（详细 SQL 表结构见 `DATA_MIGRATION_PLAN.md`）：

### 4.1 Semester（学期）

- `id`（UUID/ULID，应用生成稳定标识）
- `name`
- `startDate`（第 1 周周一，ISO 本地日期 `YYYY-MM-DD`）
- `totalWeeks`（1..N）
- `periodTimes`（节次时间表，有序数组，默认 10 节，可配置；元素 `"HH:mm-HH:mm"` 或空）
- `isCurrent`（同一时间仅一个当前学期）
- `createdAt` / `updatedAt`

规则：
- 周次 1 基于 `startDate`，周一为一周起点；`currentWeek = floor(daysSince(startDate)/7)+1`，仅在 1..totalWeeks 内有课。
- 课程/导入批次属于学期；切换学期会切换课表、周次计算与通知计划。
- 节次时间作为学期属性可编辑；导入来源提供的节次时间只是建议，不静默覆盖用户已编辑值。

### 4.2 Course / CourseMeeting（课程与安排）

- `Course`：
  - `id`、`semesterId`、`title`、`teacher?`、`location?`、`colorKey`、`notes?`
  - `origin`: `manual` | `imported`；`createdAt/updatedAt`
  - `localStatus`: `visible` | `hidden`（用于隐藏导入课程，防止重新导入复活）
- `CourseMeeting`：
  - `id`、`courseId`、`dayOfWeek`（1=周一…7=周日）、`startPeriod`、`span`
  - `weekStart`、`weekEnd`、`weekParity`（`all`/`odd`/`even` 或显式周次集合，按权威来源字段）
- 约束：课程至少一条 meeting（阶段 4 校验）；节次范围不超出学期节次数量（按当前规则校验/提示）。

手动课程直接写 `courses`（`origin=manual`）与 `course_meetings`，可完整增删改。
导入课程的有效值 = 来源快照值 + 字段级本地覆盖（`course_overrides`）；删除导入课程设置 `localStatus=hidden`（或删除来源绑定并保留墓碑，具体见数据方案），不会被重复导入自动恢复。

### 4.3 SourceLink / FieldOverride（来源绑定与本地覆盖）

- `SourceLink`：连接应用内课程与来源记录：
  - `id`、`courseId`、`sourceId`（如 `chaoxing`/`cquet` 或新源 id）、`externalId`（来源稳定 ID；无真实 ID 时使用带算法版本的合成指纹）、`semesterId`
  - `sourceSnapshot`：最近一次已应用的来源规范化字段/meetings 快照（用于检测来源变化）
  - `sourceStatus`: `active` | `removed`；`localStatus`: `visible` | `hidden`
  - `lastImportBatchId`、时间戳
  - 唯一约束：`(sourceId, semesterId, externalId)`（同源同学期稳定匹配）；同一门课只绑定一个来源记录（跨源不自动合并）。
- `FieldOverride`：`(courseId, fieldKey)` → 本地值；`fieldKey` 覆盖 `title`、`teacher`、`location`、`colorKey`、`notes`、`meetings`（整组安排作为一项，边界清晰）。
- 来源快照更新/回退规则：见第 6 节。

### 4.4 ImportBatch / ImportConflict

- `ImportBatch`：`id`、`sourceId`、`semesterId`、状态（`previewed`/`applied`/`cancelled`/`failed`）、预览计划快照/摘要、来源元数据、时间戳。
- `ImportConflict`：所属批次、来源绑定/课程、字段/类型（`field_changed_both`、`source_removed_local_modified`）、本地值、来源值、处理结果（`keep_local`/`accept_source`/`remove_course`）、解决时间。

## 5. 认证、密码记忆与静默重登

### 5.1 能力模型

`SourceDescriptor`（JS）至少包含：`id`、`displayName`、`loginModes`、`supportsPasswordLogin`、`supportsSmsCodeLogin`、`supportsSilentPasswordRelogin`、`supportsBackgroundRefresh`、`refreshPolicy` 等。登录 UI 按能力描述渲染，不按具体源 id 分支。

- 密码登录源（DR-01 选定教务 `jwxtwx` JSON/JWT 账号密码登录、DR-02 学习通账号密码登录）：成功登录后 Native 将账号+密码加密存入 Keystore 安全存储（按 `sourceId` 命名空间），用于静默重登。
- 企业微信 OAuth/扫码/验证码等非密码登录方式：不保存密码（验证码/OAuth 凭据不落盘）；会话失效后保留课表并提示重新登录，不能静默重登。
- 若密码登录或静默重登触发图形/短信验证码或双因子（DR-02 学习通需支持验证码登录）：返回 `AUTH_REQUIRES_VERIFICATION`，由用户交互完成登录，不伪称已自动登录；验证码不落盘、不进日志。
- 退出登录必须清除该源会话与记忆密码/凭据，防止退出后静默重登；清除该源导入数据是独立操作。

### 5.2 认证状态

建议 JS 状态：`CHECKING`、`UNAUTHENTICATED`、`AUTHENTICATED`、`EXPIRED`、`REAUTHENTICATING`、`CACHED_ONLY`（或 `NEEDS_REAUTH`）、`ERROR`。保留旧版“网络失败不误登出、保留缓存”原则，但增加“有本地数据（手动课程/已导入课表）时不应强制跳登录页”的启动策略（旧版 `UNAUTHENTICATED → LOGIN` 需改）。

### 5.3 静默密码重登流程（核心需求）

对每个数据源的一次刷新/取课流程：

```text
1. 调 Native fetchCourses(sourceId, ...)
2. 若成功：更新来源快照/导入预览或应用，结束
3. 若失败为 SESSION_EXPIRED（明确认证失效）：
   a. 清除该源旧会话（保留本地数据、记住的密码）
   b. 若该源 supportsPasswordLogin && 本地有已存账号+密码：
        i. JS 调 Native silentRelogin(sourceId)（Native 内部读取安全存储密码并登录，密码不返回 JS）
        ii. 若成功：重试 fetchCourses 恰好一次
              - 成功：静默恢复，清理提示状态，继续正常流程
              - 再报 SESSION_EXPIRED：停止本轮自动尝试，标记需重新登录，保留本地数据，只发一次提示
        iii. 若 silentRelogin 失败：
              - INVALID_CREDENTIALS / 验证码需要 / 账号不可用：标记该源需人工处理，停止后续静默重登直到手动登录成功
              - NETWORK / SERVER / TIMEOUT：保留本地数据，标记暂时失败；允许后续用户刷新/下次启动再试（可加退避/冷却，避免高频重试）
   c. 若无密码或源不支持密码登录：标记需重新登录（CACHED_ONLY），保留本地数据，不提示为“密码错误”
4. 若失败为 NETWORK/SERVER/其他：不触碰认证状态；保留本地数据；给可恢复错误反馈
5. 次数/循环保护：单次操作最多 1 次 silentRelogin + 1 次 fetch 重试；AuthCoordinator 串行化每源认证操作；失败状态由 per-source 标记控制，防止多入口并发/循环重复登录
```

启动流程：`bootstrap` 检查会话；会话缺失/明确失效且存在已存密码时，可静默重登后刷新；网络未知时优先展示本地数据并标记离线/待验证，不强制登出。

## 6. 多数据源并存与导入冲突

### 6.1 多数据源并存

- 数据源是可独立登录/管理/导入的集合，不再是“全局唯一 active source”。学期课表默认聚合该学期全部来源课程 + 手动课程。
- UI 展示来源徽标/颜色标识，提供按来源筛选（全部/各源/手动）。
- 默认不跨源自动合并/去重；同一来源内的重复由 Adapter 规范化/reconciliation 处理。
- 每个来源独立凭据、会话、同步/导入状态；一个源失败/未登录不影响其他源与手动课程显示。
- 通知计划基于当前学期聚合后的有效课程（默认所有来源），重叠时按确定规则挑选（见 `DECISIONS_REQUIRED.md` DR-05）。

### 6.2 导入流程（预览 → 解决 → 事务应用）

1. Native Adapter 返回规范化来源快照 DTO：来源元数据、`externalId`、课程字段、meetings、周期时间建议、来源版本/更新时间（如有）。
2. JS 校验 DTO；根据 `(sourceId, semesterId, externalId)` 匹配 `source_links`；无匹配→新增候选。
3. 对每条匹配/新增生成差异：
   - 无本地覆盖且来源字段变化 → `UPDATE`（自动更新有效值/快照）
   - 无本地覆盖且无变化 → `NOOP`
   - 有本地覆盖且来源未变化 → `NOOP`（保留本地）
   - 有本地覆盖且来源变化与本地值不同 → `CONFLICT_FIELD`
   - 来源中消失的绑定：本地无覆盖/无修改 → `REMOVE_CANDIDATE`；本地有覆盖/本地隐藏/修改 → `CONFLICT_SOURCE_REMOVED`
   - 本地隐藏（墓碑）的导入课程：来源仍存在 → 保持隐藏/列为“本地已隐藏”，不自动复活；来源变化可按规则提示恢复或保持隐藏
4. 写入 `import_batches`（preview）与冲突记录；UI 展示新增/更新/无变化/冲突/删除/本地隐藏六类预览。
5. 用户逐项/批量解决冲突；未解决冲突不能覆盖/删除对应本地数据。
6. 应用时单事务：插入/更新课程/meetings、写快照/覆盖/批次状态/冲突 resolution；任何失败整体回滚；批次不可重复应用（幂等）。
7. 手动课程永不参与来源匹配/更新/删除。

字段级规则摘要：手动课程隔离；导入课程字段级覆盖；来源和本地都改同一字段才冲突；来源删除已修改课程不自动删除；未修改的导入课程可随来源删除（需预览确认）；颜色等应用内字段按“应用内默认/本地覆盖优先”规则处理（见数据方案）。

## 7. UI 架构（`endfield-ui`）

页面清单（阶段 6 实现，按此验收）：

| 页面 | 核心内容 |
|---|---|
| 启动/壳 | 载入本地数据、恢复当前学期/周、主题、网络/错误提示；不强制登录才能看本地课表 |
| 课表主页 | 当前学期/周、7 天 × 学期节次数网格、多源/手动课程聚合、来源标记/筛选、今日高亮、周次切换（本地）、当前周/回到本周、课程点击进入详情/编辑入口、日抽屉/详情 |
| 课程编辑页 | 手动新增/编辑/删除；导入课程编辑（生成字段覆盖/隐藏/恢复）；课程基础信息 + 多条 meeting（星期/节次/起止周/单双周）；校验与冲突提示 |
| 学期管理页 | 学期列表、新增/编辑/删除、设为当前、开学日期/总周数/节次时间编辑；删除学期影响提示 |
| 数据源页 | 数据源列表、每源登录状态/账号（脱敏）/启用筛选、独立登录/验证码/退出登录/清除导入数据/登录密钥；不强制单 active |
| 导入预览页 | 向指定学期导入：新增/更新/无变化/冲突/删除候选/冲突项统计与逐项查看；来源信息；应用/取消 |
| 冲突处理页/面板 | 本地值 vs 来源值、字段/课程差异、保留本地/采用来源/删除/批量策略；未解决提示 |
| 登录页 | 按 `LoginUiSpec` 渲染密码/验证码/二维码（如未来支持）；密码显隐、记住密码说明（本地加密）、验证码倒计时/限流、登录诊断、登录密钥 |
| 设置页 | 外观（endfield 明暗/自动）、默认学期/周相关、通知设置/权限、后台保活（若保留）、数据/缓存/诊断导出、关于 |
| 诊断/导出页 | 日志查看/脱敏、导出日志/课程、登录诊断；不泄露密码/Cookie/Token |

交互/平台要求：返回键按层级返回/先关弹层；安全区/状态栏/键盘适配；触摸目标与可读性；长列表/多课程性能；端field-ui token/组件/动效规范；明暗主题；无“只能展示不能操作”的假交互。

## 8. 通知与平台能力

- JS `domain/notification` 根据当前学期、聚合课程、节次时间、用户设置生成**通知计划**（含绝对时间戳的课程时段/展示字段、版本/生成时间/时区/学期 ID；具体结构由阶段 4/8 定稿并测试）。计划只含通知所需的非敏感课程展示信息（标题/地点/教师/时间），不含任何凭据。
- 课程/学期/设置/导入/手动编辑变化后，JS 计算新计划并调用 Native `syncNotificationPlan`；Native 持久化计划并负责：
  - 通知渠道/权限、固定通知更新、当前/下一节切换；
  - AlarmManager/前台服务/开机与应用更新恢复；即使 WebView 被杀/未运行也按已同步计划工作；
  - 计划过期/无课/设置关闭时取消通知与调度；
  - 点击通知打开应用并通知 JS 跳转到真实当前周/当前学期课表。
- 不使用 WebView/JS 定时器作为可靠调度来源。
- 保活/悬浮窗/电池优化/自启动能力通过独立 Native 插件保留待确认范围（DR-04），缺失权限必须降级不崩溃。
- 导出/分享由 JS 生成脱敏内容，Native 写私有缓存并通过 FileProvider 分享；日志/导出不含敏感值。

## 9. 数据架构摘要

- SQLite 表设计见 `DATA_MIGRATION_PLAN.md`：`schema_migrations`、`semesters`、`courses`、`course_meetings`、`source_links`、`course_overrides`、`import_batches`、`import_conflicts`、`settings`。
- 所有 Repository 通过事务写入；导入应用/删除学期等跨表写操作必须原子。
- 无旧数据迁移：新安装直接建最新 Schema；保留未来 3.x 版本迁移框架（版本表/事务/失败恢复）。旧包数据不读取。
- 凭据、密码、Cookie/Token 不进 SQLite/Web 存储；Native 安全存储独立升级/测试。

## 10. 测试与质量策略

| 层级 | 内容 | 要求 |
|---|---|---|
| JS 单测 | 领域模型、周次/日期、布局、合并展示、冲突规则、通知计划、Auth 状态机/静默重登编排 | 阶段 4 必过；旧纯逻辑测试样本迁移为差异对比用例 |
| 数据层测试 | SQLite Schema、Repository、事务回滚、幂等导入、覆盖/隐藏/删除、未来 schema 迁移 | 使用真实 SQLite 引擎或与生产一致的驱动；空/正常/损坏/冲突/重复用例 |
| Bridge/契约测试 | JS 与 Native 请求/响应 schema、错误码、超时/取消、版本兼容 | 阶段 3 骨架即建立 |
| Native 集成测试 | Keystore 安全存储、密码记忆/静默重登、通知计划/闹钟/服务/开机恢复、权限、分享 | 真机/模拟器；不能只用内存 fake |
| 数据源 API 测试 | 按权威接口文档与 Mock 响应测试，真实环境集成测试 | 无真实环境/账号时明确标记未验证；禁止编造接口 |
| UI/E2E | 学期管理、手动课程 CRUD、多源展示/筛选、导入预览/冲突解决、登录/静默重登、通知点击 | 真机/模拟器关键路径；检查空/加载/错误/离线/权限状态 |

验收门禁：每个阶段所有验收项有证据（命令/日志/截图/测试报告）；未运行不写通过；无法验证项列明原因和负责人。

## 11. 关键架构决策记录（ADR 摘要）

| 编号 | 决策 | 理由 |
|---|---|---|
| ADR-01 | 独立新工程、全新包名 `com.foxclass.app`，不迁旧数据/不兼容旧版 | 负责人最新要求；旧数据模型（单源单周 JSON）无法承载新需求 |
| ADR-02 | Web 前端 Vanilla JS + Vite + Capacitor；Kotlin 保留特殊数据源/安全存储/通知/平台能力 | 符合规范目标；两数据源认证/Cookie/SSO/加密复杂，留 Native 降低风险 |
| ADR-03 | 领域/应用/UI 用 JS，SQLite 存业务数据，秘密只存 Native 安全存储 | 分层可测试、数据可关系化、安全边界清晰 |
| ADR-04 | 多源并存但默认不做跨源自动去重 | 负责人确认；避免擅自合并用户数据；来源标记/筛选可见 |
| ADR-05 | 导入按同源外部 ID 匹配 + 字段级覆盖 + 来源快照；预览/冲突解决/事务应用 | 负责人确认默认规则；满足幂等/不误删/可追溯 |
| ADR-06 | 密码登录源 Native 加密记密码；JS 编排静默重登，每请求最多重登一次+取课重试一次 | 用户需求；密码不出 Native；错误分类防循环；短信源不适用 |
| ADR-07 | 通知采用“JS 生成计划 + Native 执行/持久化”，不依赖 WebView/JS 定时器 | 系统级提醒可靠性与规范要求 |
| ADR-08 | 学期间采用本地开学日期+总周数+可配置节次时间；默认 10 节但不硬编码上限 | 支撑离线切周/学期管理与外部来源可能 11 节；实现风险由测试/决策项控制 |
| ADR-09 | 阶段门禁与证据驱动；保留未验证项清单 | 规范执行纪律；避免假完成 |
