# SMS Gateway Operations

## Server configuration

Set these environment variables on the backend service (Render or the active API host):

- `PUBLIC_API_URL`: backend origin only, for example `https://your-api-host.example` (no trailing slash). Twilio signature validation uses this exact public host.
- `SMS_DAILY_LIMIT`: optional default daily accepted-SMS cap. Default: `2000`.
- `SMS_PER_MINUTE_LIMIT`: optional default per-minute cap. Default: `30`.
- `SMS_GLOBAL_PAUSE=true`: emergency hard pause. This environment override cannot be switched off from the admin UI.

The Super Admin can also configure the sending switch, daily cap and per-minute cap under **Admin → Broadcast Center → Providers → SMS Operations & Safety Controls**. Saved database policy values take precedence over the default numeric environment values; the emergency environment pause always wins.

Rate counters are shared in MongoDB, so multiple backend instances use the same limits. Counters are retained for 45 days. A queued Android SMS consumes a rate slot when accepted into the gateway queue, not when the handset later reports its result. Manual Admin queue sends and manual retries use the same opt-out registry and SMS rate limits. The global SMS pause is checked again by the Android device poller, so already-queued messages remain held while the pause is active.

## Twilio STOP / START webhook

Configure the Twilio incoming-message webhook as:

`https://<backend-domain>/api/settings/communication/providers/inbound/sms`

Method: **HTTP POST**.

The backend validates `X-Twilio-Signature` using the saved Twilio Auth Token and `PUBLIC_API_URL`. Do not disable signature validation or expose an unsigned alternative.

Supported opt-out keywords: STOP, STOPALL, UNSUBSCRIBE, CANCEL, END and QUIT. Re-enable keyword: START or UNSTOP. HELP returns the support instructions. The active opt-out list is visible in the SMS Operations panel; administrators can also add or clear an opt-out record there. Clearing a global opt-out does not override a user's own `smsAlertsEnabled` preference.

## Scheduled campaigns

The backend checks due campaigns once per minute. A campaign waits if a selected, globally enabled provider is not ready. Multi-channel campaigns remain scheduled until every selected and enabled channel becomes ready. A claimed schedule has a five-minute lease so another server process can recover it if the worker crashes.

## Registration phone OTP

The registration phone-verification policy is managed under **Admin → Broadcast Center → Providers → Registration Phone OTP Verification**:

- **Optional (default):** users can register without a code, or verify their phone during registration.
- **Required:** a phone number must be verified before registration can complete.
- **Disabled:** the OTP endpoints are unavailable and registration follows the existing flow.

OTP codes are generated using a cryptographically secure random generator, stored only as HMAC digests, expire after five minutes, have a 60-second resend cooldown and allow at most five incorrect attempts per code. Resends invalidate the previous pending code. Requests are throttled per IP and per phone number. A successful verification grant is bound to the exact registration fields and can be consumed once within ten minutes.

OTP messages use the existing SMS delivery service. The global SMS pause, daily and per-minute caps, provider configuration, Android SIM queue and STOP opt-out registry continue to apply. When Android SIM delivery is used, the OTP message is AES-256-GCM encrypted before it is written to the MongoDB queue and decrypted only when a paired device claims the job; the queue does not persist the OTP in plaintext. Configure a production JWT_SECRET of at least 32 characters; the application already requires this for production authentication and it also protects OTP digests and registration binding. The admin policy change is recorded in the audit log.

A physical Android SIM delivery test is still required before relying on the Android gateway for live registration traffic. CI verifies code/build behavior only; it cannot verify a real handset, SIM or carrier delivery.

## Android SIM test

1. Use the Admin **Download Latest APK** button to download the private debug APK directly from the latest successful main-branch release. The GitHub Actions artifact remains a 30-day fallback.
2. Grant the SMS permission requested by Android and keep the selected SIM active for SMS.
3. In the portal, open **Admin → Broadcast Center → Providers** and create a one-time Android SIM pairing code.
4. Enter the code in the companion app and pair the phone. Confirm the device appears online in the Android SIM Gateway panel.
5. Send one provider test SMS to a number you control and have permission to use. Confirm the handset's Android `SMS_SENT` callback changes the queue status from queued/sending to sent or failed. `Sent` means Android accepted every SMS segment for carrier submission; it does not guarantee recipient delivery. Check the separate carrier delivery status for a delivery receipt.
6. Repeat with the phone offline, then online, to verify lease recovery and bounded retries.

The backend build and CI checks do not prove physical handset delivery. A real-phone test must be recorded separately. Do not use a personal SIM for unapproved bulk traffic or rotate SIMs to evade operator limits. Production bulk messaging should use an operator-approved A2P SMS provider.
