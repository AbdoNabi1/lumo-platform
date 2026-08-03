# Sprint 4.8 — Payments Core (Implementation Report)

**Date:** 2026-07-12 · **Context:** `services/payments` (`@platform/payments`) · **Status:** Delivered, gates green

## 1. Scope decision (search-before-create, Rule 1)

Payments **already existed**: `PaymentIntent` (requires_payment → captured → refunded/failed) + `Charge` +
`Refund`, `PaymentStatus`/`PspToken` VOs, and the `PaymentCaptured/Failed/Refunded` events consumed by the
**Orders payments-captured consumer** (ADR-0012 saga). The PSP port is **ADR-0012's `PaymentProvider`**
(`@platform/contracts`, no-SDK, idempotent-by-key, webhook-derived truth). So the full lifecycle maps onto
**a wider status set + a validated transition table + attempts + PSP reference + refund state** — reusing the
existing charge/refund model and the PaymentProvider port. The legacy capture/fail/refund path is kept intact
(the saga depends on `payments.payment_intent.captured`).

## 2. What was built (extends the aggregate; provider-agnostic)

| Layer                 | Artifacts                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Domain                | `PaymentStatus` widened to the full lifecycle (created/processing/authorized/capture_requested/captured/failed/cancelled/expired/partially_refunded/refunded/closed) + a `TRANSITIONS` table + `canTransitionPayment`. `PaymentIntent` gained `createIntent`, a **validated** generic `transition()` + named methods (markProcessing/authorize/requestCapture/markCaptured/markFailed/cancelAuthorization/markExpired/retry/close), refund lifecycle (`requestRefund`/`completeRefund`), `recordWebhook`, and PSP reference + payment method + authorized amount + an append-only `PaymentAttempt[]` log. New events `PaymentTransitioned`/`RefundTransitioned`/`PaymentWebhookReceived` |
| Value objects         | `PspReference`, `PaymentMethod` (tokenized — no card data), `PaymentAttempt` entity; reused `PspToken`/`Charge`/`Refund`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Ports                 | **outbound only:** PSP = **`PaymentProvider`** (`@platform/contracts`, reused); `OrdersPort`/`FinancePort`/`NotificationPort` (reference-only); `ProcessedWebhookStore` (replay-safe idempotency) + in-memory stubs (multiple PSPs = composition/config; no provider logic in the domain)                                                                                                                                                                                                                                                                                                                                                                                                |
| Application           | `CreatePaymentIntentLifecycle` (creates the PSP intent), `AdvancePayment` (generic validated transition), `CapturePaymentLifecycle` (PSP capture → charge → Orders + Finance), `RefundPaymentLifecycle` (PSP refund), `RecordWebhook` (**idempotent/replay-safe** via `ProcessedWebhookStore`, maps kind → validated transition). Legacy create/capture/fail/refund kept                                                                                                                                                                                                                                                                                                                 |
| Persistence / Mappers | `payment_intents` gained `psp_reference`/`payment_method` JSONB, `authorized_amount_minor`, `attempts` JSONB; new `processed_webhooks` table (unique `(tenant, provider, event)`); migration `20260712060000_payments_core_sprint48`; mapper serializes the new fields + an update path                                                                                                                                                                                                                                                                                                                                                                                                  |
| Event translation     | `PaymentTransitioned` → `payments.intent.<status>`, `RefundTransitioned` → `payments.refund.<state>`, `PaymentWebhookReceived` → `payments.webhook.received`; `PAYMENTS_PUBLISHED_EVENTS` exported (18 types). Legacy `payments.payment_intent.*` unchanged                                                                                                                                                                                                                                                                                                                                                                                                                              |
| HTTP API              | `PaymentController` + new `PaymentsAdminController` + `payments-routes` (5 versioned zod routes under `/payment-intents`) on the admin transport                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Runtime               | new `paymentsModule()` (validates `DATABASE_URL` + published-event contract, fail-closed) registered in `createPlatformRuntime()` (now **10 modules**)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Tests                 | domain + e2e lifecycle (create → authorize → capture → refund with an illegal-transition 409) + **webhook idempotency** (first processed, replay deduped) + runtime boot + admin OpenAPI surface                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |

Requirements honored: multi-tenant, optimistic locking, versioned aggregate, read-model-friendly, outbox-ready,
analytics-compatible, **idempotent** (webhook dedup + PSP idempotency keys `intentId:step`). Every transition is
explicit + validated and emits a canonical event.

## 3. Ownership boundaries respected (mission is emphatic) — verified by `pnpm arch`

Payments becomes the source of truth for the **payment lifecycle** (PSP references, transactions, attempts,
authorization/capture/refund state) and imports no owning context:

- **PSP integration is abstracted behind the `PaymentProvider` port** — no provider-specific logic in the
  domain; multiple PSPs are a composition/config choice.
- **Never creates orders** (asks `OrdersPort`), **never prices/taxes/ships/reserves stock**, **never modifies
  checkout/cart**. It reports outcomes to Orders/Finance/Notifications via reference-only ports.
- **Webhooks are replay-safe** (`ProcessedWebhookStore` dedup) and **commands retry-safe** (PSP idempotency keys
  - append-only attempts). Card data never touches the schema (tokens only, G-27).

## 4. Verification (all green)

- **Typecheck:** payments, `@platform/db`, `apps/admin`, `apps/runtime` — 0 errors.
- **Tests:** payments **15**, admin **19**, runtime **20**.
- **Architecture:** `pnpm arch` **0 violations** (806 modules).
- **Governance:** `pnpm governance` **0 blocking, 0 warnings**; ratchets advanced, knowledge index regenerated.
- **Duplication:** `jscpd` **2.49%** lines / 2.73% tokens — under the 3.2% budget.

## 5. Deferred (not faked)

The ADR-0012 Temporal saga + the PSP webhook receiver drive real capture/refund; the outbound ports (PSP/Orders/
Finance/Notifications) run on **in-memory stubs** offline and are swapped for the real per-tenant PSP adapters
(`@platform/psp-<provider>`, raw REST) + context adapters at the composition root. Postgres is unavailable on
this host, so the payments repository integration suite stays gated on `DATABASE_URL_TEST`; the Prisma-backed
`ProcessedWebhookStore` (table shipped) supersedes the in-memory dedup in production.
