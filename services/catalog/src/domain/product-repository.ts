import type { CursorPage, Paginated } from "@platform/types";
import type { Product } from "./product";

/**
 * Persistence port for {@link Product}. Implemented in infrastructure. The optional `tx` scopes the
 * call to the caller's transaction (ADR-0003). `delete` is a soft-delete: it takes the aggregate
 * (post `.delete()`, so its `deleted` domain event is in the outbox batch) and CAS-guards on its
 * `version`, mirroring `save`.
 */
export interface ProductRepository {
  save(product: Product, tx?: unknown): Promise<void>;
  delete(product: Product, tx?: unknown): Promise<void>;
  findById(id: string, tx?: unknown): Promise<Product | null>;
  findBySku(sku: string, tx?: unknown): Promise<Product | null>;
  findBySlug(slug: string, tx?: unknown): Promise<Product | null>;
  list(page: CursorPage, tx?: unknown): Promise<Paginated<Product>>;
  search(query: string, page: CursorPage, tx?: unknown): Promise<Paginated<Product>>;
}
