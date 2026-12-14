# Implementation Plan — SMS & Email Unified Broadcast Center

1. Add regression tests first for shared audience matching: user/subscriber active, expiring, expired, premium membership, paid feature entitlements (ad placement/inline feed), and the scheduled Subscribed Members parity bug.
2. Implement one shared broadcast audience policy and use it from both broadcastRoutes dispatch and broadcastScheduleWorker; remove the scheduled-only false-negative behavior.
3. Add dynamic audience group persistence and admin CRUD/preview endpoints, with safe rule validation and live group resolution.
4. Add recipient selection support for account IDs and custom phone/email contacts, preserving consent/opt-out and channel-specific validation; dedupe normalized contact + channel.
5. Extend campaign schema and APIs for structured audience rules, selected job/ad IDs, custom recipients, templates and scheduling metadata without breaking existing campaigns.
6. Extend AdminBroadcastCenter with service/placement/status filters, saved dynamic groups, selected users, manual contacts/CSV import, expiry notice campaigns, template editing and recipient preview.
7. Reuse subscriptionReminderScheduler for configurable pre-expiry notices, percentage/day thresholds, per-channel switches, idempotency and manual preview/dispatch hooks. Keep auto-send OFF until explicitly enabled.
8. Add regression coverage for duplicate prevention, consent/opt-out, expired-vs-active segment rules, dynamic group membership changes, and scheduled/manual parity.
9. Verify typecheck, focused SMS/broadcast/entitlement tests, full build, and branch diff. Open a draft PR only; leave main unchanged and do not merge.
