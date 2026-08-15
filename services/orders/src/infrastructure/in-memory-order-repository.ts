import type { EventContext, OutboxWriter } from "@platform/messaging";
import { buildPaginatedPage, decodeCursor, normalizePageSize } from "@platform/repository";
import type { CursorPage, Paginated } from "@platform/types";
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

  /** Most-recently-placed-first cursor page, mirroring `PrismaOrderRepository.list`'s `id desc` ordering. */
  async list(page: CursorPage): Promise<Paginated<Order>> {
    const after = page.after !== undefined ? decodeCursor(page.after) : undefined;
    const limit = normalizePageSize(page.first);
    const sorted = [...this.store.values()].sort((a, b) =>
      a.id.toString() < b.id.toString() ? 1 : -1,
    );
    const remaining =
      after !== undefined ? sorted.filter((order) => order.id.toString() < after) : sorted;
    return buildPaginatedPage(remaining.slice(0, limit + 1), limit, (order) => order.id.toString());
  }
}
