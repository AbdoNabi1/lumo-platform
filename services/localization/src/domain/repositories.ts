import type { Locale } from "./locale";
import type { TranslationSet } from "./translation-set";

/** Persists locales (the tenant locale registry). Tenant-scoped, optimistic-locked, same-tx outbox. */
export interface LocaleRepository {
  save(locale: Locale, tx?: unknown): Promise<void>;
  findByCode(code: string, tx?: unknown): Promise<Locale | null>;
}

/** Persists translation sets with their entries + fallback chain. Tenant-scoped, optimistic-locked, same-tx outbox. */
export interface TranslationSetRepository {
  save(set: TranslationSet, tx?: unknown): Promise<void>;
  findByKey(key: string, tx?: unknown): Promise<TranslationSet | null>;
}
