import type { EventContext, OutboxWriter } from "@platform/messaging";
import type { Wishlist } from "../domain/wishlist";
import type { WishlistRepository } from "../domain/wishlist-repository";

export interface InMemoryWishlistRepositoryDeps {
  readonly outbox: OutboxWriter;
  readonly context: EventContext;
}

/** In-memory `WishlistRepository`. Writes the aggregate's events to the outbox on save. */
export class InMemoryWishlistRepository implements WishlistRepository {
  private readonly store = new Map<string, Wishlist>();
  private readonly deps: InMemoryWishlistRepositoryDeps;

  constructor(deps: InMemoryWishlistRepositoryDeps) {
    this.deps = deps;
  }

  async save(wishlist: Wishlist, tx?: unknown): Promise<void> {
    this.store.set(wishlist.id.toString(), wishlist);
    await this.deps.outbox.write(wishlist.pullDomainEvents(), this.deps.context, tx);
  }

  async findById(id: string): Promise<Wishlist | null> {
    return this.store.get(id) ?? null;
  }
}
