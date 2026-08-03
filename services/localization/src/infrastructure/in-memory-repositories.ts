import type { EventContext, OutboxWriter } from "@platform/messaging";
import type { Locale } from "../domain/locale";
import type { LocaleRepository, TranslationSetRepository } from "../domain/repositories";
import type { TranslationSet } from "../domain/translation-set";

export interface InMemoryLocalizationRepositoryDeps {
  readonly outbox: OutboxWriter;
  readonly context: EventContext;
}

/** In-memory `LocaleRepository`. Writes the aggregate's events to the outbox on save; indexes by code. */
export class InMemoryLocaleRepository implements LocaleRepository {
  private readonly store = new Map<string, Locale>();
  private readonly deps: InMemoryLocalizationRepositoryDeps;

  constructor(deps: InMemoryLocalizationRepositoryDeps) {
    this.deps = deps;
  }

  async save(locale: Locale, tx?: unknown): Promise<void> {
    this.store.set(locale.code.value, locale);
    await this.deps.outbox.write(locale.pullDomainEvents(), this.deps.context, tx);
  }

  async findByCode(code: string): Promise<Locale | null> {
    return this.store.get(code) ?? null;
  }
}

/** In-memory `TranslationSetRepository`. Writes the aggregate's events to the outbox on save; indexes by key. */
export class InMemoryTranslationSetRepository implements TranslationSetRepository {
  private readonly store = new Map<string, TranslationSet>();
  private readonly deps: InMemoryLocalizationRepositoryDeps;

  constructor(deps: InMemoryLocalizationRepositoryDeps) {
    this.deps = deps;
  }

  async save(set: TranslationSet, tx?: unknown): Promise<void> {
    this.store.set(set.key, set);
    await this.deps.outbox.write(set.pullDomainEvents(), this.deps.context, tx);
  }

  async findByKey(key: string): Promise<TranslationSet | null> {
    return this.store.get(key) ?? null;
  }
}
