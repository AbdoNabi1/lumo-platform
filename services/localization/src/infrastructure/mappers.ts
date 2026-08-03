import { UniqueEntityId } from "@platform/domain";
import { Locale, type LocaleStatus, type TextDirection } from "../domain/locale";
import { Translation } from "../domain/translation";
import { TranslationSet } from "../domain/translation-set";
import { LocaleCode } from "../domain/value-objects/locale-code";
import type { TranslationStatusValue } from "../domain/value-objects/translation-status";

export interface LocaleRow {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly direction: string;
  readonly status: string;
  readonly isDefault: boolean;
  readonly version: number;
}

export interface TranslationSetRow {
  readonly id: string;
  readonly key: string;
  readonly defaultLocaleRef: string;
  readonly fallbackChain: unknown;
  readonly translations: unknown;
  readonly version: number;
}

interface StoredTranslation { readonly id: string; readonly path: string; readonly localeRef: string; readonly value: string; readonly status: TranslationStatusValue }

function toArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function toStringArray(value: unknown): string[] {
  return toArray(value).filter((v): v is string => typeof v === "string");
}

/** Persistence ↔ aggregate mapping for {@link Locale}. */
export class LocaleMapper {
  static toDomain(row: LocaleRow): Locale {
    return Locale.reconstitute(UniqueEntityId.from(row.id), { code: LocaleCode.from(row.code), name: row.name, direction: row.direction as TextDirection, status: row.status as LocaleStatus, isDefault: row.isDefault, version: row.version });
  }

  static toRow(locale: Locale, tenantId: string) {
    return { id: locale.id.toString(), tenantId, version: 1, code: locale.code.value, ...LocaleMapper.fields(locale) };
  }

  static toUpdate(locale: Locale) {
    return LocaleMapper.fields(locale);
  }

  private static fields(locale: Locale) {
    return { name: locale.name, direction: locale.direction, status: locale.status, isDefault: locale.isDefault };
  }
}

/** Persistence ↔ aggregate mapping for {@link TranslationSet}. */
export class TranslationSetMapper {
  static toDomain(row: TranslationSetRow): TranslationSet {
    const translations = toArray(row.translations).map((raw) => {
      const t = raw as StoredTranslation;
      return Translation.reconstitute(UniqueEntityId.from(t.id), { path: t.path, localeRef: t.localeRef, value: t.value, status: t.status });
    });
    return TranslationSet.reconstitute(UniqueEntityId.from(row.id), { key: row.key, defaultLocaleRef: row.defaultLocaleRef, fallbackChain: toStringArray(row.fallbackChain), version: row.version }, { translations });
  }

  static toRow(set: TranslationSet, tenantId: string) {
    return { id: set.id.toString(), tenantId, version: 1, key: set.key, defaultLocaleRef: set.defaultLocaleRef, ...TranslationSetMapper.fields(set) };
  }

  static toUpdate(set: TranslationSet) {
    return TranslationSetMapper.fields(set);
  }

  private static fields(set: TranslationSet) {
    return {
      fallbackChain: [...set.fallbackChain],
      translations: set.translations.map((t) => ({ id: t.id.toString(), path: t.path, localeRef: t.localeRef, value: t.value, status: t.status.value })),
    };
  }
}
