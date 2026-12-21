# FoxClass UI 2.0 & Stage 8 Defect Fix Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans.

**Goal:** Fix the notification reminder/cancel-next-day bug, stop app-switch auto refresh from changing the viewed week, add smooth page transitions, move import preview into a modal, and deliver the UI 2.0 settings/data-source/navigation redesign without changing auth, database or import semantics.

**Architecture:** Keep the vanilla JS renderer and Kotlin plugins. Add shared CSS tokens/component classes in `app.css`, route-change screen transitions, a modal import preview rendered through `renderDialog`, persistent viewed-week state, a corrected native notification scheduler (next-day alarm + persisted JobScheduler + runtime status), and redesigned settings/source cards using existing state and bridge calls.

**Tech Stack:** Vite + Vanilla JS, Capacitor 7, Kotlin Android, existing SQLite repository, Node/JUnit tests, ADB/CDP.

**Spec:** User UI 2.0 task brief (2026-12-17) + endfield-ui skill rules; preserve existing business logic and fixed shell.

## Global Constraints

- Do not change API/auth/Keystore/FileProvider/notification plan contracts beyond adding status/read-only diagnostics.
- Do not lose form input/focus on validation or async errors.
- Keep schedule page no-scroll and fixed shell; preserve selected week on app switch/restart.
- Only yellow as accent; red only destructive text; cut corners on pressables; no rounded corners/shadows; reduced-motion support.
- Keep tabbar visual compact while giving each tab a ≥48dp hit target.
- No fake data or fake success states.

## Tasks

- [x] **1. Notification reliability** — next-midnight alarm/JobScheduler, 60-day plan, runtime status, settings plan status, auto permission request.
- [x] **2. App-switch/week stability** — visibility refresh removed, lightweight refresh no semester mutation, persisted viewed week, selected week restored.
- [x] **3. Import preview modal** — dialog inside sources route, backdrop/Esc cancels batch, apply/cancel replace history.
- [x] **4. Design tokens/components** — palette/dark tokens, section labels, badges, metrics, status rows, panels, tab 48dp hit area.
- [x] **5. Settings UI 2.0** — all eight sections redesigned and verified.
- [x] **6. Sources UI 2.0** — cards, collapsed login, password/SMS switch, busy/success/error states verified.
- [x] **7. Motion** — route/dialog/form/button/switch transitions with reduced-motion.
- [x] **8. Verification/docs** — JS 76/76, JVM 36 (34 pass/2 skip), device checks, reports updated, commit pending.

## Verification Commands

- `node --test`
- Gradle `testDebugUnitTest assembleDebug`
- `pnpm build && pnpm exec cap sync android`
- Device CDP geometry/focus/scroll/state checks; `dumpsys notification`; logcat scan.
