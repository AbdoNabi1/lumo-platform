import type { EventContext, OutboxWriter } from "@platform/messaging";
import {
  buildPaginatedPage,
  type CursorPage,
  decodeCursor,
  normalizePageSize,
} from "@platform/repository";
import type { Paginated } from "@platform/types";
import type { PricingRule } from "../domain/pricing-rule";
import type { PricingRuleRepository } from "../domain/pricing-rule-repository";
import type { TaxClass } from "../domain/tax-class";
import type { TaxClassRepository } from "../domain/tax-class-repository";

export interface InMemoryRegistryDeps {
  readonly outbox: OutboxWriter;
  readonly context: EventContext;
}

/** In-memory `TaxClassRepository`. Writes the aggregate's events to the outbox on save. */
export class InMemoryTaxClassRepository implements TaxClassRepository {
  private readonly store = new Map<string, TaxClass>();
  private readonly deps: InMemoryRegistryDeps;
  constructor(deps: InMemoryRegistryDeps) {
    this.deps = deps;
  }

  async save(taxClass: TaxClass, tx?: unknown): Promise<void> {
    this.store.set(taxClass.id.toString(), taxClass);
    await this.deps.outbox.write(taxClass.pullDomainEvents(), this.deps.context, tx);
  }

  async findById(id: string): Promise<TaxClass | null> {
    return this.store.get(id) ?? null;
  }

  async findByCode(code: string): Promise<TaxClass | null> {
    for (const taxClass of this.store.values()) {
      if (taxClass.code === code) return taxClass;
    }
    return null;
  }

  async list(page: CursorPage): Promise<Paginated<TaxClass>> {
    const first = normalizePageSize(page.first);
    const sorted = [...this.store.values()].sort((a, b) =>
      a.id.toString().localeCompare(b.id.toString()),
    );
    const after = page.after !== undefined ? decodeCursor(page.after) : undefined;
    const filtered = after !== undefined ? sorted.filter((t) => t.id.toString() > after) : sorted;
    return buildPaginatedPage(filtered.slice(0, first + 1), first, (t) => t.id.toString());
  }
}

/** In-memory `PricingRuleRepository`. */
export class InMemoryPricingRuleRepository implements PricingRuleRepository {
  private readonly store = new Map<string, PricingRule>();
  private readonly deps: InMemoryRegistryDeps;
  constructor(deps: InMemoryRegistryDeps) {
    this.deps = deps;
  }

  async save(rule: PricingRule, tx?: unknown): Promise<void> {
    this.store.set(rule.id.toString(), rule);
    await this.deps.outbox.write(rule.pullDomainEvents(), this.deps.context, tx);
  }

  async findById(id: string): Promise<PricingRule | null> {
    return this.store.get(id) ?? null;
  }

  async list(page: CursorPage): Promise<Paginated<PricingRule>> {
    const first = normalizePageSize(page.first);
    const sorted = [...this.store.values()].sort((a, b) =>
      a.id.toString().localeCompare(b.id.toString()),
    );
    const after = page.after !== undefined ? decodeCursor(page.after) : undefined;
    const filtered = after !== undefined ? sorted.filter((r) => r.id.toString() > after) : sorted;
    return buildPaginatedPage(filtered.slice(0, first + 1), first, (r) => r.id.toString());
  }
}
