import type { EventContext, OutboxWriter } from "@platform/messaging";
import { buildPaginatedPage, normalizePageSize } from "@platform/repository";
import type { CursorPage, Paginated } from "@platform/types";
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
    const price = this.store.get(id) ?? null;
    return price !== null && price.deleted ? null : price;
  }

  async delete(price: Price, tx?: unknown): Promise<void> {
    await this.save(price, tx);
  }

  async list(page: CursorPage): Promise<Paginated<Price>> {
    const limit = normalizePageSize(page.first);
    const all = [...this.store.values()]
      .filter((p) => !p.deleted)
      .sort((a, b) => a.id.toString().localeCompare(b.id.toString()));
    const after = page.after;
    const startIndex =
      after === undefined ? 0 : all.findIndex((p) => p.id.toString() === after) + 1;
    const rows = all.slice(startIndex, startIndex + limit + 1);
    return buildPaginatedPage(rows, limit, (p) => p.id.toString());
  }
}
