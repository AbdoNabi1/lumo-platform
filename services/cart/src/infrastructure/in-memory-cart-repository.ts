import type { EventContext, OutboxWriter } from "@platform/messaging";
import type { Cart } from "../domain/cart";
import type { CartRepository } from "../domain/cart-repository";

export interface InMemoryCartRepositoryDeps {
  readonly outbox: OutboxWriter;
  readonly context: EventContext;
}

/** In-memory `CartRepository`. Persists the aggregate and writes its events to the outbox on save. */
export class InMemoryCartRepository implements CartRepository {
  private readonly store = new Map<string, Cart>();
  private readonly outbox: OutboxWriter;
  private readonly context: EventContext;

  constructor(deps: InMemoryCartRepositoryDeps) {
    this.outbox = deps.outbox;
    this.context = deps.context;
  }

  async save(cart: Cart, tx?: unknown): Promise<void> {
    this.store.set(cart.id.toString(), cart);
    await this.outbox.write(cart.pullDomainEvents(), this.context, tx);
  }

  async findById(id: string): Promise<Cart | null> {
    return this.store.get(id) ?? null;
  }

  /** Last matching entry in insertion order wins when more than one exists (see the port doc comment). */
  async findBySessionRef(sessionRef: string): Promise<Cart | null> {
    let match: Cart | null = null;
    for (const candidate of this.store.values()) {
      if (candidate.sessionRef === sessionRef && candidate.status === "active") {
        match = candidate;
      }
    }
    return match;
  }
}
