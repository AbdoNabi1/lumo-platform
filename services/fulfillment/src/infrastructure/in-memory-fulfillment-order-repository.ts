import type { EventContext, OutboxWriter } from "@platform/messaging";
import type { FulfillmentOrder } from "../domain/fulfillment-order";
import type { FulfillmentOrderRepository } from "../domain/fulfillment-order-repository";

export interface InMemoryFulfillmentOrderRepositoryDeps {
  readonly outbox: OutboxWriter;
  readonly context: EventContext;
}

/** In-memory `FulfillmentOrderRepository`. Writes the aggregate's events to the outbox on save. */
export class InMemoryFulfillmentOrderRepository implements FulfillmentOrderRepository {
  private readonly store = new Map<string, FulfillmentOrder>();
  private readonly deps: InMemoryFulfillmentOrderRepositoryDeps;

  constructor(deps: InMemoryFulfillmentOrderRepositoryDeps) {
    this.deps = deps;
  }

  async save(order: FulfillmentOrder, tx?: unknown): Promise<void> {
    this.store.set(order.id.toString(), order);
    await this.deps.outbox.write(order.pullDomainEvents(), this.deps.context, tx);
  }

  async findById(id: string): Promise<FulfillmentOrder | null> {
    return this.store.get(id) ?? null;
  }
}
