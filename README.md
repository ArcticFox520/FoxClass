# FoxClass

<p align="center">
  <img src="assets/icon/foxclass-icon.svg" width="144" height="144" alt="FoxClass 图标" />
</p>

FoxClass 是一款面向 Android 的本地课表应用：手动维护学期与课程，或从学习通与学校教务系统导入课表，在本地完成周课表查看、冲突处理、课程提醒与数据导出。

## 项目简介

FoxClass 3.0 使用 Capacitor 包装 Web 前端与 Android 原生能力，业务数据保存在设备本地的 SQLite 数据库中，不依赖自有服务器或云端账号。它适合需要把多个来源的课程合并到同一张个人课表、并希望在离线状态下查看与接收课程提醒的用户。

当前内置的数据源适配器：

- 学习通（`chaoxing`）：支持密码登录、短信验证码登录，以及图形点选验证码；会话过期且本地保存了密码时可静默重登一次。
- 学校教务（`cquet`，`jwxtwx` JSON/JWT 接口）：支持密码登录与图片字符验证码；会话过期且本地保存了密码时可静默重登一次。

> 注意：当前 Android 构建只打包 `arm64-v8a` 原生库（设备需为 64 位 ARM，Android 8.0 及以上）。

## 核心功能

- **周课表**：按周次浏览当前学期课程，显示日期与当前周；支持切换上下周、回到本周、按来源筛选、重叠课程并列排布，以及按天查看课程详情。
- **学期管理**：新建、编辑、删除学期，设置第 1 周周一、总周数、各节次时间与当前学期；从数据源导入时可自动补全学期名称、开学日期、总周数和节次时间。
- **课程管理**：手动新增、编辑、删除课程，支持课程标题、教师、地点、颜色、备注，以及多条上课安排（星期、开始节次、连续节数、起止周、单双周）；可隐藏或恢复课程。
- **数据源导入**：登录后抓取整学期或当前周课表，先展示导入预览再应用；支持按字段解决冲突（保留本地/采用来源）、处理“来源已移除但本地有修改”的冲突，以及取消尚未应用的导入批次。已隐藏的导入课程不会被后续导入自动恢复。
- **当前周刷新**：支持手动刷新与自动刷新当前周，仅更新可安全同步的字段，遇到需要完整导入的变化时给出提示。
- **课程通知**：根据当前学期课程与节次时间生成通知计划，Android 原生层在当前/下一节课切换时更新通知，并支持开机/应用更新后恢复计划。
- **可选后台保活**：设置中可开启后台保活，并提供悬浮窗权限、电池优化白名单、自启动设置的系统页面入口；默认关闭，权限不足时降级。
- **主题**：浅色、深色、自动三种模式；自动模式在 08:00–22:00 使用浅色，其余时间使用深色。
- **数据导出**：通过 Android 分享面板导出课程数据 JSON 与诊断信息 JSON。
- **安全存储**：账号、密码、Cookie、会话令牌与验证码状态只保留在 Android 原生层，敏感值使用 Android Keystore 加密后存入应用私有存储，不进入 WebView、SQLite、日志或导出文件。

## 技术栈

- 前端：原生 JavaScript（ES Modules）+ CSS，无前端框架；Vite 8.4.4 构建。
- 移动端：Capacitor 7.6.11（Android），`@capacitor-community/sqlite` 7.0.3。
- Android 原生：Java + Kotlin 2.0.21；Android Gradle Plugin 8.7.2；Gradle Wrapper 8.11.1；JDK 21。
- 数据存储：SQLite（Schema 版本 1，迁移逻辑位于 `src/data/schema.js` 与 `src/data/migrations.js`）。
- 测试：Node.js 内置测试运行器（`node --test`）。
- 字体：Saira（SIL Open Font License 1.1，许可证见 `src/assets/fonts/Saira-OFL.txt`）。

## 项目目录结构

```text
.
├─ src/
│  ├─ app/          认证协调、数据源编排、表单校验、学期元数据等应用逻辑
│  ├─ data/         SQLite Schema、迁移与仓储实现
│  ├─ domain/       课程/学期模型、排课布局、通知计划、导入冲突算法
│  ├─ platform/     Capacitor SQLite 驱动、原生桥接与数据源客户端、toast
│  ├─ presentation/ 页面渲染、状态管理、主题
│  ├─ styles/       应用样式、endfield 风格基础样式与等高线装饰
│  └─ assets/fonts/ 自托管 Saira 字体及许可证
├─ public/variant.js            页面绘制前应用主题变体
├─ tests/                       领域、数据层、桥接与状态单元测试
├─ assets/icon/foxclass-icon.svg 可编辑的 FoxClass 图标主矢量稿
├─ android/                     Capacitor Android 工程与 Kotlin/Java 原生插件
├─ .github/workflows/android-release.yml  手动触发的签名 Release 构建工作流
├─ index.html
├─ capacitor.config.json
├─ vite.config.js
├─ package.json
└─ pnpm-lock.yaml
```

## 环境要求

| 工具 | 要求 |
|---|---|
| Node.js | Vite 8.4.4 要求 `^20.19.0` 或 `>=22.12.0`；本仓库使用 Node.js 24 验证 |
| pnpm | 11.x（使用仓库已有 `pnpm-lock.yaml`，不要用 npm/yarn 重建） |
| JDK | **21**（Android 模块 `sourceCompatibility`/`jvmTarget` 均为 21） |
| Android SDK | Platform 35、Build-Tools 35.0.0、Platform-Tools，通过 `ANDROID_HOME` 或 `android/local.properties` 指定 |
| Gradle | 8.11.1（`android/gradle/wrapper` 已配置，无需单独安装） |

Android 构建参数（来自 `android/app/build.gradle` 与 `android/variables.gradle`）：

- `applicationId` / `namespace`：`com.foxclass.app`
- `versionName`：`3.0.0`，`versionCode`：`30000`
- `minSdkVersion`：26，`targetSdkVersion`：35，`compileSdkVersion`：35
- `abiFilters`：仅 `arm64-v8a`

## 本地开发

```bash
pnpm install --frozen-lockfile
pnpm dev
```

浏览器模式只用于查看界面结构，不会打开本地 SQLite 或加载原生能力；完整功能需要在 Android 工程或真机上运行。

## 测试与 Web 构建

```bash
pnpm test
pnpm build
```

- `pnpm test` 使用 Node 内置测试运行器，覆盖领域模型、排课/冲突/通知算法、SQLite 数据层与迁移、原生桥接客户端、认证协调与表单校验等模块。
- `pnpm build` 生成 `dist/` 静态资源；`pnpm test` 与 `pnpm build` 均需成功后再进行 Android 同步或发布构建。

## Android 开发与构建

```bash
pnpm build
pnpm exec cap sync android
cd android
./gradlew assembleDebug
```

Windows 下将最后一条替换为 `gradlew.bat assembleDebug`。

- `pnpm exec cap sync android` 会把 `dist/` 复制到 `android/app/src/main/assets/public/`，并刷新 `android/app/capacitor.build.gradle` 与 `android/capacitor.settings.gradle`；这些生成物已被 Git 忽略或不应手工修改。
- Debug APK 输出：`android/app/build/outputs/apk/debug/app-debug.apk`。
- 也可以用 Android Studio 直接打开 `android/` 目录进行调试；确保 IDE 使用 JDK 21。
- Android 单元测试：`cd android && ./gradlew testDebugUnitTest`。
- 本地执行 Release 构建不会使用 debug 签名冒充正式签名：需要提供下文的签名环境变量，否则 Gradle 会明确失败。

## GitHub Actions 手动构建

工作流位于 `.github/workflows/android-release.yml`，只支持 `workflow_dispatch` 手动触发，并且仅在 `main` 分支执行。

1. 打开仓库的 Actions 页面；工作流名称为 **Android Release Build**。
2. 选择 **Run workflow**，填写可选输入：
   - `release_tag`：可选，仅用于 GitHub Release 标签；如填写必须与当前 `android/app/build.gradle` 中的 `versionName` 匹配（形如 `v3.0.0`），为空时使用 `v<versionName>`。**不会**修改 Android 的 `versionName` 或 `versionCode`。
   - `publish_release`：是否创建 GitHub Release，默认 `false`。
3. 运行流程会执行 `pnpm install --frozen-lockfile`、`pnpm test`、`pnpm build`、`pnpm exec cap sync android`，校验四项签名 Secrets，解码 keystore 到 Runner 临时目录，然后使用 Gradle Wrapper 执行 `assembleRelease`；构建后使用 `apksigner verify` 校验签名，并把已签名 APK 上传为 Actions artifact（保留 14 天，文件名 `FoxClass-v<versionName>-release.apk`）。
4. 只有 `publish_release` 显式为 `true` 时，单独的 Release job 才会运行并创建 GitHub Release；它需要 `contents: write` 权限，普通构建 job 只有 `contents: read` 权限。若标签或 Release 已存在，工作流会失败而不会覆盖。
5. 无论构建成功或失败，临时 keystore 都会在 `if: always()` 步骤中从 Runner 临时目录删除。

使用 Actions artifact 时无需等待 Release：在工作流运行详情页底部的 **Artifacts** 区域下载 `FoxClass-v<versionName>-release-apk`，解压后得到 `FoxClass-v<versionName>-release.apk`。仓库当前不附带预编译 APK，也不保证已有 Release 页面；只有显式开启 `publish_release` 的运行才会发布 Release。

## Release 签名配置

在 GitHub 仓库 `Settings → Secrets and variables → Actions → New repository secret` 中配置以下四项，名称必须完全一致：

| Secret | 用途 |
|---|---|
| `RELEASE_KEY_ALIAS` | keystore 中的签名别名 |
| `RELEASE_KEY_PASSWORD` | 签名别名对应的密码 |
| `RELEASE_KEYSTORE_BASE64` | 完整 keystore 文件进行 Base64 编码后的字符串 |
| `RELEASE_KEYSTORE_PASSWORD` | keystore 文件密码 |

生成 Base64 字符串（不要在仓库中保存 keystore 或输出内容）：

```bash
# Linux / macOS
base64 -w 0 release.keystore
# macOS 如不支持 -w 0
base64 < release.keystore | tr -d '\n'
```

```powershell
# Windows PowerShell
[Convert]::ToBase64String([IO.File]::ReadAllBytes("release.keystore"))
```

本地构建 Release 时，Gradle 读取以下环境变量（工作流会自动设置）：

```text
RELEASE_KEYSTORE_PATH      解码后的临时 keystore 路径（不是 GitHub Secret）
RELEASE_KEY_ALIAS
RELEASE_KEY_PASSWORD
RELEASE_KEYSTORE_PASSWORD
```

警告：

- 不得把 keystore、密码、Base64 内容或解码后的签名文件提交到仓库、写入 README 示例值或粘贴到 Issue/日志。
- 如果应用已经有生产签名 keystore，必须继续使用同一个签名身份；不要新建密钥替换已发布应用的签名。
- 本地调试使用 `assembleDebug`，无需配置以上环境变量。

## 下载与安装

1. 从 GitHub Actions 手动运行 **Android Release Build**，下载成功运行的 artifact `FoxClass-v<versionName>-release-apk`；或当管理员显式发布了 Release 时，从该 Release 页面下载 APK。
2. 将 APK 传输到 Android 8.0（API 26）及以上、`arm64-v8a` 架构的设备。
3. 允许从未知来源安装应用后安装 APK。Release APK 已由 GitHub Actions 中的 `apksigner` 校验签名；Debug APK 仅用于开发调试。

## 数据存储与权限说明

- **SQLite**：数据库名为 `foxclass`，由 `@capacitor-community/sqlite` 以 `no-encryption` 方式创建在应用私有目录；Schema 由 `src/data/schema.js` 中的迁移管理（当前版本 1），包含学期、课程、上课安排、导入批次、来源绑定、字段覆盖、导入冲突和设置等表。
- **备份**：Android Manifest 设置了 `android:allowBackup="false"` 与 `android:fullBackupContent="false"`，不参与系统云备份。
- **凭据与令牌**：密码、Cookie、JWT、验证码挑战状态等只保留在 Android 原生层；Keystore 加密数据保存在应用私有的 `foxclass_secure_prefs` SharedPreferences 中，WebView 只接收脱敏后的状态与课程快照。后台保活开关状态保存在普通应用私有 SharedPreferences 中，仅包含布尔开关。
- **导出**：课程与诊断信息导出会写入应用缓存 `exports/` 目录并通过 FileProvider（`com.foxclass.app.fileprovider`）分享，旧文件会在后续导出时按 24 小时保留策略清理。
- **系统权限**（来自 `AndroidManifest.xml`）：
  - `INTERNET`：登录数据源与获取课表；
  - `POST_NOTIFICATIONS`：显示课程提醒通知；
  - `FOREGROUND_SERVICE`、`FOREGROUND_SERVICE_SPECIAL_USE`：课程通知前台服务；
  - `RECEIVE_BOOT_COMPLETED`：开机后恢复已保存的通知计划与可选保活状态；
  - `SYSTEM_ALERT_WINDOW`：可选后台保活使用的 1px 透明悬浮窗（需用户手动授权）；
  - `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS`：可选后台保活引导用户关闭电池优化（需用户手动操作）。
- 应用设置了 `android:usesCleartextTraffic="false"`，仅允许 HTTPS 网络请求；未集成广告或第三方统计 SDK。

## 常见问题

- **`pnpm dev` 打开后只有浏览器模式提示？** 这是预期行为。浏览器环境没有原生 SQLite、Keystore 与数据源桥接，完整应用需通过 `cap sync android` 后在 Android 设备/模拟器运行。
- **Android 构建报 Java 版本错误？** 请将 `JAVA_HOME` 指向 JDK 21；项目编译选项为 Java 21。
- **`assembleRelease` 提示签名未配置？** 本地 Release 构建需要设置 `RELEASE_KEYSTORE_PATH`、`RELEASE_KEY_ALIAS`、`RELEASE_KEY_PASSWORD`、`RELEASE_KEYSTORE_PASSWORD` 四项环境变量；日常调试请使用 `assembleDebug`，正式签名构建请使用 GitHub Actions 工作流。
- **APK 无法安装到某些模拟器或旧设备？** 当前只打包 `arm64-v8a` 原生库且最低 Android 版本为 8.0（API 26）。
- **没有收到课程通知？** 请在系统设置中允许通知，并在应用设置中开启“课程通知”；同时确认当前学期已设置完整的节次时间与课程。可在应用设置中查看通知计划状态或导出诊断信息。
- **导入后课程没有更新？** 若导入预览中存在未解决冲突或本地字段覆盖，需先在预览弹窗中处理冲突；当前周刷新只应用可安全同步的字段，需要完整导入的变化会在课表页与设置页提示。

## 许可证与免责声明

- 仓库当前**未包含** `LICENSE` 文件，因此不声明任何开源许可证；使用、修改或分发前请先联系仓库所有者确认授权。
- 第三方字体 Saira 的许可证位于 `src/assets/fonts/Saira-OFL.txt`（SIL Open Font License 1.1）。
- 数据源接口可能随第三方平台调整而变化；请遵守所在学校与各数据源平台的使用规则，合理使用课表导入与提醒功能。
