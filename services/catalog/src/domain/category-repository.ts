import type { Category } from "./category";

/** Persistence port for {@link Category}. Implemented in infrastructure. The optional `tx` scopes the call to the caller's transaction (ADR-0003). */
export interface CategoryRepository {
  save(category: Category, tx?: unknown): Promise<void>;
  findById(id: string, tx?: unknown): Promise<Category | null>;
}
