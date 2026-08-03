import type { CursorPage, Paginated } from "@platform/types";
import type { Brand } from "./brand";

/**
 * Persistence port for {@link Brand}. Implemented in infrastructure. The optional `tx` scopes the
 * call to the caller's transaction (ADR-0003). `delete` mirrors `ProductRepository`'s (CAS, takes
 * the post-`.delete()` aggregate).
 */
export interface BrandRepository {
  save(brand: Brand, tx?: unknown): Promise<void>;
  delete(brand: Brand, tx?: unknown): Promise<void>;
  findById(id: string, tx?: unknown): Promise<Brand | null>;
  findBySlug(slug: string, tx?: unknown): Promise<Brand | null>;
  list(page: CursorPage, tx?: unknown): Promise<Paginated<Brand>>;
  search(query: string, page: CursorPage, tx?: unknown): Promise<Paginated<Brand>>;
}
