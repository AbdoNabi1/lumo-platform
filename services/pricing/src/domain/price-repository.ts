import type { CursorPage, Paginated } from "@platform/types";
import type { Price } from "./price";

/**
 * Persistence port for {@link Price}. Implemented in infrastructure. The optional `tx` scopes the call
 * to the caller's transaction (ADR-0003). `list` reuses `@platform/repository`'s cursor pagination
 * (Sprint 7.0 gap-only enrichment); `delete`/`search` were scoped out for Pricing this sprint — see
 * `docs/platform/COMMERCE_MODEL.md`.
 */
export interface PriceRepository {
  save(price: Price, tx?: unknown): Promise<void>;
  findById(id: string, tx?: unknown): Promise<Price | null>;
  /** Every price row for a product in a currency (any status/window — the caller judges effectiveness). */
  findByProduct(productId: string, currency: string, tx?: unknown): Promise<readonly Price[]>;
  list(page: CursorPage, tx?: unknown): Promise<Paginated<Price>>;
}
