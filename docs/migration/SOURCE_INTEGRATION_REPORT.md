# 数据源集成验收报告（阶段 7）

> 日期：2026-12-17
> 结论：**T7.01–T7.04 的实现与模拟/真机桥接验证完成；真实账号环境验证未执行**（当前环境没有测试账号环境变量，按 DR-08/D-022 默认跳过，不读取外部文档中的真实原值）。
> 真实环境验证前，阶段 7 门禁只能记为“部分通过/待复验”，不得宣称真实协议集成已通过。

## 1. 实现清单

### 1.1 Native（Kotlin）

| 文件 | 内容 |
|---|---|
| `source/HttpTransport.kt` | 无第三方依赖的 HTTP 传输、统一超时/网络错误映射、表单/JSON 辅助 |
| `source/CookieJar.kt` | 域/路径/Max-Age/Expires Cookie 管理；仅 Native 内存/加密 session；支持序列化恢复；不日志 |
| `source/SourceModels.kt` | 统一 `SourceSnapshot`、`SourceCourse`、`SourceMeeting`、`SchoolSourceAdapter`、`SourceCatalog`、脱敏错误模型 |
| `source/WeekPatterns.kt` | 将出现周集合压缩为 all/odd/even 的 `startWeek..endWeek` 区间 |
| `source/ChaoxingCrypto.kt` | 学习通网页登录公开 AES-CBC 协议变换 |
| `source/CquetCrypto.kt` | 教务登录密码 AES-128-ECB + 双层 Base64 协议变换 |
| `source/ChaoxingSourceAdapter.kt` | 学习通密码/短信验证码登录、Cookie 会话、会话检查、单周/整学期课表聚合、静默重登、退出 |
| `source/CquetSourceAdapter.kt` | 教务 `jwxtwx` 密码/JWT 登录、教学周/节次模式/课表获取、整周合并、静默重登、退出 |
| `bridge/SchoolSourcePlugin.kt` | Bridge 方法：capabilities/login/requestCode/loginWithSmsCode/checkSession/silentRelogin/fetchCourses/hasStoredPassword/clearSession/logout/getLoginDiagnostics |
| `MainActivity.java` | 注册 `SchoolSourcePlugin` |
| `security/NativeCredentialStore.kt`（现有） | 每来源加密凭据/会话命名空间；密码/Cookie/Token 不返回 JS |

### 1.2 Web（Vanilla JS）

| 文件 | 内容 |
|---|---|
| `src/platform/school-source.js` | Bridge 客户端封装、错误码归一化、`fetchCourses` 快照解包、不暴露敏感字段 |
| `src/app/source-service.js` | 基于 `AuthCoordinator` 的数据源服务：能力、登录、验证码、静默重登、退出、快照获取 |
| `src/app/source-import.js` | 快照校验（sourceId/课程形状）与只含非敏感显示字段的 sourceMeta |
| `src/presentation/app.js` | 数据源页（真实能力/状态/脱敏账号/登录/退出/导入）、导入预览页（新增/更新/冲突/删除候选/隐藏/应用/取消）、冲突 resolution、错误提示 |
| `src/data/repository.js` | 新增 `cancelImportBatch`，取消未应用预览批次 |
| `src/main.js` | 注册 `SchoolSourcePlugin`、注入 `SourceService`、暴露调试句柄用于真机 CDP 验收 |
| `capacitor.config.json` | `loggingBehavior: "none"`，避免 Capacitor 调试日志记录插件入参（含密码/验证码风险） |

### 1.3 UI 行为

- 数据源列表完全由 Native `getCapabilities` 返回的 descriptor 驱动，不按 sourceId 硬编码 UI 分支。
- 登录表单按能力渲染：密码登录、记住密码、短信验证码发送/登录（仅支持的数据源显示），账号提示、登录状态、脱敏账号、已记住密码。
- 退出登录二次确认；只清除该源 Native 会话与凭据，不删除已导入课程/手动课程。
- 导入按钮：获取快照 → JS 校验 → `repo.previewImport` 生成预览 → 导入预览页；预览页显示真实计数、冲突本地值/来源值、字段/来源删除类型；逐项或批量 resolution；未解决禁止应用；应用走 Repository 单事务；支持取消。
- 多数据源/手动课程在课表中并存，不自动跨源去重。

## 2. 验证结果

### 2.1 自动化测试

- JS：`node --test` **63/63 通过**（含新增 `school-source`、`source-import`、`source-service`、`import-cancel` 测试；源快照经校验→Repository preview→apply 的 SQLite 集成测试通过）。
- Android JVM：**27 项，0 失败，2 跳过**（`testDebugUnitTest` 汇总；`LiveSourceAdaptersTest` 2 项因未提供真实环境变量按 `Assume` 跳过）。
  - 覆盖：周次压缩 all/odd/even、学习通/教务加解密往返、Cookie 域/路径/过期/序列化、学习通密码/短信/会话/整学期聚合/错误分类/退出、教务密码/JWT 过期/401/整学期映射/错误分类。
- Web 构建：`pnpm build` 成功。
- APK 构建：`assembleDebug` 成功；最新 Debug APK SHA-256：`5dd9e8919a986830898fd3040c270e21a6d0bdc9a7a63e8f3458442d121b7321`。

### 2.2 真机验证（HUAWEI BMH-AN10，Android 12 / API 31，424×892 CSS px）

- `SchoolSourcePlugin` 已注册；`getCapabilities` 返回 `chaoxing`（密码/短信/静默重登/导入）与 `cquet`（密码/静默重登/导入）。
- 数据源页显示真实 Native 能力与状态；打开学习通登录表单后使用空凭据提交，Native 返回 `VALIDATION`，UI 显示“请输入账号和密码”；登录失败后状态更新为“未登录”。
- 无会话调用 `fetchCourses`，Bridge 返回 `SESSION_EXPIRED`；`checkSession` 返回 `ABSENT`；`logout` 返回 `{ok:true}`，凭据状态 `hasPassword=false`。
- 导入预览 UI 使用合成快照 + Repository 预览做真机验证：
  - 摘要：新增 1 / 更新 1 / 冲突 2；
  - 冲突类型覆盖 `field_changed_both`（标题）与 `source_removed_local_modified`（地点）；
  - 未解决时“应用导入”禁用；批量“全部保留本地”后 2 个冲突已解决且按钮可用；
  - 应用后：手动课程保留、本地标题覆盖保留、来源位置更新生效、来源已删除但本地修改的课程保留、新课程加入；导入批次状态 `applied`；
  - 取消导入：批次状态变为 `cancelled`，预览清除，课表不变。
- 真机测试使用合成数据；测试后已清理，应用恢复空课表。仓库扫描未发现测试账号/密码/真实 Cookie/Token。
- 未验证：真实网络登录、真实课表字段、真实验证码挑战、真实服务端限流/异常响应；外部文档中真实 HAR 原值未复制到仓库/测试/日志。

### 2.3 截图

- 数据源登录与错误反馈：`docs/migration/ui/sources-login.png`
- 导入预览与冲突：`docs/migration/ui/import-preview.png`
- 多源课程导入后的课表：`docs/migration/ui/schedule-imported.png`

## 3. 已知限制与未完成项（已记录 Ruling）

1. **学习通图形汉字点选验证码已实现（阶段 7.1）**：依据 ProxyPin 归档前端 SDK 还原 `token/captchaKey/iv/check` 流程；真实网络验证仍未执行。详见第 5 节。
2. **CQUET 企业微信 OAuth 未实现**：DR-01 的主要账号密码/JWT 协议已实现；OAuth 属于文档 06 的附加登录方式，未在阶段 7 范围内。
3. **CQUET `nodesLst` 不含节次时间**：阶段 7.1 已按真实结构改为从课程 `startTime`/`endTIme` 唯一可推导时补充，否则留空并产生 warning。
4. **真实环境验证未执行**：未检测到 `FOXCLASS_CHAOXING_TEST_USER/PASSWORD`、`FOXCLASS_CQUET_TEST_USER/PASSWORD` 环境变量；按 DR-08 默认跳过。两个 Live 测试位于 `LiveSourceAdaptersTest.kt`。
5. **整学期导入请求量**：两个来源的课表接口按周返回，整学期导入会逐周请求（1..maxWeek，最多 30 周并产生 warning）；大型学期可能较慢。
6. **失败测试保留**：无（当前自动化测试 0 失败，2 跳过）。

## 4. 真实环境复验方式（不含凭据值）

在安全环境中设置运行时环境变量后执行：

```bash
# 仅通过环境变量注入，不写入任何文件
export FOXCLASS_CHAOXING_TEST_USER=...
export FOXCLASS_CHAOXING_TEST_PASSWORD=...
export FOXCLASS_CQUET_TEST_USER=...
export FOXCLASS_CQUET_TEST_PASSWORD=...
cd android
./gradlew testDebugUnitTest --tests '*LiveSourceAdaptersTest*'
```

复验通过后应更新本报告与 `EXECUTION_LEDGER.md`，再修改阶段 7 门禁状态。

## 5. 阶段 7.1 更新（2026-12-17，ProxyPin 抓包校正与交互重构）

### 5.1 协议与功能

- 学习通：课表路径修正为 `/curriculum/getMyLessons`；`booleanCode` 改为 `POST`；短信登录 `verCode` 修正为前端同款双重 URL 编码；实现完整图形点选验证码挑战/校验/`validate` 复用。
- 教务：保留账号密码/JWT 主流程；适配 `/getVerifyImg` 图形验证码（`captchaData`/`codeVal`，当前抓包默认关闭）；`classWeek` 支持逗号多段周次；`nodesLst` 按真实结构只读节点名，节次时间仅在课程起止时间可唯一推导时补充。
- Bridge 新增 `requestLoginCaptcha`、`submitLoginCaptcha`；挑战图片/token/codeVal/validate 状态保存在 Native 内存。
- 数据源导入/刷新自动使用 `semesterHint` 与 `week` 创建或更新学期名称/开学周一/总周数/空节次时间；用户不再需要填写接口已返回的学期信息。
- 自动刷新：应用前台启动/回到前台/每 5 分钟检查，可在设置关闭；手动刷新按钮位于课表顶栏；两者均只刷新**当前周**。
- 当前周刷新走 Repository `refreshCurrentWeek`：只更新已有来源课程的可覆盖字段并遵守本地 override，不删除缺席课程、不修改整学期 meetings；新课程或上课时段变化提示需到数据源页完整导入。
- 交互：系统级注意事项改为居中弹窗并在关闭后恢复原焦点；字段缺失/非法在字段原地一次性全部标记（`aria-invalid` + `.field-error`）并聚焦首个错误；前台刷新异常不抢输入焦点。
- 弹窗遮罩点击关闭（面板内点击不关闭）；底栏与顶栏压缩，课表页取消内容滚动并按剩余高度自适应完整显示全部节次。

### 5.2 验证结果

- JS：`node --test` **73/73 通过**（新增表单校验、学期元数据、当前周刷新、验证码转发等测试）。
- Android JVM：**32 项测试，30 通过，2 项 Live 跳过，0 失败**（新增验证码 token 派生、学习通点选验证码流程、教务图片验证码、真实 nodesLst/多段周次测试）。
- `pnpm build`、`assembleDebug` 成功；最新 Debug APK SHA-256：`32e117c31b4a4f73e32abc612053837a65e9de9e7f3d8ffdc22362aca5b4d91d`。
- 真机（HUAWEI BMH-AN10，Android 12，424×892）：
  - 顶栏高度由上次基线约 102px 降至 `33.6px`；底栏由约 68.6px 降至 `33.6px`；内容区 `825.1px`。
  - 10 节与 12 节课表均无内容滚动：`content.scrollHeight === clientHeight`，10 节行高 `61.9px`，12 节行高 `51.6px`，课程块位置/高度按节次比例对齐。
  - 课程表单缺少标题/开始节次/节数/起始周/结束周时一次性显示 5 条字段错误，无弹窗、输入值保留、聚焦首个错误字段。
  - 学习通登录缺账号/密码时一次性显示 2 条字段错误，不丢输入；系统提示弹窗居中（424 视口左右各 20.1px），关闭后焦点恢复到触发按钮。
  - 课程详情点击遮罩可关闭；点击面板不会误关闭。
  - 合成服务验证学习通点选验证码（点击 marker 提交后自动重试发送短信）与教务图片文本验证码（输入后自动重试登录）；表单密码/账号保留在 DOM。
  - 合成快照验证数据源导入会按 API 元数据自动创建学期（名称/开学周一/总周数/节次时间），并预选来源周次。
  - 合成来源验证当前周刷新更新字段且不改变整学期 meetings；设置页自动刷新开关可持久化。
- 真机测试数据已清理，应用停留在空课表。

### 5.3 仍待验证/边界

- 真实账号提供环境变量后的学习通/教务真实登录、真实课表、真实验证码与限流响应仍**未验证**。
- 自动/手动刷新目前仅应用前台运行；应用关闭后的后台刷新仍依赖阶段 8 原生能力。
- 学习通历史学期切换未新增 UI；当前按来源默认当前学期同步。
- 截图：`docs/migration/ui/home-compact.png`。

### 5.4 短信登录崩溃修复（2026-12-18）

- 现象：点击发送验证码时插件线程崩溃，日志为 `NoSuchMethodError: URLEncoder.encode(String, Charset)`；根因是 `HttpTransport.urlEncode` 使用了 Android API 33 才提供的 Charset 重载（当前 minSdk 26、真机 API 31）。
- 修复：改用 `URLEncoder.encode(value, StandardCharsets.UTF_8.name())`；新增 `HttpTransportEncodingTest` 锁定 UTF-8 表单编码结果并检查编译 class 不引用 API 33 重载（修复前失败，修复后通过）；Android Lint 的 `NewApi` 错误已消除。
- 真机：`requestLoginCode` 不再崩溃，返回 `AUTH_REQUIRES_VERIFICATION`；UI 可打开图形验证码弹窗。真实短信接收与验证码登录仍需真实手机号环境复验。
