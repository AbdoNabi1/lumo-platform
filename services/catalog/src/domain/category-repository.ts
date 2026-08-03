import type { CursorPage, Paginated } from "@platform/types";
import type { Category } from "./category";

/**
 * Persistence port for {@link Category}. Implemented in infrastructure. The optional `tx` scopes the
 * call to the caller's transaction (ADR-0003). `delete` mirrors {@link ProductRepository}'s (CAS,
 * takes the post-`.delete()` aggregate).
 */
export interface CategoryRepository {
  save(category: Category, tx?: unknown): Promise<void>;
  delete(category: Category, tx?: unknown): Promise<void>;
  findById(id: string, tx?: unknown): Promise<Category | null>;
  findBySlug(slug: string, tx?: unknown): Promise<Category | null>;
  list(page: CursorPage, tx?: unknown): Promise<Paginated<Category>>;
  search(query: string, page: CursorPage, tx?: unknown): Promise<Paginated<Category>>;
}
