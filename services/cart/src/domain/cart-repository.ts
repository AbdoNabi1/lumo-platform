import type { Cart } from "./cart";

/** Persistence port for {@link Cart}. Implemented in infrastructure. The optional `tx` scopes the call to the caller's transaction (ADR-0003). */
export interface CartRepository {
  save(cart: Cart, tx?: unknown): Promise<void>;
  findById(id: string, tx?: unknown): Promise<Cart | null>;
}
