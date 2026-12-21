# FoxClass Stage 8 Native Capabilities Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add the Android-native execution layer for course notifications, optional keep-alive permissions, and sanitized export/share, and wire it to the existing JS notification plan and settings UI.

**Architecture:** JS generates a bounded, non-sensitive absolute-time notification plan from the current semester's visible courses. `NotificationPlanPlugin` validates/persists it and a WebView-independent runtime selects today's current/upcoming course, posts one fixed notification, and schedules inexact alarms/foreground service/boot recovery. Optional `KeepAlivePlugin` and `ExportSharePlugin` handle overlay/battery/autostart guides and FileProvider round trips. Bridge payloads never carry credentials.

**Tech Stack:** Kotlin Android (API 26+), Capacitor 7 plugins, AlarmManager, foreground service, NotificationCompat, FileProvider, vanilla JS, Node/JUnit tests.

**Spec:** MIGRATION_PLAN T8.01–T8.03, NATIVE_BOUNDARY §5–§7, D-014/D-017/D-023, DR-04/DR-05.

## Global Constraints

- New package only (`com.foxclass.app`); no legacy actions/extras/authorities.
- No credentials/cookies/tokens/passwords in plan, notification, export or logs.
- Notification execution never depends on WebView/JS timers once a plan is synced.
- Fixed single notification ID; deterministic tie-break: start asc, end desc, title asc, id asc; only today's courses are current/upcoming.
- Permission missing/malformed storage must degrade, never crash.
- Use inexact alarms only (no exact-alarm permission); do not claim exact timing.
- Keep the existing fixed shell and stage 7.1 behaviors intact.

## Tasks

- [x] **1. Notification plan model/selector (Kotlin)** — pure parser/validator + deterministic today-only selector + expiry; JUnit tests.
- [x] **2. Native notification runtime/plugin** — persistence, notification manager/channel, inexact scheduler, receiver, foreground service, boot/package-replaced recovery, click pending navigation, permission status/request/settings.
- [x] **3. JS notification integration** — platform client, plan sync from repository state (14-day horizon), settings toggle/permission UI, notification-opened navigation.
- [x] **4. KeepAlivePlugin** — optional overlay/battery/autostart with permission-missing degradation; persisted native flag; boot recovery; settings UI.
- [x] **5. ExportSharePlugin** — safe filename/content validation, cache exports cleanup, FileProvider chooser; JS course/diagnostics export buttons.
- [x] **6. Manifest/resources/MainActivity** — permissions/services/receivers, icon/strings/file paths, plugin registration.
- [x] **7. Tests/device verification/docs** — JS/Kotlin tests, build/install, notification display/cancel/permission/click, keep-alive degradation, export share, security probes, reports/commit. (Boot/package-replaced recovery device evidence remains OEM-limited; recorded in the report.)

## Verification

- `node --test`, Gradle `testDebugUnitTest assembleDebug`, `pnpm build`, `cap sync`.
- Device: synthetic current course → notification appears; end/time change/cancel; disable notifications; permission status/request; notification intent opens current-week schedule; keep-alive status/toggle without permission; export chooser writes temp file and cleans old exports; Keystore probe across restart; log scan.
