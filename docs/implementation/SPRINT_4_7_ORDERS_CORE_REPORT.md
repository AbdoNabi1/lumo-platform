# Sprint 4.7 — Orders Core (Implementation Report)

**Date:** 2026-07-12 · **Context:** `services/orders` (`@platform/orders`) · **Status:** Delivered, gates green

## 1. Scope decision (search-before-create, Rule 1)

Orders **already existed** with a decisive architectural pattern: **order status is DERIVED from an
append-only `order_events` history (never a column)** — placed → paid → refunded, plus the
payments-captured consumer + the immutable product/address snapshots. `OrderHistory` = that history log. So
the full lifecycle maps onto **more history event types + a validated transition table + snapshots** — not a
rebuild. The legacy `place/markPaid/refund` path is kept intact (backward compat with the saga consumer +
existing tests).

## 2. What was built (extends the aggregate; status stays history-derived)

| Layer                 | Artifacts                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Domain                | `OrderEventType` widened to the full lifecycle (created/confirmed/cancelled/held/resumed/awaiting_payment/payment_requested/payment_received/payment_failed/ready_for_fulfillment/fulfillment_requested/fulfilled/partially_fulfilled/delivered/return_requested/returned/refund_requested/closed) + a `TRANSITIONS` table + `canTransition`. `Order` gained `createFromCheckout`, a generic **validated** `transition()` + named methods (confirm/cancel/hold/resume/mark*/request*/close), and snapshots (billing address, totals, checkout/payment/fulfillment refs). New `OrderTransitioned` event |
| VOs / snapshots       | `OrderTotalsSnapshot`; reused `AddressSnapshot`/`ProductSnapshot`/`OrderNumber`; `OrderItem`/`OrderEvent` unchanged                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Ports                 | **outbound only:** `PaymentPort`, `InventoryPort`, `ShippingPort`, `NotificationPort` (reference-only) + in-memory stub adapters — those contexts are NOT implemented here                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Application           | `CreateOrderFromCheckout`, `AdvanceOrder` (generic validated transition), `RequestPaymentCapture` (Payments port), `RequestFulfillment` (Inventory + Shipping ports); notifications on transitions. Legacy place/markPaid/refund kept                                                                                                                                                                                                                                                                                                                                                                  |
| Persistence / Mappers | `orders` row gained `checkout_ref`/`payment_ref`/`fulfillment_ref` + `billing_address`/`totals` JSONB; migration `20260712050000_orders_core_sprint47`; mapper serializes snapshots + an update path for the mutable refs. **Status still never stored** — the `order_events` rows remain the record                                                                                                                                                                                                                                                                                                   |
| Event translation     | `OrderTransitioned` → the canonical `orders.order.<status>` type; `ORDERS_PUBLISHED_EVENTS` exported (21 types)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| HTTP API              | `OrderController` + `OrdersAdminController` gained from-checkout/advance/request-payment/request-fulfillment; 5 new versioned zod routes under `/orders`                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Runtime               | new `ordersModule()` (validates `DATABASE_URL` + published-event contract, fail-closed) registered in `createPlatformRuntime()` (now **9 modules**)                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Tests                 | domain + e2e lifecycle (create-from-checkout → confirm → payment → fulfillment → delivered → closed, with an illegal-transition 409) + runtime boot + admin OpenAPI surface                                                                                                                                                                                                                                                                                                                                                                                                                            |

Requirements honored: multi-tenant, optimistic locking, versioned aggregate, read-model-friendly, outbox-ready,
analytics-compatible. Order status transitions are **explicit + validated** (transition table) and **every
transition emits a canonical domain event** (all the mission's required events + more).

## 3. Ownership boundaries respected (mission is emphatic) — verified by `pnpm arch`

Orders becomes the source of truth for the **purchase lifecycle** and stores only snapshots + references. It
imports no owning context and:

- **Never captures payment** — `RequestPaymentCapture` asks the `PaymentPort`; Payments captures; Orders records
  the ref + transitions. **Never reserves/moves stock** — `RequestFulfillment` asks `InventoryPort`/`ShippingPort`.
- **Never (re)calculates prices/tax/shipping** — item unit prices, tax and totals are **snapshots copied from
  Checkout** (the source of truth for assembly). `grandTotalMinor` uses the totals snapshot.
- **Never modifies Checkout/Cart/Catalog** — `checkout_ref`/`product_ref` are bare id snapshots.

## 4. Verification (all green)

- **Typecheck:** orders, `@platform/db`, `apps/admin`, `apps/runtime` — 0 errors.
- **Tests:** orders **18** (+3 gated integration skipped offline), admin **19**, runtime **20**.
- **Architecture:** `pnpm arch` **0 violations** (794 modules).
- **Governance:** `pnpm governance` **0 blocking, 0 warnings**; ratchets advanced, knowledge index regenerated.
- **Duplication:** `jscpd` **2.60%** lines / 2.87% tokens — under the 3.2% budget.

## 5. Deferred (not faked)

The ADR-0012 Temporal purchase saga + the payments-captured consumer (already present) drive real payment/
fulfillment; the four outbound ports run on **in-memory stubs** offline and are swapped for the Payments/
Inventory/Shipping/Notifications adapters (or saga activities) at the composition root in production. Postgres
is unavailable on this host, so the orders repository integration suite stays gated on `DATABASE_URL_TEST`.
