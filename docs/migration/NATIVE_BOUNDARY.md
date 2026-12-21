# Web / Native 边界规范（阶段 2）

> 状态：阶段 2 设计稿，具体方法名/字段可在阶段 3 骨架与阶段 7 数据源实现时微调，但**职责边界、隐私边界、错误/取消/生命周期原则**需经负责人确认。
> 依据：`ARCHITECTURE_V2.md`、`RISK_REGISTER.md`，以及旧工程可复用 Kotlin 实现（学习通/CQUET 适配、Keystore、通知、保活）。
> 本文件不包含任何真实敏感值。

## 1. 总体原则

1. **Web/JS 负责**：页面与交互、学期/课程等业务规则、状态管理、SQLite Repository/导入预览/冲突处理、通知计划生成、普通远程 API（无特殊认证/加密/Cookie 的数据源）。
2. **Native/Kotlin 负责**：
   - 依赖 Android SDK 的能力（通知/闹钟/前台服务/开机广播、权限、窗口、文件分享、Keystore）。
   - 需要安全隔离的凭据/密码/Cookie/Token 读写与登录重放。
   - 经审计不适合在 WebView 直接执行的认证、Cookie、加密、SSO、HTML 抓取类数据源（当前学习通、学校教务）。
   - SQLite 引擎（若采用原生薄插件；由阶段 3 Spike 决定社区插件或自研）。
3. **秘密不回传**：密码、Cookie、Token、验证码、加密密钥原文不通过 Bridge 返回 JS，不写 JS 日志/错误；登录表单密码只在一次 `loginWithPassword` 调用中传入 Native 后清空引用。
4. **不依赖 WebView 存活**：通知、开机恢复、权限系统交互必须由 Native 独立完成。
5. **版本化、可测试、最小权限**：Bridge 有协议版本/能力清单；每次调用有超时与取消；错误语义稳定；插件方法白名单与输入校验。
6. **不兼容旧包**：新包名 `com.foxclass.app`、新插件 id/action/extra/authority、新安全存储命名空间；不读取旧 `com.xingclass.app` 数据。

## 2. Native 插件清单与职责

| 插件（建议名） | 职责 | 旧实现参考 | 备注 |
|---|---|---|---|
| `SchoolSourcePlugin` | 各数据源登录/验证码/会话检查/登出/取课表/静默密码重登 | `data/datasource/**`、`data/remote/**`、`data/mapper/**`、`security/ChaoxingCrypto.kt` | 内部再按 `sourceId` 分发 Adapter；对 JS 返回规范化来源快照 DTO 与标准错误 |
| `SecureCredentialStore`（内部服务，不直接对 JS 暴露读取接口） | Keystore 加密保存凭据/密码/会话 Cookie/Token；供 `SchoolSourcePlugin` 读写 | `security/KeystoreSecureStorage.kt`、`CredentialStore.kt`、`EncryptedCookieStore.kt` | 可替换实现；按 sourceId 隔离；不落入 SQLite/日志/Bridge |
| `NotificationPlanPlugin` | 接收/持久化 JS 生成的通知计划；权限/渠道；闹钟/前台服务/开机与进程重建恢复；通知点击事件 | `notification/**` 思路，但改为执行计划 | 不执行领域计算；计划版本化；不依赖 WebView |
| `KeepAlivePlugin` | 悬浮窗/电池优化/自启动/系统设置跳转（若确认保留） | `keepalive/**` | 权限缺失降级；范围待 DR-04 |
| `ExportSharePlugin` | 写入私有导出文件、FileProvider 分享/系统选择器、清理临时文件 | `ui/util/ExportSharing.kt`、`Files`/`FileProvider` | 内容由 JS 生成并脱敏；不传凭据 |
| `AppInfoPlugin`（可选合并） | 应用版本、系统版本/权限状态、打开系统外链/设置页等 | `SettingsViewModel`/`BuildConfig` | 最少能力 |
| `DatabasePlugin`/SQLite 绑定 | 若采用自研薄插件：打开/执行/查询/事务；若采用社区 Capacitor SQLite 插件则通过 JS `DatabaseDriver` 适配 | 旧工程无 | **阶段 3 Spike 决定**；对上层只暴露 JS Repository 接口 |

## 3. Bridge 协议通用约定

### 3.1 传输与序列化

- Capacitor Plugin 调用；参数/返回值仅使用 JSON 可序列化对象/数组/原始类型；不使用二进制大对象（导出内容可分段/通过文件写入接口传入文本）。
- 统一返回 envelope（或 Capacitor 错误结构 + 自定义错误码）：

```json
{
  "ok": true,
  "data": { },
  "meta": { "bridgeVersion": 1, "durationMs": 12 }
}
```

失败：

```json
{
  "ok": false,
  "error": {
    "code": "SESSION_EXPIRED",
    "message": "会话已失效",         // 本地化/安全文案，不含原始响应体/密钥/堆栈
    "retryable": true,
    "retryAfterMs": 0,
    "details": { }
  }
}
```

- JS `platform` 适配层统一包装超时/取消/错误归一化；业务层只处理应用错误，不直接依赖 Capacitor 原始异常。

### 3.2 错误码（应用错误 ↔ Bridge 错误映射）

| 错误码 | 含义 | 可重试 | 备注 |
|---|---|---|---|
| `NETWORK` | 连接失败/DNS/超时等网络问题 | 是（用户触发/退避） | 不误登出、不清数据 |
| `TIMEOUT` | Bridge 调用或请求超时 | 是 | 与 `NETWORK` 可分别统计 |
| `AUTH_INVALID_CREDENTIALS` | 账号或密码错误 | 否（需用户修改） | 停止静默重登直到手动登录成功 |
| `AUTH_REQUIRES_VERIFICATION` | 需要验证码/双因子/其他人工验证 | 否/需交互 | 学习通按 DR-02 支持验证码登录；静默重登/自动恢复过程中若触发验证码/双因子则返回此错误并引导用户交互，不得伪称已自动登录 |
| `RATE_LIMITED` | 发送验证码/登录触发频率限制 | 是（按 `retryAfterMs`） | 携带剩余秒数 |
| `LOGIN_HANDSHAKE_FAILED` | 登录成功但目标业务会话/握手失败 | 视情况 | 不含响应体敏感内容 |
| `SESSION_EXPIRED` | 业务接口明确表示会话失效/未认证 | 是（触发静默重登流程） | 只有明确语义才用；网络错误不能映射为此 |
| `AUTH_REQUIRED` | 无可用会话且无法自动恢复 | 否（需登录） | UI 引导重新登录，保留本地数据 |
| `COURSE_FETCH_FAILED` | 来源响应无法解析/缺少必要数据 | 否/视情况 | 保留本地旧数据；诊断记录事件码 |
| `SERVER` | 服务端 HTTP/业务错误 | 是（视情况） | 不含原始 body |
| `VALIDATION` | Bridge 参数/领域校验失败 | 否 | |
| `PERMISSION_DENIED` | Android 权限/系统设置拒绝 | 需用户授权 | 权限缺失不崩溃 |
| `NOT_SUPPORTED` | 数据源/设备不支持 | 否 | 能力协商 |
| `STORAGE` | SQLite/文件/安全存储失败 | 视情况 | 不静默删除用户数据 |
| `CANCELLED` | 调用被取消（超时/用户/生命周期） | 视情况 | |
| `UNKNOWN` | 未分类错误 | 视情况 | 日志只记事件码/异常类名 |

### 3.3 超时、取消与并发

- 每个 Bridge 调用携带 `callId`（JS 生成）可选；Native 侧维护取消令牌；JS 包装层支持 `AbortSignal`/超时，超时后调用 `cancelRequest(callId)`（对网络/长任务）。
- 默认超时（可按操作配置）：登录/取课 30s（连接 15s/读 20s 等可参考旧 OkHttp 配置）；Keystore/小数据 5s；通知计划同步 5s；SQLite 查询由驱动事务控制；长导入批量可分批并显示进度。
- `AuthCoordinator` 按 sourceId 串行化登录/静默重登/刷新；`SchoolSourcePlugin` 对同源会话/cookie 操作加锁；不同源可并行。
- 生命周期：页面/应用切换后台不强制杀死进行中的网络请求（由 Native 超时/取消管理）；WebView 销毁/应用重建后，Native 会话状态可重新查询；通知计划已持久化可独立运行。Bridge 调用回调必须在主线程/约定线程返回，避免内存泄漏。

### 3.4 版本协商

- `getBridgeInfo()` / 每个插件 `getCapabilities()` 返回 `bridgeVersion`、插件版本、支持的 sourceId/能力（如 `supportsPasswordLogin`、`supportsSmsCodeLogin`、`supportsSilentRelogin`、`supportsCourseImport`）。
- JS 在启动时校验最低版本/能力；不支持的调用显示明确错误而非崩溃。协议变更递增版本并保持向后兼容或同步更新 JS。

## 4. `SchoolSourcePlugin` 契约（草案）

统一入参包含 `sourceId` + 操作字段；Native 内部路由到对应 Adapter（禁止 JS 传入任意 URL/请求头）。

| 方法 | 入参（非敏感/敏感标注） | 返回 | 说明 |
|---|---|---|---|
| `getCapabilities` | `{}` | `{sources:[{id,displayName,loginModes,supportsPasswordLogin,supportsSmsCodeLogin,supportsSilentPasswordRelogin,...}]}` | JS 也可持有展示描述；此接口确认 Native 实际支持能力 |
| `loginWithPassword` | `{sourceId, username, password（敏感，仅本次调用）, remember: true}` | `{state:'AUTHENTICATED'}` 或错误 | 成功后 Native 按策略加密保存账号+密码（仅 `remember && supportsPasswordLogin`）；密码不返回/不记录/不出现在错误 |
| `requestLoginCode` | `{sourceId, username}` | `{sent:true, retryAfterSeconds?}` 或错误 `RATE_LIMITED` | 短信/企业微信验证码；验证码不落盘 |
| `loginWithSmsCode` | `{sourceId, username, code（敏感）}` | `{state:'AUTHENTICATED'}` 或错误 | 登录成功后只保存账号提示+会话；不保存验证码/密码 |
| `checkSession` | `{sourceId}` | `{status:'VALID'|'INVALID'|'UNKNOWN'|'ABSENT'}` | 网络/无法判断返回 UNKNOWN，不误判 INVALID |
| `silentRelogin` | `{sourceId}` | `{state:'AUTHENTICATED'}` 或错误 | Native 读取安全存储中的账号+密码并执行密码登录；无密码/不支持返回 `AUTH_REQUIRED`/`NOT_SUPPORTED`；不返回密码 |
| `fetchCourses` | `{sourceId, semesterId?, targetWeek?, date?}`（按来源能力） | `{snapshot: SourceSnapshotDTO}` | 返回规范化来源快照（不含凭据/原始响应体）；会话失效返回 `SESSION_EXPIRED`；**不自行无限重登**，由 JS AuthCoordinator 决定重试 |
| `hasStoredPassword` | `{sourceId}` | `{hasPassword:boolean, loginMethod?, usernameMasked?}` | 供 UI 显示“已记住密码”；不返回密码/完整凭据 |
| `clearSession` | `{sourceId}` | `{ok:true}` | 清除该源会话，保留凭据/密码（用于失效重登前清理） |
| `logout` | `{sourceId, forgetCredentials:true}` | `{ok:true}` | 清除会话并删除该源凭据/密码；若 `forgetCredentials=false` 只清会话（谨慎使用） |
| `getLoginDiagnostics`（可选） | `{sourceId, limit}` | `{events:[{code, level, messageSanitized, timestamp}]}` | 仅脱敏事件；不返回原始响应/账号/验证码/Cookie |

**静默重登编排归属 JS**：`fetchCourses` 收到 `SESSION_EXPIRED` → JS 调 `clearSession`（保留凭据）→ 若 `supportsPasswordLogin && hasStoredPassword` 调 `silentRelogin` → 成功后重试 `fetchCourses` 恰好一次；失败按错误码分类停止/保留本地数据。Native 不自行循环登录，便于 JS 单元测试预算/状态机。

### 4.1 `SourceSnapshotDTO` 字段（阶段 7 以权威接口定稿）

```json
{
  "sourceId": "chaoxing",
  "semesterHint": { "name": "2026-2027-1", "startDate": null, "totalWeeks": null },
  "capturedAt": 1734345600000,
  "week": { "viewed": 12, "current": 12, "max": 20 },
  "lessonTimes": ["08:00-08:45", "..."],
  "courses": [
    {
      "externalId": "stable-source-id-or-fingerprint-v1",
      "title": "课程名",
      "teacher": "教师或null",
      "location": "地点或null",
      "color": "LAVENDER",
      "notes": null,
      "meetings": [
        { "dayOfWeek": 1, "startPeriod": 1, "span": 2,
          "startWeek": 1, "endWeek": 16, "weekParity": "all" }
      ],
      "sourceUpdatedAt": null
    }
  ],
  "warnings": [ { "code": "INVALID_ENTRY_DROPPED", "count": 1 } ]
}
```

- 不需要返回完整原始 JSON/HTML；解析/映射错误由 Native 映射为 `COURSE_FETCH_FAILED`/warnings；无效条目不得静默伪装成功，至少通过 warnings/导入预览反馈。
- 外部 ID：优先真实课程/教学任务 ID；合成指纹需带算法版本并记录；不编造字段。
- 若来源返回多个学期/周次粒度，阶段 7 定义如何聚合到目标 `semesterId`；无法确定时由用户选择目标学期，不自动猜。

## 5. `NotificationPlanPlugin` 契约（草案）

```json
{
  "planVersion": 1,
  "semesterId": "sem-uuid",
  "timezone": "Asia/Shanghai",
  "generatedAt": 1734345600000,
  "syncVersion": 7,
  "items": [
    {
      "id": "occurrence-key",
      "title": "课程名",
      "location": "地点或null",
      "teacher": "教师或null",
      "startAt": 1734349200000,
      "endAt": 1734349800000,
      "sourceId": "chaoxing",
      "colorKey": "LAVENDER"
    }
  ]
}
```

- 方法：`syncPlan(plan)`（持久化并重新调度）、`clearPlan()`、`getPermissionStatus({notificationsEnabled})`、`requestPermission()`、`openNotificationSettings()`、`getPendingNavigation()`/事件 `notificationOpened`（返回目标学期/日期/回到当前周）。
- Native 负责：计划校验/版本/持久化（应用私有，不含凭据）、按当前时间展示“正在上课/下一节课”、固定通知 ID/渠道、闹钟/前台服务/开机与 `MY_PACKAGE_REPLACED` 恢复、权限/设置关闭时取消、服务/闹钟失败降级、点击启动/唤醒应用并通知 JS。
- 计划生成规则（JS Domain）在阶段 4 定稿：按当前学期与所有可见来源/手动课程聚合；教师/地点/标题；跨节/重叠/跨周边界；时区。计划可由 JS 在课程/学期/设置/导入变化时同步；周期过期（超过计划覆盖日期）后 Native 不显示错误课程并可通知 JS 下次启动重算。具体保留未来周次覆盖范围在阶段 4/8 决定并测试。
- 不允许在通知计划中写入密码/Cookie/Token/账号。

## 6. 其他插件契约要点

### 6.1 `KeepAlivePlugin`（若保留）

- `getStatus()` → `{overlayGranted, batteryOptimizationIgnored, notificationsEnabled}`；`setEnabled(bool)`；`requestOverlayPermission()`；`requestBatteryOptimizationExemption()`；`openAutostartSettings()`；`openNotificationSettings()`。
- 权限拒绝/撤销不影响核心课表；不承诺永久保活；商店政策/Android 版本限制记录在最终报告。范围待 DR-04。

### 6.2 `ExportSharePlugin`

- `shareTextFile({fileName, mimeType, content, title?})`：Native 写 `cacheDir/exports/`（新包名前缀）并 FileProvider 临时授权分享；返回 `{shared:boolean}`；校验文件名非法路径/目录穿越；不记录内容。
- `cleanupExports` 可按约定保留 24h 策略；导出内容由 JS 生成并脱敏；不包含凭据/密码/Cookie/Token。

### 6.3 SQLite 引擎选择

- 优先级：阶段 3 先验证成熟的 Capacitor SQLite 插件（维护状态、许可证、事务/批量/索引、arm64-v8a、Android target 35、Web 开发模式/测试能力）。若兼容性或测试能力不达要求，采用自研薄 Native SQLite 插件（仅暴露参数化 SQL/事务/批处理/迁移基础能力，业务规则仍在 JS Repository）。
- 两种方案都需在 JS 层封装 `DatabaseDriver`，使领域/Repository 测试可替换/使用相同 SQLite 语义；SQL 参数化，禁止拼接用户输入；数据库置于应用私有目录，备份关闭；不存放敏感凭据。

## 7. 安全与隐私边界

- Bridge 插件方法固定白名单，不提供任意 URL/文件路径/请求头/凭据读取接口；`sourceId` 只接受已注册值；字段大小/格式校验。
- Native 数据源只访问固定 HTTPS 端点；沿用 `usesCleartextTraffic=false`；证书校验使用系统默认，不实现不安全信任；不把账号/密码/Cookie/Token/原始响应写入日志。
- JS 不落盘密码/Cookie/Token/验证码；登录成功后清除密码表单内存引用；导出/日志/错误对象不包含敏感字段。
- WebView 只加载应用打包的本地资源（Vite 构建产物），不加载远程页面/脚本；建议 CSP、禁用不必要权限；外链通过系统浏览器打开且 URL 白名单/校验。
- Native 安全存储独立封装，允许后续替换维护中的 security-crypto；失败 fail-closed，绝不回退明文；退出登录删除该源凭据。
- 通知计划/导出文件/日志虽是应用私有明文，但均不含凭据；文件分享通过 FileProvider 临时授权。
- 全链路日志使用固定事件码/脱敏摘要；诊断导出由用户主动触发。

## 8. 阶段 3 骨架验收（Bridge 最小验证）

1. 新 Android 工程 `com.foxclass.app` 可构建 Debug APK 并安装启动，Capacitor Web 资源可加载。
2. `getBridgeInfo`/最小 Ping 插件可被 JS 调用并正确返回成功/错误。
3. 最小安全存储 Smoke：写入测试值（非真实账号）可读/重启保持，日志/JS 不泄露原文。
4. 最小 SQLite Smoke：建表/事务/查询/回滚通过（按阶段 3 选型）。
5. 环境差异（浏览器开发模式 vs Android 容器）有明确适配/降级说明，不把浏览器模式未验证能力伪装为真机通过。
6. 原旧工程不被修改；新仓库无 `xingclass` 包名/旧 key/旧迁移代码。
