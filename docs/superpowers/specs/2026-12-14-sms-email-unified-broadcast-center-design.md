# SMS & Email Unified Broadcast Center — Design

Date: 2026-12-14
Base: main @ 360397a916a9981c612b164310e67d0e6bfc295e

## Intent
Give Super Admin one safe, editable control center for SMS, Email and WhatsApp broadcasts covering jobs, ads, subscription lifecycle reminders and custom messages. The system must support manual selection, dynamic groups, bulk/manual contacts, scheduled and automatic delivery, and explain who is eligible or excluded before sending.

## Goals
- Correct the mismatch between manual dispatch and scheduled dispatch for the Subscribed Members audience.
- Provide audience filters for active, expiring and expired SMS Alert packages; membership expiry; paid-service entitlements (including ad placements such as inline feed); role, location and job category.
- Dynamic groups must re-evaluate membership at preview/dispatch time so new qualifying customers join automatically and expired entitlements leave active groups.
- Support user/account recipients, selected user IDs, manually entered numbers/emails and CSV imports through a validated, auditable recipient pipeline.
- Support job/ad multi-selection and custom content templates, with editable subject/body and placeholder preview.
- Support manual send, save draft, schedule, pause/cancel, immediate auto triggers and digest windows.
- Support pre-expiry notices with configurable lead percentages/days and channel toggles, without bypassing consent, global channel switches, provider readiness, opt-out, rate limits or idempotency.
- Show recipient counts, missing contact, no consent, excluded, queued, sent, delivered and failed reasons.

## Non-goals
- No changes to pricing, payments, entitlement granting, or actual subscription renewal logic.
- No sending to dummy/test accounts unless explicitly allow-listed for test mode.
- No automatic marketing SMS to recipients without valid opt-in. Admin selection never overrides legal consent/opt-out.
- No claims of delivery when a provider only accepted/queued a message (including Android-assisted workflows).

## Approaches
1. Extend existing Broadcast Center and recipient ledger (chosen): keeps current provider adapters, consent policy, schedules and delivery audit intact.
2. Build a separate marketing/bulk-send subsystem: rejected because it duplicates delivery and compliance logic.
3. Send directly from the UI to providers: rejected because it bypasses idempotency, server-side audience revalidation and delivery history.

## Design
- One shared audience resolver/policy is used by manual preparation and scheduled dispatch.
- Audience conditions are stored as structured JSON in the existing categoryFilter field for backwards compatibility.
- Dynamic groups store a named structured rule; group membership is computed from current user/subscriber and entitlement data rather than copied once.
- Explicit custom contacts are stored as separate recipient records with normalized contact data and source labels; secrets and raw CSV files are not persisted.
- Subscription lifecycle notices reuse the existing reminder scheduler, reminder tokens and configured channel adapters; percentage thresholds are calculated against the paid term duration only when both start and expiry dates are reliable. Otherwise use an explicitly configured day threshold.
- Templates remain editable per campaign and are rendered server-side with an allow-list of placeholders.
- Default timezone is Asia/Karachi. All automation is opt-in and OFF by default until an admin enables it.

## Safety and compatibility
- Preserve existing campaign IDs, collections, provider settings, current SMS/WhatsApp adapters, manual Android confirmation, and current feature flags.
- Re-check consent and opt-out immediately before every SMS send.
- Re-check entitlement status at dispatch time; a saved dynamic group is not a permanent eligibility snapshot.
- Deduplicate by normalized recipient + campaign + channel; use deterministic idempotency keys.
- Use dry-run/preview before a live campaign. Test mode must only send to explicit verified test contacts.
- No changes to main directly. Work on a branch from the latest main commit and open a draft PR; do not merge without approval.

## Admin experience
- Audience builder: service/product family → product/placement → status (active, expiring soon, expired, never purchased) → user role/location/category → include/exclude groups → manual IDs/numbers/emails/CSV.
- Saved groups: static lists and dynamic rule-based groups, with live counts and last evaluated time.
- Campaign composer: Jobs / Ads / Subscription notices / Custom; multi-select source records; channel selection; editable templates; preview; segment/cost estimate; send now or schedule.
- Expiry reminders: per service, configurable thresholds (including percentage thresholds such as 20% and 30% remaining), per-channel switches, manual preview/send and automatic scheduler switches.
- Reports: delivery ledger, provider failures, recipient source and exclusion diagnostics.

## Builder decisions
- Reuse current React/TypeScript/Express/MongoDB architecture.
- Extend existing Broadcast Center rather than create a second system.
- Preserve current global feature flags and gateway readiness rules.
- Keep automation OFF by default; no real bulk send during tests.
