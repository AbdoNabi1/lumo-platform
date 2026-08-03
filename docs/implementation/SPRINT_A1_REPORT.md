# Sprint A1 — Payment Truth Foundation — Report

Status: implemented, gates green (see §7). Built on the frozen baseline
`docs/implementation/SPRINT_A0_BASELINE.md` (commit `2dc8e0b`/`830138a`, tag `sprint-a0-complete`),
which is untouched. Scope, per the sprint brief: repair the Order payment lifecycle so
saga/checkout-created orders can legally reach a paid state, centralize payment truth behind one
authoritative path, preserve legacy compatibility, prepare (but not enable) shadow-mode plumbing,
and add regression tests. No ADRs, no new bounded contexts, no event-contract or Kafka-topology
changes, no Purchase Saga migration.

## 1. Files changed

| File                                                               | Change                                                                                                        |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| `services/orders/src/domain/order.ts`                              | Added `Order.completePayment(paymentRef, eventId, occurredAt)`                                                |
| `services/orders/src/domain/order.test.ts`                         | New unit tests for `completePayment` (legacy + checkout/saga + duplicates + illegal)                          |
| `services/orders/src/application/mark-order-paid.use-case.ts`      | `MarkOrderPaid` now calls `order.completePayment` instead of `order.markPaid`; added optional `shadow` dep    |
| `services/orders/src/application/mark-order-paid.use-case.test.ts` | New — shadow-plumbing regression tests                                                                        |
| `services/orders/src/application/payment-truth-shadow.ts`          | New — `PaymentTruthShadowPort` + inert `NoopPaymentTruthShadow`                                               |
| `services/orders/src/interfaces/payment-captured.consumer.ts`      | Broadened duplicate-capture detection to also match `payment_received`                                        |
| `services/orders/src/interfaces/payment-captured.consumer.test.ts` | New saga/checkout-lifecycle regression tests                                                                  |
| `services/orders/src/index.ts`                                     | Exported the new shadow-mode types                                                                            |
| `services/orders/README.md`                                        | Added a Sprint A1 addendum section (existing stale sections left as-is, out of scope)                         |
| `apps/admin/src/http/admin-routes.ts`                              | `advanceOrderBody` now rejects `to: "paid"/"payment_received"` (422); added `POST /orders/:orderId/mark-paid` |
| `apps/admin/src/http/admin-http.e2e.test.ts`                       | New e2e tests for the mark-paid route and the transitions-route rejection                                     |
| `docs/implementation/SPRINT_A1_REPORT.md`                          | This report                                                                                                   |

Not modified (explicitly excluded / deliberately out of scope): `apps/runtime/src/purchase-saga-activities.ts`,
`apps/admin/src/interfaces/orders.admin-controller.ts` (its `markOrderPaid` facade method already
existed, unwired — it just gained an HTTP route), any Notification/Finance/Fulfillment/Shipping
consumer, any event contract, any ADR, any Kafka topology.

## 2. Rationale

### 2.1 Repair the lifecycle (Task 1)

Audit confirmed exactly what the brief described: `Order.markPaid()` only accepts the legacy
`placed` status. Checkout/saga orders open at `created` and move through `awaiting_payment` /
`payment_requested` — there is no `paid` state on that lifecycle at all; the equivalent terminal
state is `payment_received` (already a legal transition target from both of those statuses in the
existing transition table — no table change needed). Because `PaymentCapturedConsumer` (the sole
Kafka-driven authoritative producer of payment truth) unconditionally called `order.markPaid()`,
every `payments.payment_intent.captured` event for a saga-created order threw
`Order cannot be paid from status "…"`, which the consumer's own logic classified as a genuine
anomaly — meaning the authoritative path was permanently broken (DLQ-bound) for 100% of saga
purchases, not merely degraded.

Fix: `Order.completePayment(paymentRef, eventId, occurredAt)` is the new single entry point.

- `status === "placed"` → delegates to the unchanged `markPaid()` (legacy path, byte-for-byte
  identical behavior, same thrown-error shape).
- Otherwise, if the transition table already allows `→ payment_received` (i.e. `awaiting_payment`
  or `payment_requested`) → drives that transition, recording `paymentRef` and raising
  `order.transitioned` (existing event, existing translator — no contract change).
- Any other status (already `paid`/`payment_received`, or too early/too late in the lifecycle)
  throws the same `Order cannot be paid from status "…"` message shape used today, uniformly across
  both lifecycles — one error contract for callers to key idempotency off of.

`MarkOrderPaid` (the use case both the admin mark-paid action and `PaymentCapturedConsumer` call)
now calls `completePayment` instead of `markPaid`. `PaymentCapturedConsumer`'s duplicate-capture
detection was broadened from matching only `'from status "paid"'` to also matching
`'from status "payment_received"'`, so a replayed capture for an already-completed saga order is
idempotent success, not a DLQ anomaly — mirroring the pre-existing legacy behavior exactly.

### 2.2 Centralize payment truth (Task 2)

Every code path that can move an order into a payment-completed state was enumerated:

1. **Legacy admin `markPaid`** (`OrderController.markPaid` → `MarkOrderPaid`) — sanctioned per doc 22 (admin backoffice action). Kept, now also correct for saga orders.
2. **`PaymentCapturedConsumer`** → `MarkOrderPaid` — the Kafka-driven sanctioned path. Kept, repaired (§2.1).
3. **Admin generic transitions** (`POST /orders/:orderId/transitions`) — **not** one of doc 22's two sanctioned producers, but until this sprint it could set `to: "payment_received"` (or legacy `"paid"`) with an arbitrary caller-supplied `paymentRef` and only an `orders:transition` permission check — no verification the payment was ever real. This is the "second, entirely separate caller-asserted-payment-truth hole" the execution matrix flagged. **Closed**: the route's zod schema now `.refine()`-rejects `to` ∈ `{"paid","payment_received"}` (422 `VALIDATION`), regardless of whether `paymentRef` is supplied. Every other lifecycle target on this route is unaffected.
4. **`RuntimePurchaseSagaActivities.placeOrder()`** (`apps/runtime/src/purchase-saga-activities.ts`) — calls `AdvanceOrder` directly with `to: "payment_received"` and the just-captured `paymentIntentRef`, bypassing `MarkOrderPaid`/`PaymentCapturedConsumer` entirely. This is also a caller-asserted path by the literal definition — **deliberately left untouched**. The sprint brief's own Absolute Constraints explicitly exclude migrating the Purchase Saga and require zero production-behavior change; the execution matrix independently concluded this call "must stay live... until the replacement is proven — a cutover, not a deletion" (removing or redirecting it this sprint would break 100% of saga purchases, since payment is captured _before_ the order exists on this path — see the class docstring). Task 4's shadow-mode plumbing (§2.3) is the sanctioned first step toward eventually closing this path without a blind cutover.

There was no permission-catalog file to update — `Permission` is an unconstrained `string`
(`packages/contracts/src/permission.ts`), and `"orders:mark_paid"` was already referenced by the
(previously HTTP-unwired) admin facade method.

### 2.3 Shadow-mode plumbing (Task 4)

Added `services/orders/src/application/payment-truth-shadow.ts`: a `PaymentTruthShadowPort`
interface (`observe(orderId, paymentRef, resultingStatus)`) and an inert `NoopPaymentTruthShadow`.
`MarkOrderPaidDeps` gained an **optional** `shadow` field; `MarkOrderPaid` calls
`this.deps.shadow?.observe(...)` once, after a successful `completePayment` + save. No composition
root wires anything into it — it is unreachable dead plumbing today, exactly as the brief asked
("introduce the internal abstractions required for future shadow execution... shadow mode itself is
NOT enabled... no runtime behavior change"). A future cutover sprint can implement a real adapter
that also independently re-derives what the saga's direct call concluded and diffs the two, without
another redesign of this file.

### 2.4 Legacy compatibility (Task 3)

`Order.markPaid()` is untouched — same signature, same guard, same thrown-error text, same
existing pinned tests (`order.test.ts`'s "transitions placed → paid → refunded" and "rejects paying
an order twice" pass unmodified). `AdvanceOrder`, the transition table, `OrderTransitioned`, and
every other lifecycle transition are untouched. Both payment-completion paths (legacy `markPaid`,
checkout/saga `payment_received`) now run through the same `completePayment` branch-point, but each
branch reproduces its prior behavior exactly for its own lifecycle.

## 3. Lifecycle diagrams

### Before (legacy, unchanged — still correct)

```
placed --markPaid()--> paid --refund()--> refunded
```

### Before (checkout/saga — broken)

```
created -> awaiting_payment -> payment_requested -> payment_received -> ...
                                                          ^
                             (only reachable via the saga's own direct
                              AdvanceOrder call; PaymentCapturedConsumer's
                              MarkOrderPaid always called markPaid(), which
                              REQUIRES status "placed" — throws for every
                              checkout/saga order, classified as a genuine
                              anomaly, DLQ-bound)
```

### After (both lifecycles legally reach a paid state via ONE authoritative entry point)

```
Order.completePayment(paymentRef, eventId, occurredAt)
        |
        +-- status == "placed" -----------------> markPaid() --> paid (order.paid)
        |
        +-- status can legally --------------------> transition("payment_received", …)
        |   reach payment_received                      --> payment_received (order.transitioned)
        |   (awaiting_payment | payment_requested)
        |
        +-- otherwise (already paid/payment_received, ------> throws
            or too early e.g. still "created")             Order cannot be paid from status "…"
                                                             (idempotent-duplicate OR genuine anomaly,
                                                              per PaymentCapturedConsumer's message match)

Callers of completePayment (both go through MarkOrderPaid):
  - PaymentCapturedConsumer  (payments.payment_intent.captured, Kafka)
  - Admin POST /orders/:orderId/mark-paid   (NEW route, dedicated + sanctioned)

Caller-asserted paths now blocked:
  - Admin POST /orders/:orderId/transitions  — to:"paid"|"payment_received" now 422

Caller-asserted path deliberately NOT touched this sprint (see §2.2 item 4):
  - RuntimePurchaseSagaActivities.placeOrder() -> AdvanceOrder({ to: "payment_received" })
```

## 4. Compatibility analysis

- **Legacy flow**: byte-identical behavior (`markPaid()` unmodified; `completePayment` merely
  delegates to it for `status === "placed"`). Pinned by the pre-existing `order.test.ts` tests,
  unmodified and still passing.
- **Saga flow**: the saga's own direct `AdvanceOrder({ to: "payment_received" })` call is unmodified
  and still the thing that actually completes a saga purchase in production today — this sprint does
  not change saga runtime behavior. What changes is that the _other_ authoritative path
  (`payments.payment_intent.captured` → `PaymentCapturedConsumer` → `MarkOrderPaid`) now succeeds
  (idempotently) instead of DLQ'ing for these orders, whenever/if that Kafka path is exercised for a
  saga order (e.g. a redelivery after the saga has already advanced the order).
- **Admin HTTP surface**: net capability increase, not a regression — operators previously had no
  route at all for the pre-existing `OrdersAdminController.markOrderPaid` facade method (it was
  wired at the facade layer since some earlier sprint but never exposed over HTTP); they now do, and
  it works for both legacy and checkout/saga orders. The one capability _removed_ is asserting
  `payment_received`/`paid` with an arbitrary `paymentRef` via the generic transitions route — a
  capability that was never a documented/sanctioned admin workflow (doc 22 names only the dedicated
  mark-paid action and the Kafka consumer) and was the caller-asserted hole this task exists to close.
- **Events/contracts**: no event type added, removed, or renamed; no Kafka topic touched;
  `OrderTransitioned`'s payload shape is unchanged.
- **Public API**: `Order` gained one new public method (`completePayment`); `MarkOrderPaidDeps`
  gained one new _optional_ field (`shadow`). Both are strictly additive (no existing signature
  narrowed or removed). `FF-API-01` (governance) correctly flags both as shape changes against its
  stored baseline; per the same reviewed-approval mechanism used to close Sprint A0
  (`pnpm governance:update`, not a bypass), the baseline was regenerated to capture these two
  intentional, reviewed additions.

## 5. Gates

- `pnpm typecheck` — green (full repo).
- `pnpm test` (serialized, `--concurrency=1` per the known Windows turbo-parallel flakiness) — green.
- `pnpm governance` — green after (a) trimming a comment in `admin-routes.ts` to stay under the
  600-line `FF-CX-01` file budget (my addition had pushed it to 601) and (b) `pnpm governance:update`
  to capture the two additive, reviewed `FF-API-01` diffs in §4.
- `pnpm arch` — green, 0 dependency violations (1528 modules cruised).
- `pnpm dup` — unchanged duplication profile; none of the 188 pre-existing clones involve any file
  this sprint touched.

## 6. Remaining risks

- The saga's direct `AdvanceOrder({ to: "payment_received" })` call remains a live, unverified
  caller-asserted payment-truth path in production — this sprint intentionally did not close it
  (explicit exclusion: no Purchase Saga migration). It is currently the _only_ thing that completes a
  purchase end-to-end (per the class docstring, the Kafka `PaymentCapturedConsumer` path can never
  resolve for this saga's payment-before-order sequence, since the order doesn't exist yet at
  capture time). A real PSP/webhook-driven cutover — not attempted here — is required before that
  path can be safely removed; see `IMPLEMENTATION_DEPENDENCY_GRAPH.md`'s A1-vi entry (a required
  2-week zero-divergence shadow-mode soak, calendar-bound, not effort-bound).
- A narrow theoretical race remains: if a `payments.payment_intent.captured` event for a checkout/saga
  order arrives while the order is still at `created` (before the saga's own synchronous
  `awaiting_payment` transition), `completePayment` throws and `PaymentCapturedConsumer` treats it as
  a genuine (non-retryable) anomaly → DLQ, rather than a retryable race. In the current architecture
  this window is effectively unreachable (the saga advances `created → awaiting_payment →
payment_received` synchronously within the same `placeOrder()` activity call, before any Kafka
  consumer could plausibly see the order), so it was not changed — doing so would mean guessing at
  which non-`placed`/non-awaiting-payment statuses should be treated as "retry me" instead of
  "anomaly", which is exactly the kind of speculative engineering this sprint's Absolute Constraints
  rule out. Flagged for whichever future sprint does the saga cutover.
- `services/orders/README.md`'s pre-A1 sections still describe only the legacy lifecycle (they
  predate Sprint 4.7's checkout-driven lifecycle entirely) — left as-is per sprint-isolation
  discipline; a full README rewrite was out of scope.

## 7. Deferred work

- Enabling shadow mode itself (wiring a real `PaymentTruthShadowPort` implementation that actually
  compares the saga's direct call against the authoritative path) — explicitly deferred to whichever
  future sprint executes the saga cutover (A1-vi in the dependency graph).
- Migrating/removing the Purchase Saga's direct `AdvanceOrder` call — explicitly excluded this
  sprint; requires the shadow-mode soak above first.
- A real PSP adapter and real notification-channel adapters remain the critical-path items per
  `ARCHITECTURE_EXECUTION_MATRIX.md` / `IMPLEMENTATION_DEPENDENCY_GRAPH.md` — untouched, out of this
  sprint's scope (Payment Truth Foundation only).
- No new ADR was needed or written (no architectural redesign occurred).

---

Per the sprint brief: **stop here — Sprint A2 is not started.**
