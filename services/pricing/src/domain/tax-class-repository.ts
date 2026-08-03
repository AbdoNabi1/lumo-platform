import type { CursorPage, Paginated } from "@platform/types";
import type { TaxClass } from "./tax-class";

/**
 * Persistence port for {@link TaxClass}. `findByCode` enforces per-tenant code uniqueness (ADR-0003 tx).
 * `list` reuses `@platform/repository`'s cursor pagination (Sprint 7.0 gap-only enrichment).
 */
export interface TaxClassRepository {
  save(taxClass: TaxClass, tx?: unknown): Promise<void>;
  findById(id: string, tx?: unknown): Promise<TaxClass | null>;
  findByCode(code: string, tx?: unknown): Promise<TaxClass | null>;
  list(page: CursorPage, tx?: unknown): Promise<Paginated<TaxClass>>;
}
