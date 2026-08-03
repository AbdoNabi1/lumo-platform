import type { EventContext, OutboxWriter } from "@platform/messaging";
import {
  buildPaginatedPage,
  type CursorPage,
  decodeCursor,
  normalizePageSize,
} from "@platform/repository";
import type { Paginated } from "@platform/types";
import type { Price } from "../domain/price";
import type { PriceRepository } from "../domain/price-repository";

export interface InMemoryPriceRepositoryDeps {
  readonly outbox: OutboxWriter;
  readonly context: EventContext;
}

/** In-memory `PriceRepository`. Persists the aggregate and writes its events to the outbox on save. */
export class InMemoryPriceRepository implements PriceRepository {
  private readonly store = new Map<string, Price>();
  private readonly outbox: OutboxWriter;
  private readonly context: EventContext;

  constructor(deps: InMemoryPriceRepositoryDeps) {
    this.outbox = deps.outbox;
    this.context = deps.context;
  }

  async save(price: Price, tx?: unknown): Promise<void> {
    this.store.set(price.id.toString(), price);
    await this.outbox.write(price.pullDomainEvents(), this.context, tx);
  }

  async findById(id: string): Promise<Price | null> {
    return this.store.get(id) ?? null;
  }

  async findByProduct(productId: string, currency: string): Promise<readonly Price[]> {
    return [...this.store.values()].filter(
      (price) => price.product.value === productId && price.amount.currency === currency,
    );
  }

  async list(page: CursorPage): Promise<Paginated<Price>> {
    const first = normalizePageSize(page.first);
    const sorted = [...this.store.values()].sort((a, b) =>
      a.id.toString().localeCompare(b.id.toString()),
    );
    const after = page.after !== undefined ? decodeCursor(page.after) : undefined;
    const filtered = after !== undefined ? sorted.filter((p) => p.id.toString() > after) : sorted;
    return buildPaginatedPage(filtered.slice(0, first + 1), first, (p) => p.id.toString());
  }
}
