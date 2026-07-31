import type { CursorPage, Paginated } from "@platform/types";
import type { Price } from "./price";

/** Persistence port for {@link Price}. Implemented in infrastructure. The optional `tx` scopes the call to the caller's transaction (ADR-0003). */
export interface PriceRepository {
  save(price: Price, tx?: unknown): Promise<void>;
  findById(id: string, tx?: unknown): Promise<Price | null>;
  /** Persists a price already marked deleted (via `Price.delete`) — same shape as `save` (Sprint 7.0). */
  delete(price: Price, tx?: unknown): Promise<void>;
  /** Cursor-paginated listing (Sprint 7.0). No `search` — no free-text field exists on `Price`. */
  list(page: CursorPage, tx?: unknown): Promise<Paginated<Price>>;
}
