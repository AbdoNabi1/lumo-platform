# @platform/orders

## Purpose

The **Orders** bounded context (Phase 1 Commerce Core): placed orders, their line items, an
append-only event history, totals, and refunds. Owns its data; references the customer and payment
only by bare id and copies product/price/address as **immutable snapshots** at purchase time — no
live Catalog/Pricing reference, no cross-context import.

## Architecture (clean-architecture slice)

- **domain/** — `Order` (aggregate; status **derived** from an append-only `OrderEvent` history:
  `placed` → `paid` → `refunded`; raises `order.placed`/`order.paid`/`order.refunded`), `OrderItem`
  - `OrderEvent` (entities); value objects `OrderNumber`, `ProductSnapshot`, `AddressSnapshot`;
    `RefundPolicy` (domain service — only paid orders are refundable); `OrderRepository` port. Uses the
    shared-kernel `Money` (`@platform/domain`). Pure.
- **application/** — `PlaceOrder`, `MarkOrderPaid`, `RefundOrder` (`@platform/application` `UseCase`).
  VO validation returns `Result`; aggregate invariants throw `DomainError` caught into the `Result`.
- **infrastructure/** — in-memory repository (writes the outbox on save), `InMemoryUnitOfWork`,
  `OrderEventTranslator` (→ `orders.order.{placed,paid,refunded}.v1`).
- **interfaces/** — `OrderController` (place/markPaid/refund) + `present()` (no HTTP server).
- **composition.ts** — wires the slice with in-memory adapters (serializer/id/clock injected).

## Cross-context integration

`PlaceOrder` takes caller-supplied line **snapshots** (productId, name, unit price) + a shipping
address — sourced from Cart/Checkout at purchase time, never a live reference. `order.paid` is
consumed (later) by Inventory (decrement reserved) and Notifications; `MarkOrderPaid` is driven by
the checkout saga on `payment.captured`. No context is imported.

## Dependencies

`@platform/{domain, application, contracts, repository, messaging, domain-events, types, utils}`.
Dependency direction enforced by `pnpm arch`.

## Extension points

Replace the in-memory repository with partitioned Postgres (outbox inside the DB transaction); add
returns/shipment aggregates and partial/time-windowed refunds (extend `RefundPolicy`); the checkout
saga calls `PlaceOrder` then `MarkOrderPaid`. All deferred (need infrastructure).

## Payment Truth Foundation (Sprint A1)

> Note: the rest of this README predates Sprint 4.7's checkout-driven lifecycle (`Order.transition`,
> `AdvanceOrder`, `OrderEventType`'s full status set beyond legacy `placed`/`paid`/`refunded`) and is
> left as-is (out of this sprint's scope — see `docs/implementation/SPRINT_A1_REPORT.md`).

`Order.completePayment(paymentRef, eventId, occurredAt)` is now the **one authoritative
"payment completed" entry point**, used by `MarkOrderPaid` (in turn used by both the admin
`/orders/:orderId/mark-paid` action and `PaymentCapturedConsumer`). It branches on the order's
current (history-derived) status so both lifecycles reach a legal "paid" state:

- Legacy (`placed`) → unchanged `markPaid` guard → `paid`, raises `order.paid`.
- Checkout/saga (`awaiting_payment` / `payment_requested`) → `transition("payment_received", …)` →
  `payment_received`, raises `order.transitioned`.
- Any other status (including an already-completed one — a duplicate/replayed capture) throws the
  same `Order cannot be paid from status "…"` shape for both lifecycles, so callers have one uniform
  error contract to detect duplicates against.

The generic `POST /orders/:orderId/transitions` admin route can no longer target `payment_received`
or `paid` (422) — payment completion is only reachable through `/mark-paid`. The Purchase Saga's own
direct `AdvanceOrder({ to: "payment_received" })` call
(`apps/runtime/src/purchase-saga-activities.ts`) is untouched and still live (in-process, not the
admin HTTP boundary the hardening above targets); `services/orders/src/application/
payment-truth-shadow.ts` adds an inert, unwired `PaymentTruthShadowPort` hook for a future sprint to
compare the two without another redesign. Full detail: `docs/implementation/SPRINT_A1_REPORT.md`.
