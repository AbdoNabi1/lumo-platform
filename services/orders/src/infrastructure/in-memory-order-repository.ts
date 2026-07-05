import type { EventContext, OutboxWriter } from "@platform/messaging";
import type { Order } from "../domain/order";
import type { OrderRepository } from "../domain/order-repository";

export interface InMemoryOrderRepositoryDeps {
  readonly outbox: OutboxWriter;
  readonly context: EventContext;
}

/** In-memory `OrderRepository`. Persists the aggregate and writes its events to the outbox on save. */
export class InMemoryOrderRepository implements OrderRepository {
  private readonly store = new Map<string, Order>();
  private readonly outbox: OutboxWriter;
  private readonly context: EventContext;

  constructor(deps: InMemoryOrderRepositoryDeps) {
    this.outbox = deps.outbox;
    this.context = deps.context;
  }

  async save(order: Order, tx?: unknown): Promise<void> {
    this.store.set(order.id.toString(), order);
    await this.outbox.write(order.pullDomainEvents(), this.context, tx);
  }

  async findById(id: string): Promise<Order | null> {
    return this.store.get(id) ?? null;
  }
}
