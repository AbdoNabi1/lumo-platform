import type { EventContext, OutboxWriter } from "@platform/messaging";
import {
  buildPaginatedPage,
  type CursorPage,
  decodeCursor,
  normalizePageSize,
} from "@platform/repository";
import type { Paginated } from "@platform/types";
import type { PriceList } from "../domain/price-list";
import type { PriceListRepository } from "../domain/price-list-repository";

export interface InMemoryPriceListRepositoryDeps {
  readonly outbox: OutboxWriter;
  readonly context: EventContext;
}

/**
 * In-memory `PriceListRepository`. Uses the same outbox-on-save pattern for uniformity; price lists
 * currently raise no events, so the outbox write is a no-op until they do.
 */
export class InMemoryPriceListRepository implements PriceListRepository {
  private readonly store = new Map<string, PriceList>();
  private readonly outbox: OutboxWriter;
  private readonly context: EventContext;

  constructor(deps: InMemoryPriceListRepositoryDeps) {
    this.outbox = deps.outbox;
    this.context = deps.context;
  }

  async save(priceList: PriceList, tx?: unknown): Promise<void> {
    this.store.set(priceList.id.toString(), priceList);
    await this.outbox.write(priceList.pullDomainEvents(), this.context, tx);
  }

  async findById(id: string): Promise<PriceList | null> {
    return this.store.get(id) ?? null;
  }

  async list(page: CursorPage): Promise<Paginated<PriceList>> {
    const first = normalizePageSize(page.first);
    const sorted = [...this.store.values()].sort((a, b) =>
      a.id.toString().localeCompare(b.id.toString()),
    );
    const after = page.after !== undefined ? decodeCursor(page.after) : undefined;
    const filtered = after !== undefined ? sorted.filter((p) => p.id.toString() > after) : sorted;
    return buildPaginatedPage(filtered.slice(0, first + 1), first, (p) => p.id.toString());
  }
}
