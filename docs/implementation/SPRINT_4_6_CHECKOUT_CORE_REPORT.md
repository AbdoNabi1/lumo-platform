# Sprint 4.6 — Checkout Core (Implementation Report)

**Date:** 2026-07-12 · **Context:** `services/checkout` (`@platform/checkout`) · **Status:** Delivered, gates green

## 1. Scope decision (search-before-create, Rule 1)

Checkout **already existed** as a thin saga session: `CheckoutSession` (cartRef, customerRef, state
started/completed/failed, orderRef) + start/complete/fail use cases; its own comment noted the rich
orchestration was **deferred**. This sprint delivers that — extending the aggregate into the full
orchestration model. **ADR-0012 (purchase saga & PSP)** governs the runtime orchestration: the Temporal
`PurchaseWorkflow` drives the session through its steps and calls each context's application layer. Checkout
(the context) owns the **session aggregate + snapshot assembly + the outbound ports** the saga calls — no
redesign of ADR-0012, no duplication of the workflow.

## 2. What was built (orchestration context only)

| Layer                 | Artifacts                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Domain                | `CheckoutSession` extended: guest/customer owner, `CheckoutItem[]`, billing/shipping `CheckoutAddress`, `ShippingSelection`/`PaymentSelection`, tax + promotion snapshots, assembled `CheckoutTotals`; states `started`/`locked`/`completed`/`failed`/`expired`; methods `loadItems`/`set*Address`/`select*`/`applyTaxSnapshot`/`applyPromotionSnapshot`/`recalculateTotals`/`lock`/`expire`/`complete`/`generateOrderDraft`/`generatePaymentIntentRequest`. New events `recalculated`/`locked`/`expired` |
| Value objects         | `CheckoutItem`, `CheckoutAddress`, `ShippingSelection`, `PaymentSelection`, `CheckoutTotals` (assemble = sum of snapshots)                                                                                                                                                                                                                                                                                                                                                                                |
| Ports                 | `PricingValidationPort`, `InventoryValidationPort`, `TaxCalculationPort`, `ShippingCalculationPort`, `PromotionValidationPort` (outbound request/validation contracts) + in-memory stub adapters                                                                                                                                                                                                                                                                                                          |
| Application           | `StartCheckout` (from-cart, guest/customer), `Set{Billing,Shipping}Address`, `Select{Shipping,Payment}`, `RequestTaxCalculation`, `RequestShippingQuote`, `ValidateCheckout` (pricing+inventory), `ValidatePromotion`, `RecalculateTotals`, `Lock`/`ExpireCheckout`, `GenerateOrderDraft`, `GeneratePaymentIntentRequest` (+ existing complete/fail)                                                                                                                                                      |
| Persistence / Mappers | `checkout_sessions` gained `session_ref`, `currency`, and JSONB snapshot columns (`items`/`billing_address`/`shipping_address`/`shipping_selection`/`payment_selection`/`totals`, `{}`=unset) + `tax_minor`/`discount_minor`; `customer_ref` nullable (guest); migration `20260712040000_checkout_core_sprint46`; mapper serializes the composite as JSON                                                                                                                                                 |
| Event translation     | translator maps the 3 new events; `CHECKOUT_PUBLISHED_EVENTS` exported (5 types)                                                                                                                                                                                                                                                                                                                                                                                                                          |
| HTTP API              | rich `CheckoutController` + `CheckoutAdminController` facade + `checkout-routes` (16 versioned zod routes under `/checkouts`) on the admin transport                                                                                                                                                                                                                                                                                                                                                      |
| Runtime               | new `checkoutModule()` (validates `DATABASE_URL` + published-event contract, fail-closed) registered in `createPlatformRuntime()`; `@platform/checkout` added to runtime + admin deps                                                                                                                                                                                                                                                                                                                     |
| Tests                 | domain (guest, totals assembly, order-draft/payment-intent prerequisites, lock/expire) + e2e full-flow (addresses → tax → shipping → recalc → draft + intent) + runtime boot (now **8 modules**) + admin OpenAPI surface                                                                                                                                                                                                                                                                                  |

Requirements honored: multi-tenant, optimistic locking, versioned aggregate, read-model-friendly, outbox-ready,
analytics-compatible.

## 3. Ownership boundaries respected (mission is emphatic) — verified by `pnpm arch`

Checkout **only orchestrates references + snapshots** and imports no owning context:

- **Tax + shipping are NEVER computed here** — Checkout REQUESTS them via `TaxCalculationPort` /
  `ShippingCalculationPort` (implemented by Finance/Shipping) and stores the returned snapshots.
- **Pricing/Inventory validation is request-only** (`Pricing/InventoryValidationPort`) — Checkout never prices
  and never reserves/modifies stock. **Coupons/promotions are reference-only** (`PromotionValidationPort`).
- **Totals are ASSEMBLED** (sum of the snapshots) — not calculated with tax/shipping logic.
- Checkout **never creates orders or captures payments**: `generateOrderDraft` + `generatePaymentIntentRequest`
  are pure snapshot DTOs handed to Orders / Payments (which own those). Checkout is the only context that
  assembles the final purchase snapshot before Order creation.
- All `*_ref` columns are bare ids (no cross-context FKs).

## 4. Verification (all green)

- **Typecheck:** checkout, `@platform/db`, `apps/admin`, `apps/runtime` — 0 errors.
- **Tests:** checkout **15**, admin **19**, runtime **20**.
- **Architecture:** `pnpm arch` **0 violations** (788 modules).
- **Governance:** `pnpm governance` **0 blocking, 0 warnings**; ratchets advanced, knowledge index regenerated.
- **Duplication:** `jscpd` **2.67%** lines / 2.95% tokens — under the 3.2% budget.

## 5. Deferred (not faked)

The **ADR-0012 Temporal `PurchaseWorkflow`** that drives this session (price quote → reserve → payment intent →
capture signal → place order → commit → complete) is the saga worker, gated on the Temporal host — unchanged by
this sprint. The five orchestration ports are backed by **in-memory stubs** offline; production swaps them for
the Pricing/Inventory/Finance/Shipping/Promotions adapters (or the saga activities) at the composition root.
Postgres is unavailable on this host, so the checkout repository integration path stays env-gated. Checkout is
storefront/saga-driven; its HTTP surface is on the **admin transport** until a storefront transport lands.
