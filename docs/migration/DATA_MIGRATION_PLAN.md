# 数据与导入冲突方案（阶段 2）

> 说明：本文件名沿用规范；由于 FoxClass 3.0 为全新应用并已确认**不迁移 XingClass 旧数据**，本文件中的“迁移”仅指新应用的 SQLite 初始化、3.x 后续版本 Schema 迁移、以及外部数据源课程导入/冲突更新，不包含旧版 JSON/SharedPreferences/Keystore 数据迁移。
> 旧数据审计见 `DATA_AUDIT.md`；敏感凭据/密码/Cookie/Token **不进入**本方案数据库，仍由 Native 安全存储独立管理。

## 1. 数据边界与核心原则

1. **SQLite 是唯一结构化业务数据存储**：学期、课程、安排、来源绑定/快照、字段覆盖、导入批次/冲突、设置、数据库版本。
2. **全新数据目录**：包名 `com.foxclass.app`，不读取旧包任何数据；不导入旧版 JSON 缓存/导出/日志/凭据。
3. **事务一致性**：所有跨表写入（手动编辑、导入应用、删除学期、切换当前学期）在单个 SQLite 事务中完成；失败整体回滚，不留下半更新状态。
4. **不静默丢数据**：导入的无效条目、来源删除、冲突、隐藏课程必须显式记录/展示；不照搬旧版“静默过滤/删除损坏缓存”策略。
5. **敏感数据隔离**：密码、Cookie、Token、验证码只存/经过 Native 安全存储与 Native 内存；不写入 SQLite、Web Storage、日志、导出、Bridge 响应。
6. **幂等与可追溯**：每批导入有 `import_batches` 记录；重复导入/重复应用不产生重复课程；来源更新基于同源稳定外部 ID 与最近来源快照。
7. **手动数据最高保护**：手动课程永不被导入更新/删除；来源删除已修改的导入课程不自动删除，由用户决定。

## 2. SQLite Schema v1（设计草案）

> SQL 为设计表达，最终类型/约束/索引在阶段 5 实现并测试。时间戳统一 epoch 毫秒整数；日期使用 ISO `YYYY-MM-DD`；ID 使用应用生成 UUID/ULID 字符串。节次/周次校验在应用层与约束共同保证；节次数量不硬编码为 10（默认 10，可按学期配置，支持更大值）。

### 2.1 `schema_migrations`

```sql
CREATE TABLE schema_migrations (
  version INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  applied_at INTEGER NOT NULL
);
```

- 启动时读取当前版本并在事务中按顺序执行未应用迁移；失败回滚并保留旧版本；应用启动时若数据库损坏/版本不支持，提供明确错误与恢复入口（导出/重建/联系支持），不静默删除。

### 2.2 `semesters`

```sql
CREATE TABLE semesters (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  start_date TEXT NOT NULL,              -- 第 1 周周一，YYYY-MM-DD
  total_weeks INTEGER NOT NULL CHECK(total_weeks >= 1),
  period_times_json TEXT NOT NULL,       -- JSON 数组，如 ["08:00-08:45", ...]；可含空字符串
  is_current INTEGER NOT NULL DEFAULT 0 CHECK(is_current IN (0,1)),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX idx_semesters_one_current ON semesters(is_current) WHERE is_current = 1;
```

规则：
- 仅一个当前学期（部分唯一索引 + 应用事务保证）；切换当前学期需在同一事务清除旧值并设置新值。
- 周次由 `start_date` + `total_weeks` 计算；课表按学期节次时间渲染。
- 导入来源建议的节次时间只作为预览建议，不自动覆盖用户已编辑的 `period_times_json`。

### 2.3 `courses`

```sql
CREATE TABLE courses (
  id TEXT PRIMARY KEY,
  semester_id TEXT NOT NULL REFERENCES semesters(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  teacher TEXT,
  location TEXT,
  color_key TEXT NOT NULL,
  notes TEXT,
  origin TEXT NOT NULL CHECK(origin IN ('manual','imported')),
  local_status TEXT NOT NULL DEFAULT 'visible' CHECK(local_status IN ('visible','hidden')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX idx_courses_semester ON courses(semester_id);
CREATE INDEX idx_courses_origin ON courses(origin);
```

- `courses` 保存**当前有效值**（手动课程=用户值；导入课程=来源快照字段 + 覆盖后的有效值）。
- `origin=manual` 课程没有 `source_links`；删除为物理删除或学期删除级联（用户确认）。
- `origin=imported` 且 `local_status=hidden` 表示本地隐藏（墓碑），不显示但保留来源绑定，重复导入不会自动恢复；用户可在数据源/课程管理中恢复。

### 2.4 `course_meetings`

```sql
CREATE TABLE course_meetings (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  day_of_week INTEGER NOT NULL CHECK(day_of_week BETWEEN 1 AND 7), -- 1=周一 ... 7=周日
  start_period INTEGER NOT NULL CHECK(start_period >= 1),
  span INTEGER NOT NULL CHECK(span >= 1),
  start_week INTEGER NOT NULL CHECK(start_week >= 1),
  end_week INTEGER NOT NULL CHECK(end_week >= start_week),
  week_parity TEXT NOT NULL DEFAULT 'all' CHECK(week_parity IN ('all','odd','even'))
);
CREATE INDEX idx_meetings_course ON course_meetings(course_id);
```

- 一门课可有多条 meeting（不同星期/节次/周次范围/单双周）。
- 若来源提供显式周次集合而非连续范围/单双周，DTO 层需规范化为支持的范围集合（可增加 `week_pattern_json`/子表；阶段 7 按权威接口确认，不丢信息）。

### 2.5 `source_links`

```sql
CREATE TABLE source_links (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  source_id TEXT NOT NULL,
  external_id TEXT NOT NULL,
  semester_id TEXT NOT NULL REFERENCES semesters(id) ON DELETE CASCADE,
  source_snapshot_json TEXT NOT NULL,    -- 最近已应用的规范化来源快照（字段+meetings）
  source_status TEXT NOT NULL DEFAULT 'active' CHECK(source_status IN ('active','removed')),
  local_status TEXT NOT NULL DEFAULT 'visible' CHECK(local_status IN ('visible','hidden')),
  last_import_batch_id TEXT REFERENCES import_batches(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE(source_id, semester_id, external_id)
);
CREATE INDEX idx_source_links_course ON source_links(course_id);
CREATE INDEX idx_source_links_semester ON source_links(semester_id);
```

- 同源同学期用 `(source_id, semester_id, external_id)` 唯一匹配；跨源不自动匹配/去重。
- `source_snapshot_json` 是下一次判断来源是否变化的基线；与 `courses` 有效值、`course_overrides` 共同决定冲突。
- 导入课程删除：设置 `local_status=hidden`（课程仍在库但视图过滤）；来源消失并用户确认删除时可将 `source_status=removed`/删除课程及关联。具体删除动作在事务中完成并记录批次。

### 2.6 `course_overrides`

```sql
CREATE TABLE course_overrides (
  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  field_key TEXT NOT NULL CHECK(field_key IN ('title','teacher','location','color_key','notes','meetings')),
  value_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY(course_id, field_key)
);
```

- 字段级覆盖；`meetings` 作为**整组安排**的覆盖单元（用户修改导入课程的任一 meeting 时写入完整 meetings 覆盖；来源修改 schedule 会与本地覆盖比较后产生冲突/保留本地）。如阶段 7 需要更细粒度，可升级 Schema 并迁移覆盖键，但不改变冲突原则。
- `color_key`：导入课程可使用来源/应用默认色；用户改色则写入覆盖；来源变化不强行覆盖用户颜色。
- 只有 `origin=imported` 的课程允许来源更新；手动课程不使用覆盖表。

### 2.7 `import_batches` / `import_conflicts`

```sql
CREATE TABLE import_batches (
  id TEXT PRIMARY KEY,
  source_id TEXT NOT NULL,
  semester_id TEXT NOT NULL REFERENCES semesters(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK(status IN ('previewed','applied','cancelled','failed')),
  preview_json TEXT NOT NULL,            -- 预览快照/摘要（不含敏感凭据）
  source_meta_json TEXT,                 -- 来源/周次/上课节次建议/抓取时间等非敏感元数据
  created_at INTEGER NOT NULL,
  applied_at INTEGER
);
CREATE INDEX idx_import_batches_source_semester ON import_batches(source_id, semester_id, created_at);

CREATE TABLE import_conflicts (
  id TEXT PRIMARY KEY,
  batch_id TEXT NOT NULL REFERENCES import_batches(id) ON DELETE CASCADE,
  course_id TEXT REFERENCES courses(id) ON DELETE SET NULL,
  source_link_id TEXT REFERENCES source_links(id) ON DELETE SET NULL,
  conflict_type TEXT NOT NULL CHECK(conflict_type IN ('field_changed_both','source_removed_local_modified')),
  field_key TEXT,                        -- 字段冲突时必填；删除冲突可空
  local_value_json TEXT NOT NULL,
  incoming_value_json TEXT,             -- 来源删除时为空
  resolution TEXT CHECK(resolution IN ('keep_local','accept_source','remove_course','restore_course')),
  resolved_at INTEGER
);
CREATE INDEX idx_import_conflicts_batch ON import_conflicts(batch_id);
```

### 2.8 `settings`

```sql
CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
```

- 存非敏感设置：主题模式/通知开关/保活开关/Chaoxing 公开登录密钥（默认常量，可编辑）/UI 偏好/当前查看学期等。密码/Cookie/Token 不放此表。

## 3. 导入与冲突规则（字段级）

### 3.1 来源快照规范化 DTO（仅 Native → JS 的非敏感数据）

最少包含：`sourceId`、`semesterHint`（如来源可识别学期）、`capturedAt`、`week`/`realCurrentWeek`/`maxWeek`（若来源提供）、`lessonTimes` 建议、`courses[]`：`externalId`、`title`、`teacher?`、`location?`、`meetings[]`（day/start/span/weeks）、可选 `color`/`sourceVersion`/`sourceUpdatedAt`、无效项/警告（脱敏）。不包含 Cookie/Token/账号/密码/原始响应体。

### 3.2 匹配与差异

对导入来源的每条课程：

1. 用 `(source_id, semester_id, external_id)` 查 `source_links`；无则候选 `ADD`；存在则比较：
   - `incoming` = 本次来源规范化值
   - `base` = `source_snapshot_json`
   - `localOverride` = `course_overrides`（可能为空）
2. 对每个字段 `f`（`title/teacher/location/color_key/notes/meetings`）：
   - `incoming[f] == base[f]`：来源未变。有本地覆盖则保持本地（`NOOP`）；无则 `NOOP`。
   - `incoming[f] != base[f]`：
     - 无本地覆盖：计划更新有效值为 incoming，并更新快照（`UPDATE`）。
     - 有本地覆盖：若 `incoming[f] == override[f]`，视为已一致（可清理/保留覆盖，`NOOP`）；否则 `CONFLICT_FIELD`（本地值 vs 来源值）。
   - 来源字段缺失/空与本地覆盖的关系按字段语义处理：null 与值变化属于变化；空值不自动视为“删除”除非来源语义明确。
3. 来源中不再出现的现有 `source_links`：
   - 课程被本地隐藏：保持隐藏/提示，不自动恢复或删除。
   - `origin=imported` 且无本地覆盖/无本地修改：生成 `REMOVE_CANDIDATE`，预览中须用户确认后才删除/标记 removed。
   - 有本地覆盖（包括 `meetings` 覆盖、字段修改）或本地隐藏前有修改：生成 `CONFLICT_SOURCE_REMOVED`；默认不删除，用户选择 `keep_local` 或 `remove_course`。
4. 手动课程（无 source_link）完全不参与上述匹配。
5. 新增课程若与手动课程字段相同也不自动合并（跨源/手动不自动去重）；UI 可见来源/重复提示由用户判断。

### 3.3 冲突解决与批次应用

- 预览阶段：`ImportBatch(previewed)` + `import_conflicts` 记录所有冲突（未解决 `resolution=NULL`）。预览不得修改有效课程表。
- 解决阶段：用户逐项或批量填 `resolution`：
  - `keep_local`：保留本地覆盖/有效值；更新来源快照为本次来源值（以记录“已看过该来源变化”），仍保留本地覆盖；若来源删除冲突选择保留本地，将来源绑定设为 `removed`/保留课程为本地数据（不再算该源导入课程，或按数据策略保留 source_link removed；推荐把课程转为本地保留状态并断开来源后续匹配，避免后续重复冲突——具体在阶段 5 固化并测试）。
  - `accept_source`：移除对应字段覆盖并更新有效值为 incoming；更新来源快照。
  - `remove_course`：删除/隐藏对应导入课程及来源绑定（保留历史批次记录）；手动课程不可被此操作选中。
  - `restore_course`（如隐藏课程恢复）：按来源快照恢复可见。
- 应用阶段：单个 SQLite 事务内校验批次仍为 `previewed`、所有冲突已解决、重新读取当前数据无并发修改冲突（乐观校验 snapshot/hash）；写入课程/meetings/覆盖/快照/批次状态；失败回滚，批次 `failed`。已 `applied` 的批次再次应用返回幂等错误/无操作。
- 事务/幂等测试场景：重复导入无变化、仅来源更新、仅本地修改、双方修改冲突、来源删除未修改/已修改、隐藏课程不复活、批次重复应用、应用中途失败回滚、手动课程不受影响。

## 4. 数据生命周期与清理语义

| 操作 | 语义 |
|---|---|
| 学期切换（当前学期） | 事务更新 `is_current`；课表视图与通知计划切换；不删除其他学期课程 |
| 删除学期 | 二次确认并展示将删除的课程/来源绑定/批次数量；事务级联删除该学期数据；手动课程也属于该学期，删除即删除（需明确提示）；当前学期不可无替代地直接删除或自动切换提示 |
| 退出登录某数据源 | 清该源 Native 会话与记忆密码/凭据；**不删除**已导入课程/学期/手动课程；该源状态变为未登录 |
| 清除某数据源导入数据 | 明确操作，仅删除该 `source_id` 在当前/选定学期的来源绑定与其专属导入课程（若课程还被其他来源绑定则按无跨源合并的前提不会发生）；手动课程保留 |
| 删除/隐藏单门导入课程 | 隐藏（墓碑）避免再次导入复活；可在数据源管理中恢复/彻底清除 |
| 手动删除手动课程 | 物理删除（可加确认；不影响其他课程） |
| 清除应用数据/卸载 | 系统删除 SQLite 与安全存储；新应用无旧数据依赖 |
| 日志/导出 | 非敏感内容；用户主动导出；退出登录不自动删除历史日志（由设置提供清理操作） |

## 5. Schema 版本迁移（面向未来 3.x）

- 新安装：创建全部表 + 写入 `schema_migrations` 当前版本；不执行任何旧版迁移。
- 后续版本：`migrations` 按版本递增，在事务中逐条执行并记录；迁移前可做必要备份（如 `VACUUM INTO`/文件备份策略在阶段 5 评估，不依赖外部存储明文敏感数据）。
- 失败处理：当前迁移事务回滚、应用提示数据库版本/迁移失败，保留旧数据；不删除数据库；提供重试/导出/清除数据（需用户确认）。
- 测试：v1 新建、v1→v2 模拟迁移、事务失败回滚、数据库损坏/不支持版本、重启持久化、并发读写（WAL/事务策略在阶段 5 决定并测试）。

## 6. 数据层验收用例（阶段 5 必须覆盖）

1. 全新安装初始化成功，`schema_migrations` 版本正确；重启后数据存在。
2. 多学期/当前学期唯一约束；切换/删除学期事务与级联正确。
3. 手动课程 CRUD、多个 meeting、周次/单双周边界校验；重启可读。
4. 导入新增/更新/无变化幂等；批次应用后重复应用不重复写。
5. 字段级冲突检测：来源变化/本地未改→更新；仅本地改→保留；双方改同一字段→冲突；不同字段双方改→自动合并且不冲突。
6. 来源删除：未修改课程生成删除候选（确认后删除）；已修改课程冲突不自动删除；选择保留/删除结果正确；隐藏课程重复导入不复活。
7. 手动课程在任意导入/来源删除/清除源数据后保持不变（除删除学期/删除手动课程本身）。
8. 导入应用事务中途失败整体回滚；数据库错误不影响已有有效课表。
9. 无凭据/密码/Cookie/Token 写入 SQLite、日志、导出、Bridge 响应（专项检查）。
10. 离线读取、应用重启、清应用数据后重新初始化的行为符合预期。
11. 数据库未来版本迁移失败时旧数据仍可恢复/不静默删除。
12. 多源同时存在时课程来源/筛选查询正确，通知计划按聚合结果生成。
