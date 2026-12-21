# FoxClass 3.0 迁移基线报告（阶段 0）

> 日期：2026-12-16
> 工作区：`D:/FOX/VScode/FoxClass`
> 决策前提：FoxClass 3.0 为全新应用（`com.foxclass.app`），不迁移 XingClass 旧数据、不要求旧版覆盖升级兼容。旧工程仅作只读参考。
> 本报告不包含任何账号、密码、Cookie、Token、密钥值或个人敏感信息。

## 1. 仓库基线

| 项目 | 记录 |
|---|---|
| 旧工程路径 | `XingClass/` |
| 旧工程分支 | `main`（跟踪 `origin/main`） |
| 旧工程 HEAD | `d14b82f99f4deefa5cc6cc8243120e88a3d7e51b`，提交信息 `up:1.3.0` |
| 旧工程标签 | `v1.3.0`，指向 `d14b82f` |
| 旧工程 origin | `https://github.com/ArcticFox520/XingClass` |
| 旧工程跟踪文件数 | 172 |
| 旧工程工作区状态 | 170 个文件显示 `modified`；`git diff --ignore-space-at-eol --exit-code` 返回 0，`git diff --ignore-space-at-eol --stat` 无输出；抽样文件为 CRLF 行尾。结论：**仅行尾差异，无业务内容差异**。本轮未修改旧工程源码。 |
| 新工程路径 | `FoxClass/`（阶段 0–2 在 `FoxClass/docs/migration/` 产出迁移文档，不写产品代码；尝试 `git init -b main` 被当前执行环境拒绝：`.git: Permission denied`，尚未形成新 Git 仓库/提交，需由负责人或后续环境完成初始化） |
| 新工程命名空间/包名 | `com.foxclass.app` |
| 新工程兼容策略 | 全新安装、全新数据目录、全新签名；不读取/迁移旧版数据 |

旧工程回退点：标签 `v1.3.0` / 提交 `d14b82f`。新工程文档阶段的回退方式：删除或重置 `FoxClass/docs/migration/`；新工程独立 Git 仓库/迁移分支因环境写入限制尚未建立。

## 2. 旧工程代码与配置基线

| 项目 | 事实 |
|---|---|
| 技术栈 | Kotlin 2.0.21 + Jetpack Compose（BOM 2024.12.01）+ Material3 |
| 源码规模 | 106 个主源码 `.kt` 文件，共 11,356 行；35 个测试 `.kt` 文件（含 2 个测试辅助文件），共 4,361 行，239 个 `@Test` |
| 测试类型 | 仅 JVM 单元测试；无 `androidTest`、无 Compose UI/仪器测试 |
| 构建 | Gradle Wrapper 8.11.1，AGP 8.7.3，Java/Kotlin target 17 |
| Android 配置 | `namespace = applicationId = com.xingclass.app`，`minSdk 26`，`compileSdk = targetSdk 35`，`versionCode 4`，`versionName 1.3.0`，仅 `arm64-v8a` |
| 发布签名 | 仅从环境变量 `XINGCLASS_KEYSTORE_*` 或 `android/keystore.properties` 读取；四项齐全且 keystore 存在时才创建 release signingConfig，否则 release 打包任务直接失败；无 debug 签名回退。仓库中未发现 keystore/config 文件。 |
| 主要依赖 | AndroidX Core/Activity/Lifecycle/Compose/Material3、kotlinx-coroutines、kotlinx-serialization-json、OkHttp 4.12、androidx-security-crypto `1.1.0-alpha06`、JUnit 4.13.2、MockWebServer |
| 数据存储 | 无 SQLite/Room/DataStore；SharedPreferences + EncryptedSharedPreferences + 明文 JSON 课程缓存 + 文本日志 |
| CI | `.github/workflows/debug.yml`（push/PR/手动，lint/test/assembleDebug/ABI 校验/上传 APK）；`.github/workflows/release.yml`（仅手动，签名校验、版本校验、lint/test/assembleRelease、发布） |
| 产物名 | `XingClass-arm64-v8a-debug.apk` / `XingClass-arm64-v8a-release.apk` |

构建配置证据：`XingClass/android/app/build.gradle.kts`、`XingClass/android/gradle/libs.versions.toml`、`XingClass/android/gradle/wrapper/gradle-wrapper.properties`、`XingClass/android/app/src/main/AndroidManifest.xml`、`XingClass/.github/workflows/`、`XingClass/docs/BUILD.md`。

## 3. 本机环境

| 项目 | 现状 |
|---|---|
| 操作系统 | Windows（MSYS Bash 执行环境） |
| JDK | 找到 `D:/FOX/APP/JAVA/jdk-17-jre`（Java 17 运行时）；`D:/FOX/APP/JAVA/` 另有 `jdk-21-jre`、`jdk-25-jre`；在常见路径下未找到 `javac.exe`，当前不能确认具备可编译的完整 JDK 17 |
| Node / pnpm | DSH 运行时内置 Node `v24.22.3`、pnpm `11.28.5`（不在默认 PATH，需要显式调用或配置环境） |
| Android SDK | 未设置 `ANDROID_HOME` / `ANDROID_SDK_ROOT`，无 `XingClass/android/local.properties`；未找到 `platforms/`、`build-tools/`、`cmdline-tools/`；仅找到 `D:/FOX/platform-tools/`（含 `adb.exe` 等 platform-tools，不含 Android 平台与 build-tools） |
| Android 设备/模拟器 | 未检查到可用设备；本轮无模拟器验证 |
| 签名材料 | 未发现 `android/keystore.properties` 或 keystore 文件 |
| 真实接口测试环境 | 未提供测试账号/环境变量；旧版唯一真实网络测试 `LiveChaoxingApiTest` 默认因环境变量缺失而跳过 |

## 4. 基线构建与测试尝试

| 尝试 | 命令 | 结果 | 说明 |
|---|---|---|---|
| 1 | `cd XingClass/android && ./gradlew test --no-daemon --console=plain` | **失败（exit 1）** | Gradle Wrapper 初始化阶段无法在 `C:/Users/ASUS/.gradle/wrapper/dists/...` 创建锁文件父目录（环境/沙箱写入限制），并非项目代码或测试失败。 |
| 2 | 指定工作区内 `GRADLE_USER_HOME=D:/FOX/VScode/FoxClass/.tmp/gradle-home` 与 `JAVA_HOME=D:/FOX/APP/JAVA/jdk-17-jre`，运行 `./gradlew testDebugUnitTest --no-daemon --console=plain` | **未完成，已终止** | 命令运行超过 300 秒仍只在下载/初始化 Gradle 分发（约 9.4MB），未进入编译或测试阶段；后台任务已停止。不能据此判断测试通过或失败。 |
| 3 | `./gradlew lint`、`./gradlew assembleDebug`、`./gradlew assembleRelease` | **未运行** | 缺少 Android SDK 35 / build-tools 与完整 JDK，release 也缺少签名材料；运行也只会得到环境阻断结果。 |

**结论：旧工程基线自动化测试与 APK 构建未在本机完成。** 依据规范，不能把环境失败归因于代码；本阶段如实记录为环境阻塞。旧工程只作行为参考、不参与 3.0 交付，因此不要求先修复旧工程；但阶段 3 开始编译/构建新应用前，必须补齐完整 JDK 17 与 Android SDK（Platform 35、Build-Tools 35.0.0 或经确认的兼容版本），并确认网络可下载依赖。

旧工程 README 声称 239 个测试、238 个通过、1 个实网测试需环境变量；该数字来自文档/静态计数，**本轮未实际运行验证**。

## 5. 资料与安全基线

- 规范文档：`D:/FOX/Downloads/XingClass_2.0_Migration_Execution_Spec.md`（已完整读取）。
- 旧工程文档：`XingClass/docs/API.md`、`docs/BUILD.md`、`docs/DATASOURCES.md`。
- 外部接口资料：`超星学习通接口文档/`、`重庆电子科技职业大学教务系统接口文档/`。
- UI Skill：`C:/Users/ASUS/.dsh/skills/endfield-ui-skill-main/SKILL.md`（阶段 6 正式页面实现前读取并应用）。
- **敏感资料风险**：工作区根目录的两份外部接口文档基于原始 HAR 抓包整理，含真实个人身份信息、账号、Cookie/Token 等示例，不能复制进新仓库、测试、日志或迁移文档。后续开发只能使用脱敏结构；建议由负责人将外部资料脱敏或隔离到非仓库目录。
- 旧工程安全基线：`allowBackup=false`、`usesCleartextTraffic=false`、FileProvider 仅暴露 `cache/exports/`、敏感凭据与 Cookie 存于 Keystore 加密存储、课程缓存/日志为应用私有明文。未发现仓库内签名密钥或 `.jks`。

## 6. 与 3.0 决策冲突的规范条款处理

按规范第 1.2 条“项目负责人最新要求优先”执行：

- 规范中“保留旧 applicationId/签名/升级兼容”“旧 JSON/安全存储迁移”“旧版升级演练”相关要求取消。
- 新应用包名改为 `com.foxclass.app`，不读取旧版数据，不要求旧版覆盖升级或旧签名兼容。
- 新应用仍实现**自身数据库 Schema 版本迁移机制**，用于 FoxClass 3.x 后续升级。
- 旧工程中与新需求无关的兼容代码（`LegacyDataMigration`、旧缓存 v3 兼容、旧包名标识等）不迁入新工程。

## 7. 阶段 0 门禁结论

| 验收项 | 结果 |
|---|---|
| 已确认旧工程分支、提交和标签 | 通过 |
| 已确认旧 Android 包名、版本、签名管理方式 | 通过 |
| 已记录构建和测试命令 | 通过（见 `docs/BUILD.md` 与本报告第 4 节） |
| 已实际尝试运行基线测试并如实记录结果 | 已尝试；受本机环境阻塞，未通过/未完成 |
| 旧工程无非计划修改 | 通过（源码无改动；仅运行过 Gradle 尝试，未产生构建产物/源码变更） |
| 有明确回退点 | 部分通过（旧工程 `v1.3.0`/`d14b82f` 可作为参考回退点；新工程尚无 Git 仓库/提交，仅有文档目录） |
| 新工程可复现构建环境就绪 | **未通过（阻塞项）**：缺完整 JDK 17、Android SDK 35/build-tools，网络依赖下载未验证 |

**阶段 0 结论：文档基线已完成；新工程 Git 仓库/迁移分支初始化被环境拒绝、构建环境未就绪，两者均属于进入阶段 3 前必须解决的阻塞项。阶段 1、2 的只读审计与架构设计不受这些阻塞影响。**

## 8. 后续更新（2026-12-16，阶段 3 执行期间）

- 负责人已确认阶段 2 决策（DR-01/02/07/08 及 DR-03/04/05/06 默认项），进入阶段 3。
- 新工程构建环境已补齐并在本机验证：完整 JDK 21（Capacitor 7.6.11/Android 构建需要；旧 JDK 17 不用于新工程）、Android SDK Platform 35 / Build-Tools 35.0.0、Gradle 8.11.1、Node v24.22.3 / pnpm 11.28.5。
- 已创建 Vite + Capacitor 7.6.11 + SQLite 插件工程（`com.foxclass.app`，versionName 3.0.0 / versionCode 30000，minSdk 26，compile/target 35，仅 arm64-v8a）；`pnpm build` 成功；Gradle `assembleDebug` 成功产出 Debug APK 并通过 `aapt2`/原生库校验。详情见 `DEVELOPMENT_WORKFLOW.md` 与 `PROGRESS.md`。
- 因当前执行环境对 `FoxClass/` 子目录的进程写入限制与源站网络不稳定，本机构建使用 `.tools/` 本地工具链、Aliyun/npmmirror 镜像与重定向构建目录（不改变项目标准构建配置）；具体命令与验证结果记录在工作流文档/执行账本。
- **仍未完成**：新工程 Git 仓库/提交（`.git: Permission denied` 仍存在）；设备/模拟器上的 APK 安装启动、Native Bridge、安全存储与 SQLite 真机 Smoke。旧工程 `XingClass` 仍未执行基线单元测试/构建（不影响其作为只读参考；不再作为 3.0 交付前置）。
