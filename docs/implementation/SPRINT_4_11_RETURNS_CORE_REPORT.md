# Sprint 4.11 — Returns (RMA) Core (Implementation Report)

**Date:** 2026-07-12 · **Context:** `services/returns` (`@platform/returns`) · **Status:** Delivered, gates green

## 1. Scope decision (search-before-create, Rule 1)

Recon confirmed Returns was a **genuinely new bounded context**: no `services/returns`, no `returns.prisma`, no
returns ADR, no `ReturnRequest` aggregate. The only existing reference was Finance's `onReturnAccepted` consumer
(an inbound contract expecting `returnRef/orderRef/currency/refundMinor/restockCostMinor` to reverse the sale +
restock at cost, ADR-0024). Finance is **not** in this sprint's outbound-port list, so Returns emits its
canonical `returns.*` events and Finance consumes them asynchronously — a soft downstream coupling, **no
architecture conflict**. Built fresh, reusing the platform patterns from Orders 4.7 / Payments 4.8 /
Fulfillment 4.9 / Shipping 4.10 (transition-table lifecycle + append-only attempt log, outbound-only hexagonal
ports, replay-safe idempotency store, per-context Prisma schema with JSONB composite state; varying
aggregate-segment events like Shipping).

## 2. What was built (new context)

| Layer                 | Artifacts                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Domain                | `ReturnRequest` (RMA) aggregate with the full lifecycle: `ReturnStatus` VO + `TRANSITIONS` table + `canTransitionReturn` (requested → approved/rejected → rma_generated → package_received → inspection_completed → items_accepted/rejected → refund/replacement/repair_requested → closed). Generic validated `transition()` + named methods (approve/reject/generateRma/receivePackage/inspectItem/completeInspection/acceptItems/rejectItems/decideResolution/close); append-only `ReturnAttempt[]`. Emits `ReturnTransitioned` carrying its canonical 3-segment event name |
| Value objects         | `ReturnReason`, `ReturnDisposition` (restock/discard/refurbish/return_to_vendor), `ReturnItem` (orderItemRef + productRef + qty + reason + disposition), `ReturnApproval`, `RefundDecision` (outcome + provided amount/currency — never calculated); `ReturnInspection` + `ReturnAttempt` entities                                                                                                                                                                                                                                                                             |
| Ports                 | **outbound only:** `PaymentsPort` (refund request, retry-safe idempotency key), `InventoryPort` (restock accepted items), `ShippingPort` (verify the return shipment), `OrdersPort` + `NotificationPort` (reference-only); `ProcessedWarehouseCallbackStore` (replay-safe). In-memory stubs                                                                                                                                                                                                                                                                                    |
| Application           | `CreateReturnRequest`, `DecideApproval` (approve/reject), `GenerateRma`, `ReceivePackage` (Shipping verify + **replay-safe** warehouse callback), `InspectItems` (**idempotent** by itemRef; no re-transition once completed), `AcceptItems` (Inventory restock via port), `AdvanceReturn` (generic reject-items/close), `DecideResolution` (refund via Payments port **retry-safe** / replacement / repair)                                                                                                                                                                   |
| Persistence / Mappers | new `returns` Postgres schema: `return_requests` (JSONB `items`/`approval`/`inspections`/`refund_decision`/`attempts`, `rma_number`, `version`) + `processed_callbacks` (unique `(tenant, source, callback_id)`); migration `20260712090000_returns_core_sprint411`; mapper `toRow`/`toDomain`/`toUpdate`; version-guarded repo + same-tx outbox                                                                                                                                                                                                                               |
| Event translation     | `ReturnTransitioned` → the canonical type it carries; `RETURNS_PUBLISHED_EVENTS` exported (12 types, all 3-segment across `request`/`package`/`inspection`/`items`/`refund`/`replacement`/`repair`)                                                                                                                                                                                                                                                                                                                                                                            |
| HTTP API              | `ReturnsController` + `ReturnsAdminController` + `returns-routes` (8 versioned zod routes under `/returns`: create / decision / rma / receive / inspection / accept / transitions / resolution) on the admin transport                                                                                                                                                                                                                                                                                                                                                         |
| Runtime               | new `returnsModule()` (validates `DATABASE_URL` + published-event contract, fail-closed) registered in `createPlatformRuntime()` (now **13 modules**)                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Tests                 | domain (created event + full RMA walk to refund + idempotent-inspection replace + invalid-transition 409 + reject→close) + e2e (full flow with canonical events; **idempotent inspection** emits exactly one completed event; **replay-safe** warehouse callback; 404/422 boundaries)                                                                                                                                                                                                                                                                                          |

Requirements honored: multi-tenant, optimistic locking, versioned aggregate, read-model-friendly, outbox-ready,
analytics-compatible, **idempotent** (inspection dedup by itemRef, warehouse-callback dedup, refund idempotency
key `${returnId}:refund`). Every transition is explicit + validated and emits a canonical domain event.

## 3. Ownership boundaries respected (mission is emphatic) — verified by `pnpm arch`

Returns is the source of truth for the **RMA lifecycle, inspection results, return decisions, return history,
reasons and dispositions**, and imports no owning context:

- **Inventory adjustments occur through `InventoryPort`** (restock request), **refund requests through
  `PaymentsPort`** (retry-safe — Returns captures nothing, prices/taxes nothing; the amount is provided), and
  **shipment verification through `ShippingPort`**.
- **Never captures refunds, moves inventory, modifies orders/shipments/fulfillment, or calculates
  prices/taxes**. It reports outcomes to Orders/Notifications via reference-only ports.
- **Warehouse callbacks are replay-safe** (`ProcessedWarehouseCallbackStore` claim → dedup no-op); **inspection
  updates are idempotent** (keyed by itemRef). No card/rate/PII data in the schema (G-27).

Payments remain the source of truth for refunds; Inventory for stock movements; Orders for the purchase
lifecycle; Shipping for the shipment lifecycle; Fulfillment for warehouse execution.

## 4. Verification (all green)

- **Typecheck:** `@platform/returns`, `apps/admin`, `apps/runtime` — 0 errors.
- **Tests:** returns **9** (domain 5 + e2e 4), admin **19**, runtime **20**.
- **Architecture:** `pnpm arch` **0 violations** (886 modules).
- **Governance:** `pnpm governance` **0 blocking, 0 warnings** (FF-ARCH-07 event naming + FF-SEC-05 tenant scoping pass); knowledge index regenerated.
- **Duplication:** `jscpd` **2.88% tokens** (< 3.2% threshold).
