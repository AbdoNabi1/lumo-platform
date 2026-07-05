import type { Price } from "./price";

/** Persistence port for {@link Price}. Implemented in infrastructure. The optional `tx` scopes the call to the caller's transaction (ADR-0003). */
export interface PriceRepository {
  save(price: Price, tx?: unknown): Promise<void>;
  findById(id: string, tx?: unknown): Promise<Price | null>;
}
