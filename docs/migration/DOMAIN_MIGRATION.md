# 领域模型与业务逻辑迁移记录（阶段 4）

> 日期：2026-12-17
> 范围：T4.01–T4.05 纯 JS 领域/应用逻辑与 Node 测试；T4.06 旧行为对照。
> 约束：Domain 不依赖 DOM、Capacitor、SQLite、Android；测试使用合成/脱敏数据；不包含真实账号或真实课表。

## 1. 已实现模块

| 模块 | 文件 | 对应任务 | 说明 |
|---|---|---|---|
| 错误/错误码 | `src/domain/errors.js` | T4.01 | `ErrorCode` 与 `FoxError`（code/retryable/retryAfterMs/details），Bridge/应用错误统一基础 |
| 领域基础模型 | `src/domain/models.js` | T4.01 | Semester（开学周一、总周数、节次时间）、Course/CourseMeeting（周次范围、单双周）、周期时间解析、当前周计算、周日期范围、课程颜色/可覆盖字段常量 |
| 显示与布局 | `src/domain/schedule.js` | T4.02 | 按学期周次展开 occurrence、同源同课程合并（30 分钟间隔规则）、7×N 重叠分列布局、隐藏/无效数据过滤 |
| 导入冲突引擎 | `src/domain/conflict.js` | T4.03 | 同源 externalId 匹配、字段级差异、本地覆盖、双方修改冲突、来源删除候选 vs 本地修改冲突、隐藏墓碑跳过、跨源隔离 |
| 认证协调器 | `src/app/auth-coordinator.js` | T4.04 | 状态机、会话失效后密码源静默重登并重试一次、错误分类、失败停止/暂时失败可重试、手动登录恢复、退出登录清除凭据 |
| 通知计划 | `src/domain/notification-plan.js` | T4.05 | 按学期/聚合课程生成绝对时间通知计划；确定性选择当前/下一节与下次变化时间；不依赖 WebView/JS 定时器执行 |
| 测试 | `tests/domain-models.test.js`、`tests/domain-schedule.test.js`、`tests/domain-conflict.test.js`、`tests/auth-coordinator.test.js`、`tests/domain-notification.test.js` | T4.01–T4.05 | 共 5 个测试文件；与阶段 3 的 3 个测试文件合计通过 Node 测试套件 |

## 2. 与旧版行为对照（差异与理由）

### 2.1 学期/周次/节次时间（新增能力）

- 旧版仅依赖服务器 `realCurrentWeek/maxWeek`，无学期实体；新版 `Semester` 使用 `startDate`（第 1 周周一）、`totalWeeks`、`periodTimes` 本地计算当前周/日期范围。
- 边界：开学前 `status='before'`、超过总周数 `status='after'`，周次分别钳制为 1/总周数；通知计划只取 `inRange` 的周。
- 节次时间支持 `- ~ — –` 分隔符，非法/越界/结束不晚于开始视为 null，保持下标不变；节次数不硬编码为 10，模型存储任意长度数组（默认 UI 仍按 10 节展示，DR-06）。

### 2.2 课程合并与布局

- 旧版 `CourseMerger` 只按 day/title/location/teacher + 连续/重叠（间隔 ≤30 分钟）合并，不区分来源；新版 `mergeDisplayOccurrences` **仅合并同一 `courseId` 且同一 `sourceId`** 的 occurrence，避免跨源/手动同名课程被误合并（D-003/D-006）。
- 30 分钟规则保留：同课程相邻节次且节次时间缺失时按连续处理；存在时间时间隔 0..30 分钟合并，超过 30 分钟不合并；重叠合并。`meetings` 中不同 meeting 的课程仍通过同一 courseId 合并展示。
- 布局算法沿用旧版：按天分组、起始节次/时长排序、相邻/重叠分 cluster、cluster 内贪心区间分列共享 columnCount；span 溢出截断到剩余节次；非法 day/start 过滤；新增按学期/周次/单双周显示过滤、隐藏课程不显示、支持可配置 periodCount。

### 2.3 导入冲突（新增能力）

- 旧版无导入/冲突/手动课程概念，缓存写入直接覆盖；新版按 D-003~D-006 实现：
  - 跨数据源不匹配/不合并；手动课程不在 `planImport` 的输入/输出中，永不被触及。
  - 无本地覆盖且来源变化 → `updates.fieldChanges` 自动更新。
  - 本地覆盖且来源未变 → 保留本地（`noops`）。
  - 来源和本地均修改同一字段且值不同 → `field_changed_both` 冲突；其他未冲突字段仍给出更新候选（`sourceSnapshotAfter=null`，待冲突解决/应用阶段处理）。
  - 来源变化后与本地覆盖值一致 → `clearedOverrides`（可清除覆盖并推进快照）。
  - 来源删除：未修改的生成 `removals`（预览中确认后应用）；有覆盖的生成 `source_removed_local_modified` 冲突，不自动删除；本地隐藏（墓碑）进入 `skippedHidden`，不自动恢复/删除。
- 说明：纯引擎只产出差异计划，不写数据库；应用事务/冲突 resolution 写入与幂等由阶段 5/7 实现和测试。

### 2.4 认证与静默密码重登

- 保留旧版核心原则：网络/服务端错误不误登出、不清数据；仅明确 `SESSION_EXPIRED` 触发恢复；每请求仅尝试一次恢复/重试，不循环。
- 新需求增强：
  - 密码登录源在凭证失效后调用 Native `silentRelogin`（密码只在 Native 安全存储读取），成功后重试取课表一次。
  - 无密码/不支持密码登录源（如企业微信 OAuth/扫码/验证码方式）不调用密码重登；有本地数据时进入 `CACHED_ONLY` 或 `AUTH_REQUIRED`。
  - `AUTH_INVALID_CREDENTIALS`、`AUTH_REQUIRES_VERIFICATION`、`AUTH_REQUIRED` 或重登成功后再次 `SESSION_EXPIRED` → 设置 `silentReloginBlocked`，停止静默重登直到手动登录成功；网络/超时/服务端暂时失败不阻塞后续刷新重试。
  - `loginWithPassword`/`loginWithSmsCode` 成功与 `logout` 清除阻塞标志；`logout` 调用 Native 并 `forgetCredentials=true`（退出登录清除已记住密码，D-013）。
- 差异：旧 `AuthManager` 的自动恢复预算/重置点与 capability 门控较松散；新版显式区分 blocked 状态并只对密码登录源启用，具体 Native 集成在阶段 7/8 验证。

### 2.5 通知计划

- 旧版 `CourseNotificationCalculator` 直接对当前周快照按 `[start,end)` 和排序规则计算当前/下一节；新版将其扩展为“按学期/日期范围/聚合课程生成带绝对时间戳的 Plan items”，再由 `selectNotificationState` 以相同确定性排序（开始时间升序 → 结束时间降序 → 标题 → id）选择当前/下一节。
- 差异：
  - 旧版缺节次时间时忽略非法/缺失时间；新版同样跳过无法解析的节次时间，并按学期节次数量校验课程结束节次未超出范围。
  - 旧版无当前课程时返回次日 00:00；新版在无计划项时按 `timezoneOffsetMinutes` 计算下一个本地零点。
  - 新版计划显式携带 `timezoneOffsetMinutes`（默认 480，中国无夏令时），兼容未来用户时区配置；Native 执行器只消费计划，不依赖 WebView/JS 定时器。
  - 告警时 `nextChangeAt` 供 Native AlarmManager/前台服务使用；阶段 8 将实现 Native 计划持久化/执行。

## 3. 旧测试样本覆盖对照

| 旧测试/规则 | 新测试覆盖 | 状态 |
|---|---|---|
| PeriodTimesTest（解析/分隔符/非法保留/间隔） | `domain-models.test.js` 周期时间解析；`domain-schedule.test.js` 合并间隔 | 已覆盖核心场景 |
| CourseMergerTest（相邻/重叠/午休/不同内容/跨日/三条合并） | `domain-schedule.test.js` 相邻/间隔/跨课程/跨源合并 | 核心行为保留；跨源/不同课程按新规则不合并 |
| ScheduleLayoutCalculatorTest（映射/重叠分列/span 截断/越界丢弃） | `domain-schedule.test.js` 映射/截断/重叠 3 列/无效过滤/可配置 periodCount | 已覆盖并扩展周次/隐藏 |
| ScheduleUiStateTest（周次按钮/刷新状态） | 阶段 6 UI 状态迁移时覆盖 | 待 UI 阶段 |
| CourseNotificationCalculatorTest（当前/下一节/边界/确定性排序） | `domain-notification.test.js` UPCOMING/CURRENT/NONE、重叠确定性 | 核心行为保留；新增计划生成/时区/学期边界 |
| AuthManagerTest（恢复/缓存/预算/切换/登出） | `auth-coordinator.test.js` 静默重登/错误分类/阻塞/网络失败/退出 | 重登逻辑更严格；剩余 bootstrap/UI 状态阶段 5–6 覆盖 |
| AutoTheme/DateLabels/AccountMask/LocationText/ChaoxingKey | 后续 UI/设置或 Native 适配阶段按需迁移 | 未在本阶段迁移（不属于当前任务范围） |

## 4. 尚未完成/后续

- 主题/日期标签/位置拆分/账号脱敏等 UI 工具函数在阶段 6 迁移并测试。
- 通知时区目前默认固定 +480（Asia/Shanghai），是否支持系统时区动态变更在阶段 8 决定/验证。
- `AuthCoordinator.bootstrap` 的完整启动路由/UI 状态在阶段 6 与 Native `SchoolSourcePlugin` 真实集成时补测。
- 导入差异计划到 SQLite 事务应用、冲突 resolution 的应用与幂等测试在阶段 5/7 实现。
- 当前 JS 测试全部通过（见 `PROGRESS.md` 记录）；未运行真实数据源集成测试。
