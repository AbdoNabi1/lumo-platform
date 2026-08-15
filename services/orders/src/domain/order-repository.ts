import type { CursorPage, Paginated } from "@platform/types";
import type { Order } from "./order";

/** Persistence port for {@link Order}. Implemented in infrastructure. The optional `tx` scopes the call to the caller's transaction (ADR-0003). */
export interface OrderRepository {
  save(order: Order, tx?: unknown): Promise<void>;
  findById(id: string, tx?: unknown): Promise<Order | null>;
  /** Cursor page, most-recently-placed first (id is UUIDv7 — time-ordered, D-022). */
  list(page: CursorPage, tx?: unknown): Promise<Paginated<Order>>;
}
