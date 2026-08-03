import { UniqueEntityId } from "@platform/domain";
import type { Result } from "@platform/types";
import { UnexpectedError } from "@platform/utils";
import { SearchIndex } from "../domain/search-index";
import { SearchSuggestion, Synonym } from "../domain/value-objects/index-config";
import { IndexStatus, type IndexStatusValue } from "../domain/value-objects/index-status";

export interface SearchIndexRow {
  readonly id: string;
  readonly indexKey: string;
  readonly status: string;
  readonly facetFields: unknown;
  readonly sortableFields: unknown;
  readonly synonyms: unknown;
  readonly suggestions: unknown;
  readonly documentCount: number;
  readonly version: number;
}

interface StoredSynonym { readonly term: string; readonly synonyms: readonly string[] }
interface StoredSuggestion { readonly term: string; readonly weight: number }

function must<T>(result: Result<T, { message: string }>, what: string): T {
  if (!result.ok) throw new UnexpectedError(`Corrupt search index row: invalid ${what} (${result.error.message})`);
  return result.value;
}

function toStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
}

function toArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/** Persistence ↔ aggregate mapping for {@link SearchIndex}. Mapping only — no I/O. */
export class SearchIndexMapper {
  static toDomain(row: SearchIndexRow): SearchIndex {
    const synonyms = toArray(row.synonyms).map((raw) => {
      const s = raw as StoredSynonym;
      return must(Synonym.create(s.term, s.synonyms), "synonym");
    });
    const suggestions = toArray(row.suggestions).map((raw) => {
      const s = raw as StoredSuggestion;
      return must(SearchSuggestion.create(s.term, s.weight), "suggestion");
    });
    return SearchIndex.reconstitute(
      UniqueEntityId.from(row.id),
      { indexKey: row.indexKey, status: IndexStatus.from(row.status as IndexStatusValue), facetFields: toStringArray(row.facetFields), sortableFields: toStringArray(row.sortableFields), documentCount: row.documentCount, version: row.version },
      { synonyms, suggestions },
    );
  }

  static toRow(index: SearchIndex, tenantId: string) {
    return { id: index.id.toString(), tenantId, version: 1, indexKey: index.indexKey, ...SearchIndexMapper.fields(index) };
  }

  static toUpdate(index: SearchIndex) {
    return SearchIndexMapper.fields(index);
  }

  private static fields(index: SearchIndex) {
    return {
      status: index.status.value,
      facetFields: [...index.facetFields],
      sortableFields: [...index.sortableFields],
      synonyms: index.synonyms.map((s) => ({ term: s.term, synonyms: [...s.synonyms] })),
      suggestions: index.suggestions.map((s) => ({ term: s.term, weight: s.weight })),
      documentCount: index.documentCount,
    };
  }
}
