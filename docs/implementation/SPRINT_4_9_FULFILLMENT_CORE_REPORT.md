# Sprint 4.9 — Fulfillment Core (Implementation Report)

**Date:** 2026-07-12 · **Context:** `services/fulfillment` (`@platform/fulfillment`) · **Status:** Delivered, gates green

## 1. Scope decision (search-before-create, Rule 1)

Recon confirmed Fulfillment was a **genuinely new bounded context**: no `services/fulfillment`, no
`fulfillment.prisma`, no fulfillment ADR, and no shipment aggregate anywhere. The pre-4.9 planning catalog
listed `orders.shipment.*` events under Orders (§8) as a placeholder; Sprint 4.7 also carries
`orders.order.{ready_for_fulfillment,fulfillment_requested,fulfilled,…}` order-side lifecycle transitions.
Those stay intact — Orders remains the purchase-lifecycle source of truth and requests fulfillment via a
reference-only port. Fulfillment is built fresh as the source of truth for **how an order is fulfilled and
shipped**, reusing every platform pattern established in Orders 4.7 / Payments 4.8 (transition-table lifecycle

- append-only attempt log + generic `transition()` → canonical event; outbound-only hexagonal ports;
  replay-safe idempotency store; per-context Prisma schema with JSONB composite state).

## 2. What was built (new context; carrier-agnostic)

| Layer                 | Artifacts                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Domain                | `FulfillmentOrder` aggregate with the full lifecycle: `FulfillmentStatus` VO + `TRANSITIONS` table + `canTransitionFulfillment` (created → reservation_requested/confirmed/failed → picking_started/completed → packing_started/completed → shipment_created → tracking_assigned → shipment_dispatched → in_transit → out_for_delivery → delivered / delivery_failed / returned; plus cancel/close). Generic validated `transition()` + named methods; `createShipment()` / `assignTracking()` steps; `recordCarrierWebhook()`; append-only `FulfillmentAttempt[]` log; `deliveredAt` set on delivery. Emits `FulfillmentTransitioned` |
| Value objects         | `FulfillmentItem` (productRef + quantity snapshot), `CarrierReference` (carrier + carrierShipmentId), `TrackingNumber`, `ShipmentPackage` (reference + itemRefs + weightGrams); `FulfillmentAttempt` entity (kind ∈ transition/reservation/shipment/carrier_webhook)                                                                                                                                                                                                                                                                                                                                                                   |
| Ports                 | **outbound only:** `OrdersPort` (notify outcome), `InventoryPort` (request reservation — Fulfillment reserves nothing itself), `ShippingProviderPort` (carrier-agnostic createShipment, idempotency-keyed), `NotificationPort`, `ProcessedCarrierWebhookStore` (replay-safe idempotency); in-memory stub adapters (multiple carriers = composition/config; no carrier logic in the domain)                                                                                                                                                                                                                                             |
| Application           | `CreateFulfillment`, `AdvanceFulfillment` (generic validated transition + Orders/Notifications fan-out), `RequestReservation` (Inventory port → confirm/fail), `CreateShipment` (carrier port → CarrierReference + TrackingNumber → shipment_created + tracking_assigned), `RecordCarrierWebhook` (**idempotent/replay-safe** via `ProcessedCarrierWebhookStore`; maps kind → validated transition)                                                                                                                                                                                                                                    |
| Persistence / Mappers | new `fulfillment` Postgres schema: `fulfillment_orders` (JSONB `carrier_reference`/`items`/`packages`/`attempts`, `tracking_number`, `delivered_at`, `version`) + `processed_carrier_webhooks` (unique `(tenant, carrier, webhook_event_id)`); migration `20260712070000_fulfillment_core_sprint49`; mapper `toRow`/`toDomain`/`toUpdate`; version-guarded repo with same-tx outbox                                                                                                                                                                                                                                                    |
| Event translation     | `FulfillmentTransitioned` → `fulfillment.order.<status>` (3-segment `<context>.<aggregate>.<event>`); `FULFILLMENT_PUBLISHED_EVENTS` exported (18 types)                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| HTTP API              | `FulfillmentController` + `FulfillmentAdminController` + `fulfillment-routes` (5 versioned zod routes under `/fulfillments`: create / transitions / reserve / shipments / webhook) on the admin transport                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Runtime               | new `fulfillmentModule()` (validates `DATABASE_URL` + published-event contract, fail-closed) registered in `createPlatformRuntime()` (now **11 modules**)                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Tests                 | domain (created event + full happy-path transition walk + invalid-transition 409 + cancel→close) + e2e (create → reserve → ship → deliver with canonical events; **carrier-webhook idempotency**; 404/422 boundaries)                                                                                                                                                                                                                                                                                                                                                                                                                  |

Requirements honored: multi-tenant, optimistic locking, versioned aggregate, read-model-friendly, outbox-ready,
analytics-compatible, **idempotent** (carrier-webhook dedup + shipment idempotency key `fulfillmentId:shipment`).
Every transition is explicit + validated and emits a canonical domain event.

## 3. Ownership boundaries respected (mission is emphatic) — verified by `pnpm arch`

Fulfillment is the source of truth for the **fulfillment/shipment lifecycle** (carrier reference, tracking,
packages, delivery status, attempts) and imports no owning context:

- **Carrier integration is abstracted behind `ShippingProviderPort`** — no provider-specific logic in the
  domain; multiple carriers are a composition/config choice; shipment requests are retry-safe (idempotency key).
- **Never reserves or modifies inventory** (asks `InventoryPort`), **never modifies orders** (reports via
  `OrdersPort`), **never captures payments**, **never calculates prices/taxes/shipping costs**.
- **Carrier webhooks are replay-safe** (`ProcessedCarrierWebhookStore` claim → dedup no-op) and signature
  verification is the carrier adapter's job (never the domain's).

## 4. Verification (all green)

- **Typecheck:** `@platform/fulfillment`, `apps/admin`, `apps/runtime` — 0 errors.
- **Tests:** fulfillment **7** (domain 4 + e2e 3), admin **19**, runtime **20**.
- **Architecture:** `pnpm arch` **0 violations** (831 modules).
- **Governance:** `pnpm governance` **0 blocking, 0 warnings**; knowledge index regenerated.
- **Duplication:** `jscpd` **2.72% tokens** (< 3.2% threshold).
