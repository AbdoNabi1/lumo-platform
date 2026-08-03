import { AggregateRoot, BusinessRuleError, UniqueEntityId } from "@platform/domain";
import { LocalizationTransitioned, type LocalizationEventName } from "./events/localization-transitioned.event";
import { Translation } from "./translation";
import type { TranslationStatusValue } from "./value-objects/translation-status";

interface TranslationSetProps {
  readonly key: string;
  readonly defaultLocaleRef: string;
  /** Ordered fallback chain of locale refs (most-specific → most-general). */
  fallbackChain: string[];
  readonly translations: Translation[];
}

/**
 * A translation set — a namespaced bundle of translation entries (path × locale) plus a fallback chain. Owns
 * translations for its key. Resolution walks the requested locale then the fallback chain. Localized pages /
 * components / SEO reference these by ref; no other context stores translations.
 */
export class TranslationSet extends AggregateRoot<TranslationSetProps> {
  static create(id: UniqueEntityId, key: string, defaultLocaleRef: string, eventId: string, occurredAt: Date): TranslationSet {
    if (key.trim().length === 0) throw new BusinessRuleError("A translation set needs a key");
    if (defaultLocaleRef.trim().length === 0) throw new BusinessRuleError("A translation set needs a default locale");
    const set = new TranslationSet({ key: key.trim(), defaultLocaleRef: defaultLocaleRef.trim(), fallbackChain: [defaultLocaleRef.trim()], translations: [] }, id);
    set.emit("localization.translation_set.created", eventId, occurredAt);
    return set;
  }

  static reconstitute(
    id: UniqueEntityId,
    base: { readonly key: string; readonly defaultLocaleRef: string; readonly fallbackChain: readonly string[]; readonly version: number },
    extras: { readonly translations?: readonly Translation[] } = {},
  ): TranslationSet {
    return new TranslationSet({ key: base.key, defaultLocaleRef: base.defaultLocaleRef, fallbackChain: [...base.fallbackChain], translations: [...(extras.translations ?? [])] }, id, base.version);
  }

  /** Adds or updates a translation entry for a path × locale. */
  upsert(path: string, localeRef: string, value: string, eventId: string, occurredAt: Date): void {
    if (path.trim().length === 0) throw new BusinessRuleError("A translation needs a path");
    const existing = this.find(path, localeRef);
    if (existing !== undefined) {
      existing.setValue(value);
    } else {
      this.props.translations.push(Translation.create(UniqueEntityId.from(`${this.id.toString()}:${localeRef}:${path}`), path.trim(), localeRef, value));
    }
    this.emit("localization.translation_set.updated", eventId, occurredAt);
  }

  /** Advances a translation entry's review lifecycle (draft→translated→reviewed→published). */
  advance(path: string, localeRef: string, to: TranslationStatusValue, eventId: string, occurredAt: Date): void {
    const entry = this.find(path, localeRef);
    if (entry === undefined) throw new BusinessRuleError(`No translation for "${path}" (${localeRef})`);
    if (!entry.advance(to)) throw new BusinessRuleError(`Cannot move translation from "${entry.status.value}" to "${to}"`);
    this.emit("localization.translation_set.updated", eventId, occurredAt);
  }

  /** Sets the ordered fallback chain (locale refs). The default locale is always the final fallback. */
  setFallbackChain(localeRefs: readonly string[], eventId: string, occurredAt: Date): void {
    const chain = [...localeRefs];
    if (!chain.includes(this.props.defaultLocaleRef)) chain.push(this.props.defaultLocaleRef);
    this.props.fallbackChain = chain;
    this.emit("localization.translation_set.fallback_set", eventId, occurredAt);
  }

  /** Marks the set published (all reviewed entries become published). Idempotent + replay-safe. */
  publish(eventId: string, occurredAt: Date): void {
    for (const entry of this.props.translations) {
      if (entry.status.value === "reviewed") entry.advance("published");
    }
    this.emit("localization.translation_set.published", eventId, occurredAt);
  }

  /** Resolves a path for a locale, walking the fallback chain. Pure query — emits nothing. */
  resolve(path: string, localeRef: string): string | null {
    const order = [localeRef, ...this.props.fallbackChain.filter((l) => l !== localeRef)];
    for (const loc of order) {
      const entry = this.find(path, loc);
      if (entry !== undefined) return entry.value;
    }
    return null;
  }

  get key(): string { return this.props.key; }
  get defaultLocaleRef(): string { return this.props.defaultLocaleRef; }
  get fallbackChain(): readonly string[] { return this.props.fallbackChain; }
  get translations(): readonly Translation[] { return this.props.translations; }

  private find(path: string, localeRef: string): Translation | undefined {
    return this.props.translations.find((t) => t.path === path.trim() && t.localeRef === localeRef);
  }

  private emit(event: LocalizationEventName, eventId: string, occurredAt: Date): void {
    this.addDomainEvent(new LocalizationTransitioned({ eventId, aggregateId: this.id, occurredAt }, { aggregateId: this.id.toString(), aggregate: "translation_set", key: this.props.key, event, status: "active" }));
  }
}
