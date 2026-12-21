# FoxClass Stage 7.1 Protocol/UI/Refresh Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Correct the Chaoxing/CQUET protocols discovered in ProxyPin captures, complete both graphical-captcha flows, make attention notices modal without losing form focus, validate every required field at once, compact the shell, fit the schedule without page scrolling, and add foreground current-week auto/manual refresh with semester metadata auto-fill.

**Architecture:** Native adapters own protocol corrections, captcha challenge state and sanitized snapshots; JS owns form validation, modal focus management, current-week reconciliation, refresh orchestration and responsive layout. Full-semester import remains on the data-source page; both auto and manual refresh fetch only the current week. A separate repository method applies current-week field updates without destructive removals.

**Tech Stack:** Vite + vanilla JS, Capacitor 7, Android Kotlin bridge, SQLite repository, Node test runner, JUnit 4, CDP/ADB device verification.

**Spec:** User-approved plan in conversation (2026-12-17), including: manual refresh current-week-only; foreground auto refresh only; 34px tabbar accepted; field errors inline and system attention modal; CQUET captcha included; source-returned current week/total weeks must auto-fill semester metadata.

## Global Constraints

- Never copy credentials, cookies, tokens, passwords, phone numbers, IDs or raw ProxyPin payloads into code, tests, docs, logs, screenshots or commits.
- Keep the fixed shell: fixed header, fixed tabbar, no `html/body` scrolling; only non-schedule `.content` scrolls.
- Schedule page must show all days/periods without vertical content scrolling.
- Keep `loggingBehavior: "none"` and sanitized bridge errors.
- Preserve manual courses; imported course overrides are never silently overwritten.
- Live-account tests remain environment-gated and skipped by default.

## Review Focus

- Protocol path/method/encoding/captcha parity with HAR + archived frontend source.
- No form value/focus loss on error, validation or background refresh.
- Current-week refresh never deletes absent courses or changes semester-wide meetings.
- No scroll on schedule at 360x800, 390x844, 424x892 and 8/10/12 periods.
- No real values from ProxyPin in repository.

## Tasks

- [x] **1. Native protocol corrections + captcha state**
  - Fix Chaoxing `/curriculum/getMyLessons`, POST `booleanCode`, double-encoded SMS `verCode`.
  - Add captcha challenge model/methods to adapter/bridge; implement Chaoxing text-click captcha (MD5 token/captchaKey, iv, image, check result, validate) and CQUET `/getVerifyImg` image-text captcha.
  - Fix CQUET comma-separated `classWeek` parsing; derive `lessonTimes` only when unambiguous.
  - Extend tests for paths/methods/encodings/captcha formulas and CQUET weeks.
- [x] **2. JS service/bridge plumbing**
  - Add `requestLoginCaptcha`/`submitLoginCaptcha` in school-source client and SourceService; auth coordinator passes no secrets to JS.
  - Add pure captcha UI state helpers; synthetic tests.
- [x] **3. Semester metadata auto-fill**
  - Fetch snapshot before requiring semester; auto-create semester from `semesterHint` + week when valid.
  - Auto-update existing semester `startDate`/`totalWeeks` (and empty periodTimes from lessonTimes) on import/refresh.
  - Semester editor still works for manual semesters; never ask user to fill fields the source returned.
- [x] **4. Notices/modal/focus**
  - Add persistent attention dialog layer outside page re-render; system errors show centered modal and restore focus; inline info remains.
  - Remove error-triggered page re-render for login/validation; background refresh errors only update status.
- [x] **5. Field validation**
  - Add pure `src/app/form-validation.js` for login/course/semester forms returning all field errors.
  - Apply field errors in-place (`aria-invalid`, `.field-error`), focus first invalid, keep all values; tests for multi-missing fields.
- [x] **6. Dialog backdrop close**
  - Backdrop pointerdown/click closes app dialog; panel clicks do not. Preserve history/focus.
- [x] **7. Compact shell + no-scroll schedule**
  - Reduce tabbar visual height to ~34px; compact topbar and schedule bands.
  - Schedule `.content` overflow hidden; grid flexes; course blocks positioned by percentages; grid rows `minmax(0,1fr)`.
  - CDP geometry assertions for no-scroll at target viewports/period counts.
- [x] **8. Current-week refresh**
  - Repository `refreshCurrentWeek` updates/ adds-from-current-week fields only, respects overrides/hidden, never removes absent courses or changes meetings.
  - Manual refresh button + auto foreground refresh (boot, visibility/resume, interval default 5min, concurrency guard, settings toggle), status in topbar.
  - Auto refresh no focus steal/no modal; manual errors modal; statuses persist non-sensitive lastSync.
- [x] **9. Verification/docs**
  - Run JS Node tests, Kotlin unit tests, Vite build, cap sync, assembleDebug, device checks if device authorized.
  - Update SOURCE_INTEGRATION_REPORT / EXECUTION_LEDGER / PROGRESS; screenshots; git commit.

## Verification Commands

- `node --test`
- `pnpm build`
- `pnpm exec cap sync android`
- Gradle `testDebugUnitTest assembleDebug` using `.tools` toolchain env.
- Device: CDP geometry/scroll/focus/backdrop/refresh checks when ADB authorized.
