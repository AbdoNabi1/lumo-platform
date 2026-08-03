# Sprint 4.12 — Notifications Core (Implementation Report)

**Date:** 2026-07-12 · **Context:** `services/notifications` (`@platform/notifications`) · **Status:** Delivered, gates green

## 1. Scope decision (search-before-create, Rule 1)

Recon confirmed Notifications was a **genuinely new bounded context**: no `services/notifications`, no
`notifications.prisma`, no notifications ADR, no `Notification` aggregate, and no `notifications.*` producer
events. Every prior context (Orders/Payments/Fulfillment/Shipping/Returns/…) already declares its **own**
`NotificationPort` stub as an outbound seam — those are the _consumer_ side; this new context is the **owner**
that backs them (they would be wired to it at a production composition root, out of scope here). **No
architecture conflict.** Built fresh, reusing the platform patterns from the prior from-scratch contexts
(transition-table lifecycle + append-only history, outbound-only hexagonal ports, replay-safe idempotency
store, per-context Prisma schema with JSONB composite state; uniform `<ctx>.<agg>.<status>` events like
Fulfillment).

## 2. What was built (new context)

| Layer                 | Artifacts                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Domain                | `Notification` aggregate with the full delivery lifecycle: `NotificationStatus` VO + `TRANSITIONS` table + `canTransitionNotification` (created → queued → sent → delivered; failed → retrying/dead_letter; cancelled/expired). Generic validated `transition()` + named methods (queue/markSent/markFailed/markDelivered/retry/cancel/expire); `render()` (pure variable substitution); fallback-channel advance in `retry()`; append-only `DeliveryAttempt[]` + `NotificationEvent[]` history. Emits `NotificationTransitioned` |
| Value objects         | `NotificationChannel` (email/sms/push/webhook/in_app), `Recipient` (refs only — no contact PII), `NotificationTemplate` (+ `render()` `{{var}}` substitution), `RenderedContent`, `DeliveryPolicy` (maxAttempts + exponential `backoffForAttempt` + `isExhausted`/`isExpiredAt`); `DeliveryAttempt` + `NotificationEvent` entities                                                                                                                                                                                                |
| Ports                 | **outbound only:** `EmailProviderPort`, `SmsProviderPort`, `PushProviderPort`, `WebhookProviderPort` (retry-safe idempotency key); `ProcessedProviderCallbackStore` (replay-safe). In-memory stubs only (no real providers)                                                                                                                                                                                                                                                                                                       |
| Application           | `CreateNotification` (**idempotent** by idempotencyKey — replay returns the existing), `QueueNotification`, `SendNotification` (routes to the channel's provider port; `in_app` internal; retry-safe key `${id}:attempt:${n}`; the domain touches no provider), `RetryNotification` (policy → fallback channel / dead-letter / expire), `AdvanceNotification` (cancel/expire), `RecordProviderCallback` (**replay-safe**; `delivered` → validated transition)                                                                     |
| Persistence / Mappers | new `notifications` Postgres schema: `notifications` (JSONB `recipient`/`channels`/`template`/`variables`/`policy`/`attempts`/`history`, `channel_index`, `status`, `version`; **unique `(tenant, idempotency_key)`**) + `processed_callbacks` (unique `(tenant, provider, callback_id)`); migration `20260712100000_notifications_core_sprint412`; mapper `toRow`/`toDomain`/`toUpdate`; version-guarded repo + same-tx outbox + `findIdByIdempotencyKey`                                                                        |
| Event translation     | `NotificationTransitioned` → `notifications.notification.<status>`; `NOTIFICATIONS_PUBLISHED_EVENTS` exported (9 types, all 3-segment)                                                                                                                                                                                                                                                                                                                                                                                            |
| HTTP API              | `NotificationsController` + `NotificationsAdminController` + `notifications-routes` (6 versioned zod routes under `/notifications`: create / queue / send / retry / transitions / callback) on the admin transport                                                                                                                                                                                                                                                                                                                |
| Runtime               | new `notificationsModule()` (validates `DATABASE_URL` + published-event contract, fail-closed) registered in `createPlatformRuntime()` (now **14 modules**)                                                                                                                                                                                                                                                                                                                                                                       |
| Tests                 | domain (created event + render substitution + queue→sent→delivered + fallback-channel retry → dead-letter + expiry-on-retry + invalid-transition 409) + e2e (create→queue→send→provider-callback delivered with canonical events; **idempotent creation**; **replay-safe** provider callback; 404/422 boundaries)                                                                                                                                                                                                                 |

Requirements honored: multi-tenant, optimistic locking, versioned aggregate, read-model-friendly, outbox-ready,
analytics-compatible, **idempotent** (creation by key, provider-callback dedup, provider idempotency keys per
attempt). Every transition is explicit + validated and emits a canonical domain event.

## 3. Ownership boundaries respected (mission is emphatic) — verified by `pnpm arch`

Notifications is the source of truth for the **delivery lifecycle, delivery attempts/history, retry policy,
template rendering and channel routing**, and imports no owning context:

- **The domain NEVER sends email/SMS/push or calls any external provider** — every external channel leaves only
  through an outbound provider port driven by the application layer; `in_app` is delivered internally.
- **Never modifies orders/payments/shipping/returns/identity** and holds no CRM/marketing logic; it references
  those only (source refs). **No contact PII** in the domain/schema — the recipient stores references and the
  provider resolves the real address at send time (ADR-0006); events carry no message body/PII.
- **Idempotent creation** (unique `(tenant, idempotencyKey)`), **retry-safe delivery** (per-attempt provider
  idempotency keys + append-only attempts), **replay-safe provider callbacks** (`ProcessedProviderCallbackStore`).

## 4. Verification (all green)

- **Typecheck:** `@platform/notifications`, `apps/admin`, `apps/runtime` — 0 errors.
- **Tests:** notifications **10** (domain 6 + e2e 4), admin **19**, runtime **20**.
- **Architecture:** `pnpm arch` **0 violations** (914 modules).
- **Governance:** `pnpm governance` **0 blocking, 0 warnings** (FF-ARCH-07 event naming + FF-SEC-05 tenant scoping pass); knowledge index regenerated.
- **Duplication:** `jscpd` **2.83% tokens** (< 3.2% threshold).
