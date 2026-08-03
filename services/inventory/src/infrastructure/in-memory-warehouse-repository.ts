import type { EventContext, OutboxWriter } from "@platform/messaging";
import {
  buildPaginatedPage,
  type CursorPage,
  decodeCursor,
  normalizePageSize,
} from "@platform/repository";
import type { Paginated } from "@platform/types";
import type { Warehouse } from "../domain/warehouse";
import type { WarehouseRepository } from "../domain/warehouse-repository";

export interface InMemoryWarehouseRepositoryDeps {
  readonly outbox: OutboxWriter;
  readonly context: EventContext;
}

/** In-memory `WarehouseRepository`. Writes the aggregate's events to the outbox on save. */
export class InMemoryWarehouseRepository implements WarehouseRepository {
  private readonly store = new Map<string, Warehouse>();
  private readonly deps: InMemoryWarehouseRepositoryDeps;

  constructor(deps: InMemoryWarehouseRepositoryDeps) {
    this.deps = deps;
  }

  async save(warehouse: Warehouse, tx?: unknown): Promise<void> {
    this.store.set(warehouse.id.toString(), warehouse);
    await this.deps.outbox.write(warehouse.pullDomainEvents(), this.deps.context, tx);
  }

  async findById(id: string): Promise<Warehouse | null> {
    return this.store.get(id) ?? null;
  }

  async findByCode(code: string): Promise<Warehouse | null> {
    for (const warehouse of this.store.values()) {
      if (warehouse.code === code) return warehouse;
    }
    return null;
  }

  async list(page: CursorPage): Promise<Paginated<Warehouse>> {
    const first = normalizePageSize(page.first);
    const sorted = [...this.store.values()].sort((a, b) =>
      a.id.toString().localeCompare(b.id.toString()),
    );
    const after = page.after !== undefined ? decodeCursor(page.after) : undefined;
    const filtered = after !== undefined ? sorted.filter((w) => w.id.toString() > after) : sorted;
    return buildPaginatedPage(filtered.slice(0, first + 1), first, (w) => w.id.toString());
  }
}
