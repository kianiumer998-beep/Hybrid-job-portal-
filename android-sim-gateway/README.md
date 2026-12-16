# Hybrid SMS Gateway (Android SIM Companion)

This is a native Android companion for the Hybrid Job Portal. It is not a browser/PWA feature.

## Build
The repository workflow `.github/workflows/android-sms-gateway-apk.yml` builds a debug APK with Gradle 8.9 / JDK 17. After a successful build on `main`, it publishes a persistent direct-download release asset named `hybrid-sms-gateway-debug.apk`. The Admin button downloads that release asset directly; GitHub Actions artifacts remain available as a 30-day fallback. Debug APKs are for controlled testing, not Play Store distribution.

This build keeps the repository's existing Android application ID and updates the same SMS Gateway companion app; it does not create another app or a second paid service. Do not keep multiple APK versions active on the same phone. The portal now allows only one active paired Android SMS Gateway device. On the first request after this update, existing active pairings are reduced to the most recently paired device; pairing a replacement device then revokes the previous device token and marks its record inactive.

## Pair and activate
1. Deploy the backend branch to a test environment first. Do not use production until the branch has passed checks and been approved.
2. In Admin > SMS Gateway, generate a one-time pairing code.
3. Install the APK on the Android phone. Enter the portal HTTPS base URL (without `/api`) and the pairing code, then tap Pair.
4. Grant the Android SMS permission, then use **TURN ON** in the app. The screen shows CONNECTED only after a recent successful authenticated server poll.
5. Keep the phone powered, connected to the internet, SIM registered, and the app allowed to run without battery optimization.
6. Confirm the device's last-seen status in Admin before sending a controlled test message.

## Security and operational notes
- Pairing codes expire after 10 minutes and are single-use. Device tokens are returned once and stored server-side only as SHA-256 hashes; the Android app stores its token in private app preferences.
- **TURN OFF** stops background polling but keeps this phone's saved pairing token. **TURN ON** reuses that token and does not require a new pairing code.
- The worker polls the queue and applies a bounded retry policy. The server marks a send as accepted only after Android's per-part `SMS_SENT` callbacks confirm every SMS segment was submitted; this is **not** proof of carrier delivery. Carrier delivery receipts are tracked separately.
- Android may stop background work due to battery policy, OS restrictions, permissions, or network loss. Keep the foreground service active and exempt the app from battery optimization for testing.
- A personal SIM may be rate-limited or blocked by the carrier. Do not use SIM rotation to bypass operator restrictions. For production bulk messaging, use an operator-approved A2P SMS provider and comply with consent/opt-out requirements.
- Android SMS permission is sensitive and Google Play distribution may require policy review. Distribute privately for controlled tests unless the required policy approval is obtained.
- This adapter currently sends queued messages only. It does not yet implement SIM selection UI, multi-SIM routing, delivery receipts, automated opt-out handling, campaign-level pause controls, or complete advanced audience segmentation.
