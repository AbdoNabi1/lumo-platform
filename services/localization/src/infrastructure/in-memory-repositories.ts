import type { EventContext, OutboxWriter } from "@platform/messaging";
import type { Locale } from "../domain/locale";
import type { LocaleRepository, TranslationSetRepository } from "../domain/repositories";
import type { TranslationSet } from "../domain/translation-set";

export interface InMemoryLocalizationRepositoriesDeps {
  readonly outbox: OutboxWriter;
  readonly context: EventContext;
}

export class InMemoryLocaleRepository implements LocaleRepository {
  private readonly store = new Map<string, Locale>();
  private readonly outbox: OutboxWriter;
  private readonly context: EventContext;

  constructor(deps: InMemoryLocalizationRepositoriesDeps) {
    this.outbox = deps.outbox;
    this.context = deps.context;
  }

  async save(locale: Locale, tx?: unknown): Promise<void> {
    this.store.set(locale.id.toString(), locale);
    await this.outbox.write(locale.pullDomainEvents(), this.context, tx);
  }

  async findById(id: string): Promise<Locale | null> {
    return this.store.get(id) ?? null;
  }

  async findByCode(code: string): Promise<Locale | null> {
    for (const locale of this.store.values()) {
      if (locale.code.value === code) return locale;
    }
    return null;
  }
}

export class InMemoryTranslationSetRepository implements TranslationSetRepository {
  private readonly store = new Map<string, TranslationSet>();
  private readonly outbox: OutboxWriter;
  private readonly context: EventContext;

  constructor(deps: InMemoryLocalizationRepositoriesDeps) {
    this.outbox = deps.outbox;
    this.context = deps.context;
  }

  async save(set: TranslationSet, tx?: unknown): Promise<void> {
    this.store.set(set.id.toString(), set);
    await this.outbox.write(set.pullDomainEvents(), this.context, tx);
  }

  async findById(id: string): Promise<TranslationSet | null> {
    return this.store.get(id) ?? null;
  }

  async findByLocaleAndNamespace(
    localeRef: string,
    namespace: string,
  ): Promise<TranslationSet | null> {
    for (const set of this.store.values()) {
      if (set.localeRef === localeRef && set.namespace === namespace) return set;
    }
    return null;
  }
}
