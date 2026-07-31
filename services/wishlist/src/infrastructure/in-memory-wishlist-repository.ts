import type { EventContext, OutboxWriter } from "@platform/messaging";
import type { Wishlist } from "../domain/wishlist";
import type { WishlistRepository } from "../domain/wishlist-repository";

export interface InMemoryWishlistRepositoryDeps {
  readonly outbox: OutboxWriter;
  readonly context: EventContext;
}

/** In-memory `WishlistRepository`. Persists the aggregate and writes events to the outbox on save. */
export class InMemoryWishlistRepository implements WishlistRepository {
  private readonly store = new Map<string, Wishlist>();
  private readonly outbox: OutboxWriter;
  private readonly context: EventContext;

  constructor(deps: InMemoryWishlistRepositoryDeps) {
    this.outbox = deps.outbox;
    this.context = deps.context;
  }

  async save(wishlist: Wishlist, tx?: unknown): Promise<void> {
    this.store.set(wishlist.id.toString(), wishlist);
    await this.outbox.write(wishlist.pullDomainEvents(), this.context, tx);
  }

  async findById(id: string): Promise<Wishlist | null> {
    return this.store.get(id) ?? null;
  }

  async findByCustomerRef(customerRef: string): Promise<Wishlist | null> {
    for (const wishlist of this.store.values()) {
      if (wishlist.customerRef === customerRef) return wishlist;
    }
    return null;
  }
}
