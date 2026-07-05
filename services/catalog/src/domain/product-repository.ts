import type { Product } from "./product";

/** Persistence port for {@link Product}. Implemented in infrastructure. The optional `tx` scopes the call to the caller's transaction (ADR-0003). */
export interface ProductRepository {
  save(product: Product, tx?: unknown): Promise<void>;
  findById(id: string, tx?: unknown): Promise<Product | null>;
}
