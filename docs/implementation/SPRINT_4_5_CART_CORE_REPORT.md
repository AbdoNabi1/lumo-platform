# Sprint 4.5 — Cart Core (Implementation Report)

**Date:** 2026-07-12 · **Context:** `services/cart` (`@platform/cart`) · **Status:** Delivered, gates green

## 1. Scope decision (search-before-create, Rule 1)

Cart **already existed**: `Cart` (customerRef, currency, status active/checked_out/abandoned), `CartItem`
(productRef, quantity, unit-price snapshot), `Quantity` VO, `cart.checked_out`/`cart.abandoned` events,
create/add/remove/change-qty/checkout/abandon use cases, mappers, in-memory + Prisma + Redis-cached repos,
controller. No cart ADR exists. So this sprint **extends** the existing aggregate (per the explicit "extend,
don't rebuild" instruction) — **CartSession** is realized as the cart's session binding and **SavedCart** as a
`saved`-status cart, not as separate aggregates/tables.

| Mission capability                                                     | Action                                                                |
| ---------------------------------------------------------------------- | --------------------------------------------------------------------- |
| Create / Add Item / Remove Item / Change Quantity                      | already existed — reused                                              |
| **Guest Cart / Customer Cart**                                         | **built** (`customerRef` optional + `sessionRef`)                     |
| **Merge Guest → Customer**                                             | **built** (`assignCustomer` + `merge`)                                |
| **Replace Variant / Clear Cart**                                       | **built**                                                             |
| **Save For Later / Restore (SavedCart) / Cart Lock / Cart Expiration** | **built** (status transitions)                                        |
| **Cart Snapshot**                                                      | **built** (`CartItem` inventory snapshot + metadata, caller-supplied) |

## 2. What was built (extends the existing aggregate)

| Layer             | Artifacts                                                                                                                                                                                                                                                                                                                                                                     |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Domain            | `Cart` gained: guest support (`customerRef?` + `sessionRef`, `isGuest`), `assignCustomer`, `merge`, `replaceItemVariant`, `clear`, `lock`/`unlock`, `saveForLater`/`restore`, `expire`; statuses `locked`/`saved`/`expired`. `CartItem` gained an inventory snapshot + metadata (caller-supplied `CartItemSnapshots`). New events `cart.merged`/`.locked`/`.saved`/`.expired` |
| Application       | `MergeGuestCart`, `ReplaceVariant`, and `cart-lifecycle.use-cases` (Lock/Unlock/SaveForLater/Restore/Expire/Clear via a shared base); `CreateCart` + `AddItem` extended for guest/session + snapshots                                                                                                                                                                         |
| Ports / Repos     | reused `CartRepository` (+ in-memory/Prisma/Redis-cached); no new port                                                                                                                                                                                                                                                                                                        |
| Prisma / Mappers  | `carts.customer_ref` → nullable + new `session_ref`; `cart_items` + `inventory_snapshot`/`metadata`; migration `20260712030000_cart_core_sprint45`; `CartMapper` toDomain/toCartRow/toCartUpdate/toItemRows updated                                                                                                                                                           |
| Event translation | translator maps the 4 new events; `CART_PUBLISHED_EVENTS` contract exported (6 types)                                                                                                                                                                                                                                                                                         |
| HTTP API          | new `CartAdminController` + `cart-routes` (12 versioned zod routes under `/carts`) wired into the admin transport — Cart had no HTTP surface before                                                                                                                                                                                                                           |
| Runtime           | new `cartModule()` (validates `DATABASE_URL` + published-event contract, fail-closed) registered in `createPlatformRuntime()`; `@platform/cart` added to runtime + admin deps                                                                                                                                                                                                 |
| Tests             | domain (guest, replace/clear, lock/save/expire, merge) + e2e (guest→customer merge, lifecycle) + runtime boot (now 7 modules) + admin OpenAPI surface                                                                                                                                                                                                                         |

Requirements honored: multi-tenant, optimistic locking, versioned aggregates, read-model-friendly, outbox-
ready, analytics-compatible.

## 3. Ownership boundaries respected (mission is emphatic)

Cart **only orchestrates references + snapshots**. It never imports Pricing/Inventory, never reserves stock,
and never computes taxes/shipping/**checkout totals**/orders/payments (verified by `pnpm arch`):

- Item unit price is a **Pricing snapshot** supplied by the caller; available stock is an **Inventory
  snapshot** supplied by the caller — Cart stores them verbatim and calculates neither.
- The pre-existing `totalAmount()` is a **subtotal of stored price snapshots** used only in the
  `cart.checked_out` payload — NOT a tax/shipping/discount checkout total (that stays Checkout's). Left
  untouched (no redesign).
- `product_ref`/`customer_ref`/`session_ref` are bare ids (no cross-context FKs).

## 4. Verification (all green)

- **Typecheck:** cart, `@platform/db`, `apps/admin`, `apps/runtime` — 0 errors.
- **Tests:** cart **22**, admin **19**, runtime **20**.
- **Architecture:** `pnpm arch` **0 violations** (773 modules).
- **Governance:** `pnpm governance` **0 blocking, 0 warnings**; ratchets advanced, knowledge index regenerated.
- **Duplication:** `jscpd` **2.75%** lines / 3.03% tokens — under the 3.2% budget.

## 5. Deferred (not faked)

Postgres/Redis are unavailable on this host, so the cached-cart integration paths stay gated on their env
vars. Cart is storefront-facing; its operations are exposed here through the **admin HTTP transport** (the only
transport built) — a dedicated storefront transport supersedes this later. Cart expiration is modeled as an
explicit `expire` command; a TTL sweeper that fires it is worker/ops work (the abandonment-sweep index already
exists).
