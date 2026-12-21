# 数据审计（阶段 1）

> 审计对象：旧工程 `XingClass` 1.3.0 的所有持久化数据与敏感数据边界。
> 路径简写：`M = XingClass/android/app/src/main/java/com/xingclass/app`。
> **结论前置**：FoxClass 3.0 使用全新包名 `com.foxclass.app`，不读取、不迁移本文件所述旧数据；本审计用于识别旧数据责任边界、可借鉴的安全/完整性做法，以及新应用必须避免重犯的问题。本文不输出任何真实凭据、Cookie、Token 或个人敏感值。

## 1. 持久化数据总表

| ID | 数据 | 位置/文件/key | 格式与关键字段 | 敏感级别 | 写入/读取实现 | 旧版清理边界 |
|---|---|---|---|---|---|---|
| D-01 | 主题/设置 | SharedPreferences 文件 `xingclass_settings`：`theme_mode`、`chaoxing_aes_key`、`course_notifications_enabled`、`keep_alive_enabled` | 字符串/布尔；非法主题回退 AUTO；AES key trim 后须 16 字符，否则回退默认公开常量；通知默认 true、保活默认 false | 低（AES key 为公开常量，可用户覆盖，非用户秘密） | `M/data/repository/SharedPreferencesSettingsRepository.kt:16-78`；`apply()` 异步写入 | 退出登录/清缓存不清；仅清应用数据/卸载消失 |
| D-02 | 当前数据源 | SharedPreferences 文件 `xingclass_datasource`：`active_data_source` | String，未知 id 回退默认 `chaoxing` | 低 | `M/data/datasource/SharedPreferencesActiveDataSourceStore.kt:13-40`；`apply()` | 切换数据源覆盖；退出登录不清 |
| D-03 | 凭据 | EncryptedSharedPreferences 文件 `xingclass_secure_prefs`，逻辑 key `credential.<sourceId>.v1` | JSON `credential {dataSourceId, loginMethod, username?, password?, extra?}`；method 常量 `password/webview/sms`。Chaoxing 密码登录保存账号+密码；CQUET 短信登录只保存账号+sms、无密码 | 高（密码/账号） | `M/security/CredentialStore.kt:16-56`、`M/security/KeystoreSecureStorage.kt`；JSON 采样 `ignoreUnknownKeys=true`；解码失败删除 key；`commit()` 同步写 | 退出登录清当前源；换账号覆盖同源旧凭据（无账号维度）；`SecureStorage.clear()` 生产未调用 |
| D-04 | 会话 Cookie | 同 D-03 安全存储，逻辑 key `session.<sourceId>.cookies.v1` | JSON `List<StoredCookie>`：`name`、`value`、`expiresAt`、`domain`、`path`、`secure`、`httpOnly`、`hostOnly`；空列表保存时删除 key；解码失败删除 key | 高（Bearer 会话） | `M/data/remote/EncryptedCookieStore.kt:24-102`；每源独立 key（`AppContainer.kt:106,135`） | 会话失效/退出登录/清会话清当前源；切换源保留其他源；登出由 `SettingsViewModel.logout` 清当前源缓存 |
| D-05 | 课程缓存（主） | 应用私有 `filesDir/cache/<source>/course-cache.json` | JSON v4 `CacheEnvelope{version, sourceId, savedAtMillis, courses[], week, realCurrentWeek, maxWeek, lessonTimes[]}`；`Course{id, day 0..6, start 1..10, span, title, location?, teacher?, color}`；v3（无 sourceId）仅 chaoxing 可读 | 中低（课程名/地点/教师/周次） | `M/data/local/CourseCacheStore.kt:44-187`；`ignoreUnknownKeys=true, encodeDefaults=true`；UTF-8 明文；`.tmp`+rename（失败 copy 覆盖）；读取过滤非法课程 | 退出登录/清缓存清当前 active source 两文件；切换源不删其他源；旧版根目录缓存迁移成功后删除旧文件 |
| D-06 | 课程缓存（真实本周副本） | `filesDir/cache/<source>/course-cache-current.json` | 同 D-05 envelope；仅当保存的 `week == realCurrentWeek` 时写入；与主缓存分别写、非跨文件原子 | 中低 | `M/data/local/CourseCacheStore.kt:183-186`、`CourseRepositoryImpl.kt:80-85,125-131` | 随主缓存一起 clear；失败保留旧文件 |
| D-07 | 旧版遗留数据 | 安全存储 `chaoxing.account`、`chaoxing.cookies.v1`；`filesDir/course-cache.json` | 旧账号提示、旧 Cookie JSON、旧缓存 envelope（v3/旧版） | 高/中低 | `M/data/local/LegacyDataMigration.kt:15-97`；幂等、Mutex+IO、读回成功后才删旧值 | 仅迁移成功且新副本读回后删除；目标已存在直接 return（旧值可能残留） |
| D-08 | 诊断日志 | `filesDir/logs/diagnostics.log` | 行格式 `yyyy-MM-dd HH:mm:ss.SSS LEVEL message`；事件名、异常类名、周次/数量、host/http、脱敏服务端消息；内存 500 条、单条 300 字符、文件 >256KB 截取尾部 | 低中（理论上不含敏感值，但脱敏靠调用方） | `M/core/DiagnosticsLog.kt:16-111`、`M/core/Logger.kt:26-105`、`M/core/LogSanitizer.kt:9-21` | 退出登录/清缓存不清理；无清除 API；仅清数据/卸载 |
| D-09 | 导出文件 | `cacheDir/exports/xingclass-log-*.txt`、`xingclass-courses-*.json` | 日志文本；课程 JSON `app/version/exportedAt/week/realCurrentWeek/maxWeek/savedAtMillis/lessonTimes/courses`（无 schema version、无 sourceId）；明文 | 低/中（完整课表） | `M/data/repository/DiagnosticsRepositoryImpl.kt:35-104`、`M/ui/util/ExportSharing.kt:18-43`；FileProvider 临时授权分享 | 仅下次导出时清 24h 前旧文件；退出登录不清 |
| D-10 | 通知/保活运行态 | 无独立业务文件；系统权限实时查询；通知 channel/ID 与 AlarmManager PendingIntent | 通知内容由缓存派生；偏好见 D-01；权限状态不落盘 | 低 | `M/notification/*`、`M/keepalive/*`、`M/domain/repository/Repositories.kt` | 权限变化/关闭开关/退出清缓存触发取消；应用数据清除后失效 |

未发现：SQLite/Room/DataStore 数据库、DataStore 文件、加密课程缓存、文件校验和、独立同步/云数据、账号维度的数据分区。`xingclass_settings`/`xingclass_datasource` 也没有旧版本迁移逻辑。

## 2. 加密与安全边界

- **Keystore 安全存储**（`M/security/KeystoreSecureStorage.kt:11-101`）：
  - MasterKey：Android Keystore AES-256-GCM（硬件支持时硬件 backing）。
  - `EncryptedSharedPreferences`：PrefKey AES-256-SIV，PrefValue AES-256-GCM。
  - 初始化失败会删除整个 `xingclass_secure_prefs` 并重建；再次失败退化为进程内 `InMemorySecureStorage`，不落明文。
  - 写操作使用 `commit()` 以降低进程死亡丢 Cookie 风险。
- **凭据/会话隔离**：Cookie 与凭据按 `sourceId` 分 key；课程按源分目录。但 key 只按 `sourceId` 不含账号，同一来源切换账号会覆盖旧凭据/Cookie/缓存。
- **备份与明文流量**：Manifest `allowBackup=false`、`fullBackupContent=false`、`dataExtractionRules` 排除备份/迁移域；`usesCleartextTraffic=false`；FileProvider 只暴露 `cache/exports/` 且 `exported=false`/`grantUriPermissions=true`。未设置 `FLAG_SECURE`（截图/最近任务可见）。
- **组件导出**：`MainActivity`（launcher）与 `BootReceiver`（系统广播）`exported=true`；通知 Service/Receiver、FileProvider 为 false。
- **日志脱敏**：`LogSanitizer.message` 将 16+ 位字母数字/`_`/`-` 替换为 `<token>`、4+ 连续数字替换为 `<num>`、压缩空白、截断 160 字符；但日志层本身不做白名单强制过滤，调用方若直接传敏感字符串仍可能落盘。Release 不写 Logcat。
- **导出**：仅包含解析后的课程/诊断文本，不含 Cookie/凭据；但课程导出为完整课表明文，分享给第三方后会形成文件副本；课程导出缺 schema version/sourceId。
- **外部接口文档**：工作区 `超星学习通接口文档/`、`重庆电子科技职业大学教务系统接口文档/` 含真实 HAR 原值/PII/凭据示例，**不是旧应用持久化数据，但属于数据安全边界风险**，禁止复制进新仓库、测试、日志或文档；详见 `RISK_REGISTER.md` 与 `DECISIONS_REQUIRED.md`。

## 3. 数据完整性与一致性审计

| 问题 | 事实/证据 | 影响 |
|---|---|---|
| 无事务数据库 | 全部为 SharedPreferences / 加密 SharedPreferences / 独立 JSON 文件 / 文本日志 | 多实体关系（学期/课程/安排/来源/冲突）无法原子更新；3.0 必须引入 SQLite 事务 |
| 双文件非原子 | 主缓存与 `*-current.json` 分别写，无跨文件事务（`CourseCacheStore.kt`、`CourseRepositoryImpl.kt:80-85`） | 进程中断可能主缓存与通知用当前周不一致 |
| 写入无锁/fsync | `.tmp` 同名常量、并发写可能竞争；无 fsync/目录同步；copy 回退是非原子覆盖；无进程/线程锁 | 并发刷新/写缓存与通知读取存在竞态；掉电可能损坏文件 |
| 损坏即删除 | 未知版本/JSON 损坏在默认 `deleteInvalidData=true` 时直接删文件；非法课程静默过滤（`CourseCacheStore.kt:105-115,159-164`） | 数据丢失无提示；3.0 导入需显式报告无效条目并保留数据可恢复性 |
| 日志截断非原子 | 256KB 按字符 `takeLast` 截断回写，可能截断半行/超字节；内存与文件不一致 | 诊断信息可能残缺；不涉及业务数据 |
| 设置 `apply()` 异步 | 明文设置/active source 使用 `apply()` | 进程立即死亡可能丢失最后设置 |
| 导出覆盖 | 文件名精度到秒，同秒重复导出覆盖同名文件（低风险） | 覆盖旧导出 |
| 无 schema 迁移器 | 旧缓存只有 v3/v4 整数版本，未知版本删除；导出无版本；无 SQLite 迁移基础 | 3.0 需从零建立数据库 Schema 版本/事务迁移与测试 |

## 4. 清理/退出登录/账号切换边界

| 操作 | 旧版实际行为 | 3.0 需明确的边界（已确认方向） |
|---|---|---|
| 切换数据源 | 只改 active id；其他源凭据/会话/缓存保留 | 多源并存，不再有“只显示 active 源”的切换语义；改为启用/筛选与独立管理 |
| 退出登录 | `AuthManager.logout()` 清当前源会话+凭据；`SettingsViewModel.logout()` 另外清当前源课表缓存；日志/导出/设置保留 | 退出登录应清除该源会话与**记住的密码**，防止静默重登；已导入课程是否保留需按已确认方案：导入数据与登录态解耦，清除数据源导入数据单独操作 |
| 重新登录 | `beginRelogin()` 保持会话/凭据/缓存，仅进入登录页 | 3.0 可由数据源管理页触发重新登录/更新凭据；不应误删已导入课程 |
| 清除课表缓存 | 清当前 active source 的主缓存+current-week 文件 | 3.0 不再使用旧缓存概念；提供“清除该源导入数据”“删除学期”等明确操作 |
| 清除应用数据/卸载 | 系统删除私有目录与安全存储，FileProvider 文件随 cache 清除 | 新应用同样依赖系统清理；不依赖旧数据 |
| 账号切换 | 同源同 key 覆盖，无账号维度 | 3.0 默认每个数据源一个登录账号；多账号非本次范围（若未来支持需将 account 纳入主键/命名空间） |

## 5. 新应用的数据边界（继承与改变）

- **完全不迁移**：新包 `com.foxclass.app` 无法访问 `com.xingclass.app` 的 SharedPreferences、SecurePrefs、filesDir 和 Keystore 别名；不导入旧 JSON 缓存、旧日志、旧导出、旧凭据/Cookie。旧数据迁移模块、旧 key 名称与 v3 缓存兼容不进入新工程。
- **保留原则**：敏感信息只留在 Android Keystore/安全存储；课程/设置等业务数据入 SQLite；日志/导出脱敏；备份关闭/明文流量关闭；离线可读、网络失败不清空有效数据；事务写入。
- **新增数据类型**：学期、课程/安排、来源绑定/来源快照、字段覆盖、导入批次/冲突、通知计划快照、数据库迁移记录。详细 Schema 与导入冲突规则见 `DATA_MIGRATION_PLAN.md`。
- **敏感数据禁止进入**：SQLite、localStorage/sessionStorage/IndexedDB、WebView 日志、导出课程/日志、Bridge 错误信息。密码仅由登录表单瞬时传给 Native 安全存储；JS 不持久化密码/Cookie/Token。
