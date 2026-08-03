# Sprint 4.10 — Shipping Core (Implementation Report)

**Date:** 2026-07-12 · **Context:** `services/shipping` (`@platform/shipping`) · **Status:** Delivered, gates green

## 1. Scope decision (search-before-create, Rule 1)

Recon confirmed Shipping was a **genuinely new bounded context**: no `services/shipping`, no `shipping.prisma`,
no shipping ADR, and no `Shipment` aggregate. The only shipping references were Checkout's `ShippingSelection`
(a checkout choice), Fulfillment's internal `ShippingProviderPort`, and planning-only `orders.shipment.*` rows
in the events catalog (§8). **No genuine architecture conflict** — and specifically **no overlap with
Fulfillment 4.9**: Fulfillment orchestrates the internal warehouse flow (reserve → pick → pack) and _requests_
a shipment; Shipping owns the **carrier** shipment lifecycle (labels, tracking history, delivery estimates,
carrier communication) and executes it. Shipping references Fulfillment via an outbound port and never the
reverse. Built fresh, reusing every platform pattern from Orders 4.7 / Payments 4.8 / Fulfillment 4.9
(transition-table lifecycle + append-only attempt log, outbound-only hexagonal ports, replay-safe idempotency
store, per-context Prisma schema with JSONB composite state).

## 2. What was built (new context; carrier-agnostic)

| Layer                 | Artifacts                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Domain                | `Shipment` aggregate with the full carrier lifecycle: `ShipmentStatus` VO + `TRANSITIONS` table + `canTransitionShipment` (created → label_created/voided → carrier_accepted/rejected → in_transit → out_for_delivery → delivered / delivery_failed → returned; exception + cancelled + closed; retry from recoverable states). Generic validated `transition()` + named methods; `createLabel()`/`voidLabel()`, `addTrackingEvent()` (tracking history), `setDeliveryEstimate()`, `retry()`; append-only `ShippingAttempt[]`; `deliveredAt` on delivery. Emits `ShipmentTransitioned` carrying its canonical 3-segment event name |
| Value objects         | `Carrier` + `CarrierService` (provider-agnostic codes), `ShippingLabel` (labelId + tracking number only — no bytes/rate/PII), `TrackingNumber`, `ShipmentPackage`, `DeliveryEstimate` (window); `TrackingEvent` + `ShippingAttempt` entities (append-only)                                                                                                                                                                                                                                                                                                                                                                         |
| Ports                 | **outbound only:** `CarrierProviderPort` (provider-agnostic createLabel/voidLabel, idempotency-keyed), `FulfillmentPort` (report outcome), `NotificationPort`; `ProcessedCarrierWebhookStore` (replay-safe). In-memory stubs; multiple carriers = composition/config                                                                                                                                                                                                                                                                                                                                                               |
| Application           | `CreateShipment`, `AdvanceShipment` (generic validated transition + Fulfillment/Notifications fan-out), `CreateLabel` (carrier port → label + tracking), `VoidLabel`, `UpdateTracking` (append scan), `RetryShipment`, `RecordCarrierWebhook` (**idempotent/replay-safe**; appends tracking + maps kind → validated transition)                                                                                                                                                                                                                                                                                                    |
| Persistence / Mappers | new `shipping` Postgres schema: `shipments` (JSONB `label`/`packages`/`tracking_events`/`delivery_estimate`/`attempts`, `carrier`/`service`/`tracking_number`, `delivered_at`, `version`) + `processed_webhooks` (unique `(tenant, carrier, webhook_event_id)`); migration `20260712080000_shipping_core_sprint410`; mapper `toRow`/`toDomain`/`toUpdate`; version-guarded repo + same-tx outbox                                                                                                                                                                                                                                   |
| Event translation     | `ShipmentTransitioned` → the canonical type it carries; `SHIPPING_PUBLISHED_EVENTS` exported (15 types, all 3-segment `<context>.<aggregate>.<event>` across `shipment`/`label`/`carrier`/`tracking`)                                                                                                                                                                                                                                                                                                                                                                                                                              |
| HTTP API              | `ShippingController` + `ShippingAdminController` + `shipping-routes` (7 versioned zod routes under `/shipments`: create / transitions / label / label-void / tracking / retry / webhook) on the admin transport                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Runtime               | new `shippingModule()` (validates `DATABASE_URL` + published-event contract, fail-closed) registered in `createPlatformRuntime()` (now **12 modules**)                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Tests                 | domain (created event + label→carrier→transit→delivered walk + varying event names + invalid-transition 409 + retry rules + cancel→close) + e2e (create → label → deliver with canonical events; label void + re-create; **carrier-webhook idempotency**; 404/422 boundaries)                                                                                                                                                                                                                                                                                                                                                      |

Requirements honored: multi-tenant, optimistic locking, versioned aggregate, read-model-friendly, outbox-ready,
analytics-compatible, **idempotent** (carrier-webhook dedup + label idempotency keys `${shipmentId}:label|void`).
Every transition is explicit + validated and emits a canonical domain event.

## 3. Ownership boundaries respected (mission is emphatic) — verified by `pnpm arch`

Shipping is the source of truth for **carrier references, shipping labels, tracking history, delivery
estimates, the shipment lifecycle and carrier communication**, and imports no owning context:

- **Carrier integration is abstracted behind `CarrierProviderPort`** — no provider-specific logic in the
  domain; multiple carriers are a composition/config choice; label requests are retry-safe (idempotency keys).
- **Never modifies orders, fulfillment or inventory**, **never captures payments**, **never calculates
  prices/taxes/checkout totals**. It reports outcomes to Fulfillment/Notifications via reference-only ports.
- **Carrier webhooks are replay-safe** (`ProcessedCarrierWebhookStore` claim → dedup no-op); signature
  verification is the carrier adapter's job. Labels store no bytes/rates/PII (G-27).

Orders remain the source of truth for the purchase lifecycle; Fulfillment for the fulfillment lifecycle;
Inventory for stock; Payments for the payment lifecycle; Finance for accounting.

## 4. Verification (all green)

- **Typecheck:** `@platform/shipping`, `apps/admin`, `apps/runtime` — 0 errors.
- **Tests:** shipping **10** (domain 6 + e2e 4), admin **19**, runtime **20**.
- **Architecture:** `pnpm arch` **0 violations** (859 modules).
- **Governance:** `pnpm governance` **0 blocking, 0 warnings** (FF-ARCH-07 event naming + FF-SEC-05 tenant scoping pass); knowledge index regenerated.
- **Duplication:** `jscpd` **2.94% tokens** (< 3.2% threshold).
