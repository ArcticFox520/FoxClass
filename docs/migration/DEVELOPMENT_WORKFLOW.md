# 开发与构建流程（阶段 3）

> 适用工程：`FoxClass/`（FoxClass 3.0，全新应用 `com.foxclass.app`）。
> 当前配置：Vite 8.4.4 + Vanilla JS，Capacitor 7.6.11（Android），`@capacitor-community/sqlite` 7.0.3，minSdk 26 / targetSdk 35 / compileSdk 35，versionName `3.0.0` / versionCode `30000`，仅 `arm64-v8a`。
> 旧工程 `XingClass/` 保持只读，不参与新应用构建。

## 1. 工具链要求

| 工具 | 版本/要求 | 说明 |
|---|---|---|
| Node.js | >= 22.12（本机验证：v24.22.3） | Vite 8 / Capacitor 7 CLI |
| pnpm | 11.x（本机验证：11.28.5） | 依赖管理，已提交 `pnpm-lock.yaml` |
| JDK | **21**（本机验证：Temurin/Adoptium 21.0.13.1+2） | Capacitor 7.6.11 Android / SQLite 插件 `sourceCompatibility JavaVersion.VERSION_21`；旧工程 JDK 17 不能直接构建此版本 |
| Android SDK | Platform 35、Build-Tools 35.0.0、Platform-Tools | 通过 `ANDROID_HOME`/`ANDROID_SDK_ROOT` 或 `android/local.properties` 指定 |
| Gradle | 8.11.1（wrapper 已配置） | `android/gradle/wrapper/gradle-wrapper.properties` |
| 设备/模拟器 | Android（arm64-v8a） | 阶段 3/6/8/9 真机或模拟器验证使用；已连接真机 HUAWEI BMH-AN10（Android 12/API 31） |

## 2. 前端开发与构建

```bash
cd FoxClass
pnpm install
pnpm dev                  # 浏览器开发模式（无 Native Bridge，浏览器能力降级）
pnpm build                # 生成 dist/
pnpm test                 # Node 内置测试运行器（测试文件位于 tests/）
```

- `.npmrc` 当前配置 `registry=https://registry.npmmirror.com/`、`node-linker=hoisted`、`package-import-method=copy`、`store-dir` 通过命令/本地配置指向项目内 `.pnpm-store`（已 gitignore）。如处于正常网络环境，可在 CI 中改回官方 npm registry。
- `pnpm install` 在本机需要工作区可写目录权限；`.pnpm-store/` 在项目内（避免 Windows symlink EPERM）。

## 3. 同步 Web 资源到 Android

```bash
cd FoxClass
pnpm build
pnpm exec cap sync android
```

- 将 `dist/` 复制到 `android/app/src/main/assets/public/` 并更新插件配置（`android/app/capacitor.build.gradle`、`android/capacitor.settings.gradle`）。
- `android/app/capacitor.build.gradle` 与 `android/capacitor.settings.gradle` 由 Capacitor 生成，不要手工修改。

## 4. Android 构建

标准环境：

```bash
cd FoxClass/android
export ANDROID_HOME=/path/to/android-sdk
./gradlew assembleDebug
# 产物：android/app/build/outputs/apk/debug/app-debug.apk
```

- Debug 构建使用 Android debug keystore；Release 签名材料（负责人持有）不提交仓库，阶段 9 配置发布签名门禁。
- 应用标识：`com.foxclass.app`；`versionCode 30000`、`versionName 3.0.0`；仅 `arm64-v8a` 原生库（当前为 `libsqlcipher.so`）。
- 清单已设置 `allowBackup=false`、`fullBackupContent=false`、`usesCleartextTraffic=false`。

### 4.1 本机验证记录（受限环境）

当前工作区环境对 `FoxClass/` 子目录的进程写入有额外限制，且官方源网络不稳定，因此本次构建使用本地工具链与工作区外置构建目录完成验证（不改变项目标准构建配置）：

- JDK 21：`D:/FOX/VScode/FoxClass/.tools/jdk21/jdk-21.0.13.1+2`
- Android SDK：`D:/FOX/VScode/FoxClass/.tools/android-sdk`（Platform 35、Build-Tools 35.0.0、cmdline-tools）
- Gradle 8.11.1：`D:/FOX/VScode/FoxClass/.tools/gradle-dist/gradle-8.11.1`
- Gradle 用户目录：`D:/FOX/VScode/FoxClass/.tools/gradle-home`
- 构建输出：`D:/FOX/VScode/FoxClass/.tools/build-out/_app/outputs/apk/debug/app-debug.apk`（已复制一份到 `FoxClass/android/app/build/outputs/apk/debug/app-debug.apk`）
- 本地 Gradle init 脚本：`.tools/gradle-mirrors.gradle`（Aliyun Maven 镜像）、`.tools/gradle-build-dir.gradle`（将构建输出重定向到 `.tools/build-out`）
- 环境变量需设置 `ANDROID_USER_HOME`、`GRADLE_USER_HOME`、`JAVA_TOOL_OPTIONS=-Djava.io.tmpdir=.../.tools/tmp`，以避开用户目录/临时目录访问拒绝。

验证结果：

- `pnpm build`：成功，生成 `dist/`。
- `assembleDebug`：成功；Debug APK 已安装到 HUAWEI BMH-AN10（Android 12/API 31）并启动。
- `aapt2 dump badging`：`package name='com.foxclass.app' versionCode='30000' versionName='3.0.0' compileSdkVersion='35'`，`minSdkVersion 26`、`targetSdkVersion 35`。
- APK 原生库：仅 `lib/arm64-v8a/libsqlcipher.so`。
- APK SHA-256（阶段 3 最终 arm64 版本）：`7cbe35600409d5c24a081c5ed162d40fcee12eada8f6436857f815febb841846`。
- 真机运行验证（2026-12-17）：
  - `adb install` 成功，`MainActivity` 为前台 Activity，屏幕显示“FoxClass 3.0 · 运行时自检通过”。
  - Native Bridge：`FoxClassBridge.getBridgeInfo`（bridgeVersion=1、appId=com.foxclass.app、implementation=android、pluginVersion=0.1.0）与 `ping` 通过。
  - Keystore 安全存储：`secureStorageSmokeTest` 即时 roundTrip/removed 通过；写入探针后 `am force-stop`，重启后第二次启动验证 `phase=restart-verify, exists=true, matches=true, cleared=true`，明文未出现在 SharedPreferences。
  - SQLite：创建 `foxclass_smoke`，建表/DELETE/INSERT/SELECT 与 `beginTransaction/rollbackTransaction` 回滚验证通过（`sqlite.ok=true`）。
- 自动化测试：`node --test` 9/9 通过；Android `testDebugUnitTest` 通过（`BridgeContractTest` 2 项）。
- 说明：当前 `main.js` 为阶段 3 运行时自检骨架页，阶段 6 将替换为正式 `endfield-ui` 页面。

## 5. 测试与验证分层（后续阶段）

1. `pnpm test`：JS 领域/应用/数据层/契约测试（Node 内置 `node:test`，无需额外测试框架）。
2. `cd android && ./gradlew testDebugUnitTest`：Kotlin/JVM 单元测试（Native 适配器/纯逻辑）。
3. `./gradlew lint`：Android lint。
4. 真机/模拟器：安装 Debug APK、Bridge/安全存储/SQLite Smoke、通知/权限/Keystore/前后台恢复等集成验证（阶段 3/6/8/9）。
5. 真实数据源集成：通过运行时环境变量注入测试账号（不落仓库/日志），默认跳过；未执行的真实环境验证明确标注“未验证”。

## 6. 目录与关键文件

```text
FoxClass/
├─ package.json / pnpm-lock.yaml / .npmrc
├─ vite.config.js / index.html
├─ capacitor.config.json
├─ src/main.js（当前为最小壳，阶段 6 起替换为完整 UI）
├─ dist/                          Vite 构建产物（gitignored）
├─ tests/                        JS 测试（阶段 4 起补充）
├─ android/                      Capacitor Android 工程（com.foxclass.app）
├─ docs/migration/               审计/架构/计划/进度文档
└─ .pnpm-store/                  本地 pnpm store（gitignored）
```

## 7. 安全与隐私提醒

- 真实测试账号/密码只通过运行时环境变量传入测试进程；**不得写入脚本、文档、fixtures、日志或提交**。
- 新仓库只使用脱敏结构/合成样例；外部原始接口文档含真实 HAR 原值，禁止复制到仓库。
- 后续 Phase 3 的 Native Bridge/安全存储实现必须保持：密码、Cookie、Token、验证码不进入 JS 持久化、SQLite、日志或导出。
