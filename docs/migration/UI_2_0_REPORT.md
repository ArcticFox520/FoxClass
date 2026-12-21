# FoxClass UI 2.0 与问题修复报告

> 日期：2026-12-17
> 范围：UI/UX 2.0（设置页、数据源页、底部导航、动效、暗色主题、组件规范）+ 通知、切换应用丢周、页面过渡、导入预览弹窗四项修复。
> 业务边界：未改数据库 schema、未改登录认证协议、未改 Keystore/FileProvider/通知计划契约、未引入新依赖。

## 1. 设计系统

### 视觉 Token
在 `src/styles/app.css` 覆盖统一浅色/深色 token：

- 浅色：背景 `#F2F2F0`、表面 `#FFFFFF`、主文字 `#171717`、次级文字 `#555555`、辅助文字 `#777777`（通过既有 `--ef-ink-2`/层级表达）、强调 `#FFFA00`、次级背景 `#E5E5E2`、分割线 `#D8D8D5`。
- 深色：背景 `#141414`、表面 `#1F1F1F`、主文字 `#F0F0F0`、次级 `#ABABAB`、分割线 `#343434`、强调仍为 `#FFFA00`；输入框、按钮、状态标签、弹窗、底栏、数据源卡片均使用 token，不简单反色。
- 单一强调色只用于主要操作、当前选中、需要关注的状态；危险操作仍仅用文字/确认表达。

### 组件与排版
- 新增通用类：`.fc-section-label`、`.fc-panel`、`.fc-badge`（disconnected/connected/authenticating/expired/syncing/success/error）、`.fc-source-card`、`.fc-status-row`、`.fc-metric`（数字仪表盘）、`.fc-native-list`、`.fc-kv-list`、`.fc-method-tabs`、`.fc-text-btn`。
- 保留 `ef-btn` 切角按钮、`ef-switch` 方形开关、`ef-seg` 三段主题切换，统一切角、按压/擦入与 120–180ms 机械动效。
- 页面标题 24sp 左右（`clamp` 兼容小屏），英文眉标 Saira 宽体大写、中文粗体；正文使用中文黑体。
- 间距使用 4/8/12/16/24/32 系列 token，模块通过细线与面板分区，避免重复页面/模块标题。

### 底部导航
- 保留 SCHEDULE/TERMS/SOURCES/CONFIG 四项、英文在上中文在下、当前项黄色切角块。
- 视觉高度保持约 34px；每个 `<a>` 通过 48px 命中区 + 内部 `.tab-face` 实现 **≥48dp 触控区域**，命中区向上透明扩展，不增加底栏视觉高度；保留底部安全区控制。
- 截图：`docs/migration/ui/ui2-settings.png`、`ui2-settings-dark.png`。

## 2. 四项问题修复

### 2.1 通知栏课程提醒
- 修复关键逻辑错误：`NotificationRuntime` 在当天没有当前/下一节课时原先直接取消闹钟，导致次日不恢复；现在 `NONE` 时取消通知、保留下一本地午夜闹钟并安排 `JobScheduler` 持久化备份任务。
- 新增 `NotificationJobService`（`JobScheduler` persisted）作为进程死亡/重启后的补充唤醒；保留原有非精确 `AlarmManager`、前台服务与开机 receiver。
- JS 通知计划覆盖窗口由 14 天扩展到 60 天（或学期结束），最多保留 1900 条；设置页显示 Native 运行时状态（计划条数、当前/下一节、下一次变化时间）。
- 开启通知时若系统权限未开启会自动请求；仍拒绝时提供系统通知设置入口和明确提示，不伪造成功。
- 真机验证：合成当前课程出现固定 ID `22595` 通知；切到无当前/下一节时段后通知清除，`dumpsys alarm` 出现下一午夜时间，`dumpsys jobscheduler` 出现 `NotificationJobService`；重新开启/调整课程可恢复。
- 遗留：Huawei 真机 `adb reboot`/`MY_PACKAGE_REPLACED` 下系统未触发本应用 BootReceiver（OEM/系统日志拦截），重启恢复仍需在关闭自启动限制的设备或 AOSP 复验。

### 2.2 切换应用触发刷新与丢失周数
- 移除 `visibilitychange` 中的自动刷新触发；仅保留前台 5 分钟定时器、启动时一次检查和手动刷新。设置页文案同步更新。
- 自动/轻刷新不再通过 `semesterHint` 改已有学期的开学日期/总周数（仅完整导入可自动填充/更新），避免刷新改变当前周计算。
- 新增 `viewWeekBySemester` 设置持久化：切换周时保存当前学期周次；启动时恢复；切换软件或重启后保持用户选择周。
- 验证：选择第 12 周后触发 `visibilitychange`，`fetchSnapshot` 调用 0 次、周次仍为 12；force-stop 重启后仍恢复为第 12 周。

### 2.3 页面过渡
- `render()` 仅在路由变化时给 `.screen` 添加 `.screen-enter`，执行 170ms 透明度+轻微位移入场；同路由重渲染保留原内容滚动位置。
- 对话框入场 150ms；登录面板展开 170ms；按钮/开关/分段/底栏状态 120–180ms；`prefers-reduced-motion: reduce` 下全部关闭。

### 2.4 导入预览改为弹窗
- 移除 `import-preview` 独立页面的主导航路径；`startImportPreview` 成功后在数据源页打开 `dialog.ef-dialog.import-dialog`（通过 `renderDialog`）。
- 保留摘要、冲突、逐项/批量 resolution、新增/更新/删除候选/隐藏/清除覆盖列表；应用/取消会替换当前历史项，不在背后留空白页。
- 点击遮罩/Esc/关闭会取消未应用批次并清理预览；真机验证：路由保持 `sources`、弹窗 `import-dialog`、遮罩关闭后批次 `cancelled`；应用后回到 `schedule` 且课程写入。

## 3. 设置页改造

- 模块顺序：`// APPEARANCE`、`// SYNC`、`// NOTIFICATIONS`、`// BACKGROUND`、`// EXPORT`、`// DATA`、`// NATIVE`、`// ABOUT`，页面主标题只出现一次。
- 外观：保留三段主题，选中项黑底 + 黄色底边，切换即时生效并真实改变 `data-theme`（深浅 token 已验证）。
- 同步：开关对齐；显示自动刷新/同步中/同步失败状态、最近同步时间；提供“立即刷新当前周”；发现待完整导入变化时明确提示。
- 通知：显示通知开关、系统权限状态、通知计划状态/下一次提醒；权限未开启提供请求与系统设置入口。
- 后台：悬浮窗、电池优化、自启动拆分为独立状态行与对应操作；保活缺权限时列出缺失项；明确无法保证永久保活。
- 导出：常用“导出课程数据”为主操作（go），“导出诊断信息”为次级；保留隐私说明与 toast 反馈。
- 数据：数字仪表盘 3 个计数 + 当前学期宽卡，数据来自真实 Repository 状态。
- Native/About：能力清单与键值信息（FoxClass、3.0.0、com.foxclass.app、SQLite schema v1）。

## 4. 数据源页改造

- 卡片结构统一：英文 ID + 状态徽标；中文名称 + 说明；能力/脱敏账号/记住密码元数据；底部操作区。
- 状态映射：`DISCONNECTED`、`CONNECTED`、`AUTHENTICATING`、`AUTH_EXPIRED`、`SYNCING`、`SUCCESS`、`ERROR`，徽标同时显示文字而非只靠颜色；状态来自真实 `sourceStatus`/`sourceBusy`/`sourceFeedback`。
- 未登录默认不显示完整表单；点击登录后展开；密码/短信改为 tab 切换，仅显示当前方式面板，共享账号输入；短信验证码倒计时与按钮文案保留。
- 登录中按钮禁用并显示“登录中/验证中/发送中”，状态徽标切到正在认证；成功短暂显示“操作成功”后回到已连接，失败显示错误徽标与提示并保留输入；验证码挑战弹窗与表单值保留。
- 已登录操作顺序：导入到当前学期为主操作（黄色），重新登录/退出登录为次级；退出仍二次确认且不删除本地课程。
- 真实认证、Keystore 保存、验证码、静默重登、导入逻辑均沿用原有 Bridge/Service，没有新增或伪造接口。

## 5. 验证结果

- JS：`node --test` **76/76 通过**。
- Android JVM：**38 项测试，36 通过，2 项 Live 跳过，0 失败**（新增 2 项 URL 编码/API 兼容测试）。
- `pnpm build`、`cap sync android`、`assembleDebug` 成功。
- 最新 Debug APK SHA-256：`462531e152b1d273441e61cfff21960ffb1bd0c3bfd59753dec29e0c8f5e2bb4`。
- 真机（HUAWEI BMH-AN10，Android 12，424×892）：
  - 设置页 8 个模块标签、真实统计仪表盘、通知计划状态显示正常；浅/深主题 token 切换 `#141414/#1f1f1f/#f0f0f0` 正确。
  - 数据源卡片状态显示“未连接/需要重新登录”随真实状态变化；登录表单默认折叠，密码/短信切换只显示当前面板；空输入一次性标记，聚焦首个错误字段；登录中/成功/折叠状态通过合成服务验证。
  - 底部栏视觉高约 33.6px，每个 tab 命中区高 48px，选中黄色切角块。
  - 路由切换 `.screen-enter` 生效；课表 10/12 节仍无内容滚动。
  - 通知当前课程显示、NONE 后清除并安排下一午夜闹钟+JobScheduler、通知计划状态读取通过。
  - 导入预览在数据源页内弹窗打开、遮罩取消批次、应用后写入课程。
  - 测试数据已清理；应用重启后空课表、无残留通知、无崩溃日志。

## 6. 未解决/已知限制

- 真实学习通/教务账号登录、短信验证码发送、静默重登全链路仍未在真实环境复验（无运行时环境变量）。
- Huawei 真机系统重启/包替换 `BOOT_COMPLETED` 恢复未通过（系统未启动本应用 receiver）；JobScheduler persisted 已作为补充，但仍需在非 OEM 限制设备复验。
- 通知依赖学期节次时间；若节次时间为空，通知计划为 0 条，设置页会明确提示。
- 通知为非精确调度；前台服务使用 `specialUse`，发布前需确认商店政策。
- 登录密钥配置与完整诊断日志查看仍未实现（T6.07 剩余项）。
- 底栏 48dp 命中区通过向上透明扩展实现，可能与内容底部 19px 重叠；视觉高度保持约 34px。

## 7. 后续修复（2026-12-18）

### 7.1 短信登录失败

- 真机日志定位根因：`java.lang.NoSuchMethodError: No static method encode(Ljava/lang/String;Ljava/nio/charset/Charset;)Ljava/lang/String; in class Ljava/net/URLEncoder`。
- 根因：`HttpTransport.kt` 的 `urlEncode` 使用 `URLEncoder.encode(String, Charset)`，该重载要求 Android API 33（或 core library desugaring）；真机为 Android 12（API 31），调用发送验证码时在 `queryEncode` 处崩溃，Capacitor 插件线程抛出 Fatal Exception。该问题同时影响所有复用 `formEncode/queryEncode` 的数据源请求。
- Android Lint 在修复前明确报告：`HttpTransport.kt:79: Error: Call requires API level 33 ... java.net.URLEncoder#encode [NewApi]`。
- 修复：改用 Android API 1+ 的 `URLEncoder.encode(value, StandardCharsets.UTF_8.name())`；并新增 `HttpTransportEncodingTest`，通过检查编译后 class 常量池确保不引用 API 33 的 `(String, Charset)` 重载（修复前该测试失败，修复后通过）。
- 真机验证：调用 `requestLoginCode` 不再崩溃，返回 `AUTH_REQUIRES_VERIFICATION`；在数据源页点击“发送验证码”可正常打开图形验证码弹窗，进程保持运行、无 `NoSuchMethodError`/FATAL。真实短信接收与验证码登录仍需真实手机号环境复验。
- `lintDebug` 中 `HttpTransport.kt` 的 `NewApi` 错误已消除；仍存在既有 `CourseNotificationManager.show` 的 `MissingPermission` 静态检查错误（调用前已检查 `areNotificationsEnabled()` 且 `notify` 包裹在 `runCatching` 中），未在本次短信修复范围内改动。

### 7.2 移除提示性文案

- 删除设置页/数据源页及学期编辑页中用户指出的静态说明：导出隐私说明、Keystore/会话说明、自动刷新说明、主题自动模式说明、通知/保活功能说明、数据源描述、能力标签（“密码登录 / …”）、记住密码说明、学期与课程编辑辅助说明等。
- 保留功能性文案：权限/同步/通知状态、错误与警告、空态、删除/退出/隐藏确认，以及 Native 能力清单和 About 技术信息。
- 截图已更新：`ui2-settings.png`、`ui2-settings-dark.png`、`ui2-sources.png`。
