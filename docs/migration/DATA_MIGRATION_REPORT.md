# 本地数据层与导入应用验收报告（阶段 5）

> 日期：2026-12-17
> 结论：**阶段 5 数据层任务完成**（T5.01、T5.02 完成；T5.03 的安全存储/凭据命名空间部分完成，SchoolSourcePlugin 接入按计划留阶段 7）。
> 全新应用 `com.foxclass.app`，不迁移 XingClass 旧数据；不读取旧 SharedPreferences/JSON 缓存/Keystore。

## 1. 完成内容

### 1.1 SQLite Schema v1 与迁移框架（T5.01）

- 实现 `src/data/schema.js`：Schema v1 包含
  `schema_migrations`、`semesters`、`courses`、`course_meetings`、`source_links`、`course_overrides`、`import_batches`、`import_conflicts`、`settings`。
- 约束/索引包含：单当前学期部分唯一索引、课程/安排/来源/覆盖级联外键、同源同学期 `externalId` 唯一约束、导入批次/冲突索引。
- 实现 `src/data/migrations.js`：读取 `schema_migrations`，按版本排序，每个迁移在事务内执行，失败整体回滚且不记录版本；成功后记录版本；重复执行幂等。
- 不保存密码、Cookie、Token、验证码等敏感字段（Schema 自动检查无敏感列名）。
- 支持未来 3.x 迁移模拟（测试用 v2 增加列验证通过）。

### 1.2 Repository 与事务（T5.02）

实现 `src/data/repository.js`（`FoxClassRepository`）：

- 学期：列表/读取/创建（可设当前）/更新/切换当前/删除（级联删除课程、安排、来源、批次、覆盖）。
- 课程：手动课程创建/更新/删除（支持多条 meeting，自动补齐 meeting id）；导入课程隐藏/恢复（墓碑）；读取课程时带来源标记（手动源为 `manual`）。
- 覆盖：`listOverrides` / `setCourseOverride` / `removeCourseOverride`；手动课程拒绝来源覆盖；覆盖值写入 `course_overrides` 并同步有效课程字段。
- 导入：`previewImport` 调用阶段 4 的 `planImport` 生成预览并持久化 `import_batches.preview_json` 与 `import_conflicts`；`applyImportBatch` 校验所有冲突已解决后在单事务内应用新增/更新/删除/清除覆盖/冲突 resolution，记录批次已应用；重复应用返回 `alreadyApplied` 且不重复写入。
- 冲突应用：
  - `field_changed_both`：支持 `keep_local`（保留覆盖/本地值，来源快照推进到最新来源）与 `accept_source`（删除覆盖并把来源值写入有效课程，来源快照推进）。
  - `source_removed_local_modified`：支持 `keep_local`（保留课程并把来源绑定标为 `removed`）与 `remove_course`（仅删除 imported 课程）。
  - 来源删除未修改课程通过预览 `removals` 在应用时删除；隐藏课程 `skippedHidden` 不复活。
- 设置：`getSetting` / `setSetting`（JSON 持久化）。
- 事务：`transaction(fn)` 支持嵌套 depth；失败回滚并保留原始错误。Repository 所有跨表写操作在事务中执行。
- 导入适配层 `src/platform/sqlite-driver.js` 将 Capacitor SQLite 连接包装为统一 `execute/query/run/beginTransaction/commitTransaction/rollbackTransaction/close` 接口；Node 测试使用真实 SQLite 引擎（`node:sqlite`）适配器，SQL 语义与生产一致。
- `src/app/data-layer-smoke.js` 在真机验证迁移、手动课程、导入、冲突保留本地与清理。

### 1.3 Native 安全存储与凭据命名空间（T5.03，部分）

- 新增 `SecretStore` 接口，`SecureCredentialStore` 继续使用 Android Keystore AES-256-GCM 加密 + SharedPreferences 密文（不落明文）。
- 新增 `NativeCredentialStore`：按 `sourceId` 隔离凭据/会话，key 为 `credential.<sourceId>.v1.username|password|method`、`session.<sourceId>.v1`；提供保存/读取/`hasStoredPassword`/清理凭据、保存/读取/清理会话；校验 `sourceId` 为安全 key 段；密码不向 JS 暴露。
- Kotlin JVM 测试：`BridgeContractTest`（2 项）+ `NativeCredentialStoreTest`（3 项）全部通过。
- 真机阶段 3 已验证 Keystore 写入/读取/跨 force-stop 重启/清理/无明文；阶段 5 复用同一安全存储后端。
- **未完成部分**：`SchoolSourcePlugin` 的真实凭据/会话存取接口与登出清除密码集成，按计划在阶段 7 数据源适配器实现时接入（使用 `NativeCredentialStore`）。

## 2. 自动化测试结果

| 测试 | 覆盖 | 结果 |
|---|---|---|
| `tests/data-migrations.test.js` | 全新初始化、幂等、未来迁移 v2、失败事务回滚、无敏感列 | 4/4 通过 |
| `tests/data-repository.test.js` | 学期/当前唯一/级联、手动 CRUD、导入幂等更新删除、冲突解决 keep_local/accept_source、来源删除冲突、墓碑、事务回滚、关闭重开持久化 | 7/7 通过 |
| `tests/data-layer-smoke.test.js` | 迁移+手动课程+导入+冲突+清理端到端 | 1/1 通过 |
| 其他阶段 3/4 测试 | 桥接/安全存储/领域/认证/通知 | 38/38 通过 |
| **JS 全量** | `node --test` | **50/50 通过** |
| Android JVM | `testDebugUnitTest` | **通过**（`BridgeContractTest`、`NativeCredentialStoreTest`） |

## 3. 真机验证（HUAWEI BMH-AN10，Android 12 / API 31，arm64-v8a）

- 重新构建并安装 Debug APK（SHA-256 `1957c45ec37e12b299192e6b75454aad914306490762c915dad10f5b053cd104`）。
- 启动后运行时自检 `[FOXCLASS_SMOKE]` 返回：
  - `bridge.pong=true`，`secureStorage` 探针/circle 正常；
  - `sqlite.ok=true`；
  - `dataLayer.ok=true`，`schemaVersions=[1]`，`manualCourseCreated=true`，`importApplied=true`，`conflictKeptLocal=true`，`cleanedUp=true`；
  - 整体 `ok=true`。
- 无 `AndroidRuntime` 崩溃；仓库敏感字段扫描无命中。

## 4. 说明与后续

- 没有旧版数据迁移步骤；`DATA_MIGRATION_PLAN.md` 中的“迁移”仅指新应用自身 Schema 初始化与未来版本迁移。
- 阶段 5 数据层门禁已满足（Schema/迁移/事务/离线/重启/导入冲突/安全边界测试通过）；T5.03 的剩余部分随阶段 7 数据源适配器完成。
- 下一阶段：阶段 6 UI 与交互迁移（按 `endfield-ui` 实现页面并接入 Repository/Application）。
