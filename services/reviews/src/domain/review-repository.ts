import type { Review } from "./review";

/** Persistence port for {@link Review}. Implemented in infrastructure. The optional `tx` scopes the call to the caller's transaction (ADR-0003). */
export interface ReviewRepository {
  save(review: Review, tx?: unknown): Promise<void>;
  findById(id: string, tx?: unknown): Promise<Review | null>;
  findByCustomerAndProduct(
    customerRef: string,
    productRef: string,
    tx?: unknown,
  ): Promise<Review | null>;
}
