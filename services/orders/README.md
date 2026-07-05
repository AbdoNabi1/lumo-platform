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
