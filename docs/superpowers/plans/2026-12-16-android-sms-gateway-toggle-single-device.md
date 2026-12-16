# Android SMS Gateway Controls Implementation Plan

> **For agentic workers:** Use the existing repository workflow and verify every change before merge.

**Goal:** Add a clear Android SMS Gateway ON/OFF control with truthful live connection status, reuse the existing saved pairing, and ensure only one Android device is active for SMS queue polling.

**Architecture:** Keep the current native Android app and existing backend routes. The app persists the user's ON/OFF intent and last successful server poll time; the UI derives Connected only from a recent successful poll. The backend invalidates previous active device tokens when a new device is paired, preventing multiple app installations from competing for queue messages.

**Tech Stack:** Kotlin, Android foreground service, Express/TypeScript, MongoDB.

**Spec:** Approved conversation design on 2026-12-16.

## Global Constraints
- Do not change the Android application ID or create a second app.
- OFF stops background polling but preserves the saved pairing token.
- ON reuses the saved token; it must not generate a new pairing or payment.
- A newly paired device replaces the previous active device.
- Do not merge to main or deploy production without explicit approval.
- Preserve SMS sending, multipart callbacks, delivery receipts, and existing backend queue behavior.

## Review Focus
- Stale last-poll timestamps must never display Connected after service stop or network loss.
- An unpaired app must not start polling and must direct the user to pair first.
- A revoked old token must not claim queue messages after a replacement device is paired.
- Repeated ON taps must not start duplicate worker threads.
- OFF must stop the foreground service while leaving the device token intact.

---

### Task 1: Backend single-active-device pairing

**Files:**
- Modify: `server/routes/androidSimGatewayRoutes.ts`

**Interfaces:**
- Existing pairing endpoint remains `POST /device/pair`.
- Existing device authentication remains token-based.

- [ ] Ensure successful pairing deactivates all other active device records before activating the newly paired device.
- [ ] Keep existing pairing code expiry and single-use checks.
- [ ] Verify an old device token is rejected and the new token is accepted through code-path tests/CI.

### Task 2: Android service lifecycle and connection heartbeat

**Files:**
- Modify: `android-sim-gateway/app/src/main/java/pk/hybridjobs/smsgateway/SmsWorkerService.kt`

**Interfaces:**
- Persist `service_enabled`, `worker_running`, and `last_successful_poll_at` in the existing `gateway` preferences.
- Record a successful poll only after the authenticated `/device/next` request succeeds.
- Set the enabled flag on start and clear running/enabled state on explicit stop/destroy.

- [ ] Keep one polling thread per service instance.
- [ ] Persist truthful worker/poll state without changing SMS submission or receipt handling.

### Task 3: Android ON/OFF and status UI

**Files:**
- Modify: `android-sim-gateway/app/src/main/java/pk/hybridjobs/smsgateway/MainActivity.kt`

**Interfaces:**
- Pair button continues using the existing one-time pairing endpoint.
- ON starts the existing foreground service using the saved server/token.
- OFF stops the service and preserves the saved server/token.
- Connected requires service enabled and a successful authenticated poll within 45 seconds.

- [ ] Show CONNECTED / DISCONNECTED / WAITING FOR CONNECTION and SMS Service ON/OFF.
- [ ] Refresh displayed state periodically while the screen is open.
- [ ] Require pairing and SEND_SMS permission before enabling.

### Task 4: Verification and documentation

**Files:**
- Verify: Android APK workflow and changed backend paths.
- Modify: `android-sim-gateway/README.md`

- [ ] Build the Android debug APK through the existing GitHub Actions workflow.
- [ ] Verify the existing Android package ID remains unchanged.
- [ ] Document one-active-device behavior and temporary OFF semantics.
- [ ] Report any checks that cannot be run; do not claim real carrier delivery from a build-only check.
