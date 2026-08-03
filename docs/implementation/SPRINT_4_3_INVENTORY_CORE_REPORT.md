# Sprint 4.3 — Inventory Core (Implementation Report)

**Date:** 2026-07-12 · **Context:** `services/inventory` (`@platform/inventory`) · **Status:** Delivered, gates green

## 1. Scope decision (search-before-create, Rule 1)

Inventory **already existed**: `InventoryItem` (on-hand/reserved counters + embedded `Reservation`s),
`Quantity`/`StockLevel`/`WarehouseId` VOs, the `inventory.adjusted` event, **Reserve / Release / Receive /
Adjust** use cases, mappers, Prisma + in-memory repos, translator, controller, admin facade. Multi-warehouse
was already modeled (items keyed `(tenant, product_ref, warehouse_id)`). So this sprint is **additive**.

The reservation model is governed by **ADR-0013 (inventory reservation ledger)**, which fixes: reservations
become an append-only ledger (`kind ∈ reserve/release/commit/expire`), oversell prevention via a conditional
counter update, **the domain/ports stay unchanged (only the repository adapter/mapper change)**, and the
ledger **IS the movement audit trail — "no separate history table."**

| Mission scope item                                                 | State                             | Action                               |
| ------------------------------------------------------------------ | --------------------------------- | ------------------------------------ |
| InventoryItem, Reserve/Release/Receive/Adjust, Multiple Warehouses | already implemented               | reused                               |
| **Commit Stock**                                                   | missing (ADR-0013 lifecycle step) | **built**                            |
| **Transfer Stock**                                                 | missing                           | **built**                            |
| **Warehouse** (registry aggregate)                                 | only a `WarehouseId` VO existed   | **built** (lean registry)            |
| **StockMovement** (separate table)                                 | —                                 | **STOPPED — ADR-0013 conflict (§3)** |

## 2. What was built (additive; stock math stays inside Inventory)

| Layer             | Artifacts                                                                                                                                                                                                                                                                                                                                                     |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Domain            | `StockLevel.commit` (on-hand & reserved both drop) + `StockLevel.remove` (available-guarded); `InventoryItem.commitReservation` / `transferOut` / `transferIn`; event `reason` extended with `committed`/`transferred_out`/`transferred_in`. **New `Warehouse` aggregate** (code unique per tenant, active flag, `register`/`rename`/`deactivate`) + 2 events |
| Application       | `CommitReservation`, `TransferStock` (source out-leg + destination in-leg in one unit of work), `RegisterWarehouse`, `DeactivateWarehouse`                                                                                                                                                                                                                    |
| Ports / Repos     | `WarehouseRepository` + in-memory & Prisma adapters (optimistic locking + same-tx outbox); `InventoryItemRepository` unchanged (ADR-0013: adapter-only future change)                                                                                                                                                                                         |
| Prisma / Mappers  | new `inventory.Warehouse` model (`tenant_id`, `version`, `(tenant_id, code)` unique) + migration `20260712010000_inventory_warehouse_sprint43`; `WarehouseMapper` (version:1 on create). Item schema unchanged                                                                                                                                                |
| Event translation | translator maps `inventory.warehouse.registered` / `_deactivated`; `INVENTORY_PUBLISHED_EVENTS` contract exported (3 types)                                                                                                                                                                                                                                   |
| HTTP API          | `InventoryController` gained `commit`/`transfer`; new `WarehouseController`; `InventoryAdminController` facade + 8 versioned zod routes (`/inventory/{receive,adjust,reserve,release,commit,transfer}`, `/warehouses`, `/warehouses/:id/deactivate`)                                                                                                          |
| Runtime           | new `inventoryModule()` (validates `DATABASE_URL` + published-event contract, fail-closed) registered in `createPlatformRuntime()`; `@platform/inventory` added to runtime deps                                                                                                                                                                               |
| Tests             | domain-level via e2e (commit consumes reservation + double-commit 409; transfer success + same-warehouse 422 + over-available 409; warehouse register/dedupe/invalid/deactivate + events); runtime boot (now 5 modules)                                                                                                                                       |

Requirements honored: multi-tenant, optimistic locking, versioned aggregates, read-model-friendly, outbox-
ready, analytics-compatible. **No Catalog / Pricing / Checkout logic** — `product_ref`/`warehouse_id` are bare
references; all stock arithmetic lives in `StockLevel`/`InventoryItem` (verified by `pnpm arch`).

## 3. Stopped — StockMovement table conflicts with ADR-0013

ADR-0013 states the reservation ledger **is** the audit trail for stock movements and explicitly forbids a
**separate history table** (analytics/audit read the ledger + the `inventory.adjusted` event stream via CDC).
A separate `StockMovement` aggregate/table would be exactly that forbidden duplication. Movements are therefore
realized as the **event stream** (every operation emits `inventory.inventory_item.adjusted` with a `reason`)
**plus** the reservation ledger — not a new table. Building one would need an ADR change.

## 4. Deferred (ADR-0013 infra; not faked)

The **physical reservation-ledger migration** (append-only `reservation_entries` + conditional-counter adapter

- TTL sweeper + reconciliation job) is ADR-0013's own "next inventory sprint" infrastructure step, gated on
  Postgres (unavailable on this host). Because ADR-0013 keeps the **domain/ports stable**, all of this sprint's
  domain additions (commit/transfer/warehouse) land now and remain valid after that adapter swap. The gated
  inventory repository integration suite stays gated on `DATABASE_URL_TEST`.

## 5. Verification (all green)

- **Typecheck:** inventory, `@platform/db`, `apps/admin`, `apps/runtime` — 0 errors.
- **Tests:** inventory **16**, admin **19**, runtime **20**.
- **Architecture:** `pnpm arch` **0 violations** (747 modules).
- **Governance:** `pnpm governance` **0 blocking, 0 warnings**; ratchets advanced, knowledge index regenerated.
- **Duplication:** `jscpd` **2.65%** lines / 2.92% tokens — under the 3.2% budget.
