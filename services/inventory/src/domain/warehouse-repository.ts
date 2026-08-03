import type { CursorPage, Paginated } from "@platform/types";
import type { Warehouse } from "./warehouse";

/**
 * Persistence port for {@link Warehouse}. Implemented in infrastructure. The optional `tx` scopes the
 * call to the caller's transaction (ADR-0003). `findByCode` enforces the per-tenant code uniqueness.
 * `list` reuses `@platform/repository`'s cursor pagination (Sprint 7.0 gap-only enrichment). No
 * `delete`: deactivation is already modeled via `Warehouse.active`/`deactivate()` (avoids two
 * competing lifecycle concepts on the same aggregate).
 */
export interface WarehouseRepository {
  save(warehouse: Warehouse, tx?: unknown): Promise<void>;
  findById(id: string, tx?: unknown): Promise<Warehouse | null>;
  findByCode(code: string, tx?: unknown): Promise<Warehouse | null>;
  list(page: CursorPage, tx?: unknown): Promise<Paginated<Warehouse>>;
}
