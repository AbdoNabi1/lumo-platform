import { AggregateRoot, BusinessRuleError, type UniqueEntityId } from "@platform/domain";
import { IndexTransitioned, type SearchEventName } from "./events/index-transitioned.event";
import { canTransitionIndex, IndexStatus, type IndexStatusValue } from "./value-objects/index-status";
import type { SearchSuggestion, Synonym } from "./value-objects/index-config";

interface SearchIndexProps {
  readonly indexKey: string;
  status: IndexStatus;
  readonly facetFields: readonly string[];
  readonly sortableFields: readonly string[];
  readonly synonyms: Synonym[];
  readonly suggestions: SearchSuggestion[];
  documentCount: number;
}

/**
 * The search-index aggregate — the ONE searchable projection's config + lifecycle (ADR-0020). Search owns the
 * index (synonyms, facets, sortable fields, suggestions, document count) and NOTHING about products (Catalog is
 * the source of truth). Documents are **snapshots** projected asynchronously through the outbound index provider
 * port; the aggregate records the fact + count. It calculates no pricing and modifies no order.
 */
export class SearchIndex extends AggregateRoot<SearchIndexProps> {
  static create(id: UniqueEntityId, indexKey: string, config: { readonly facetFields?: readonly string[]; readonly sortableFields?: readonly string[] }, eventId: string, occurredAt: Date): SearchIndex {
    if (indexKey.trim().length === 0) throw new BusinessRuleError("A search index needs a key");
    const index = new SearchIndex(
      { indexKey, status: IndexStatus.active(), facetFields: [...(config.facetFields ?? [])], sortableFields: [...(config.sortableFields ?? [])], synonyms: [], suggestions: [], documentCount: 0 },
      id,
    );
    index.emit("search.index.created", eventId, occurredAt);
    return index;
  }

  /** Rebuilds a persisted index — no events, `version` carried (ADR-0003, G-12). */
  static reconstitute(
    id: UniqueEntityId,
    base: { readonly indexKey: string; readonly status: IndexStatus; readonly facetFields: readonly string[]; readonly sortableFields: readonly string[]; readonly documentCount: number; readonly version: number },
    extras: { readonly synonyms?: readonly Synonym[]; readonly suggestions?: readonly SearchSuggestion[] } = {},
  ): SearchIndex {
    return new SearchIndex(
      { indexKey: base.indexKey, status: base.status, facetFields: [...base.facetFields], sortableFields: [...base.sortableFields], synonyms: [...(extras.synonyms ?? [])], suggestions: [...(extras.suggestions ?? [])], documentCount: base.documentCount },
      id,
      base.version,
    );
  }

  /** Records that a product snapshot was indexed (via the provider port). `created` ⇒ a new doc (count++). */
  recordIndexed(productRef: string, created: boolean, eventId: string, occurredAt: Date): void {
    if (created) this.props.documentCount += 1;
    this.emit("search.document.indexed", eventId, occurredAt, { productRef });
  }

  /** Records that a product snapshot was removed from the index. `existed` ⇒ decrement the count. */
  recordRemoved(productRef: string, existed: boolean, eventId: string, occurredAt: Date): void {
    if (existed && this.props.documentCount > 0) this.props.documentCount -= 1;
    this.emit("search.document.removed", eventId, occurredAt, { productRef });
  }

  /** Adds/updates a synonym group (merchant write side) — deduped by canonical term. */
  upsertSynonym(synonym: Synonym, eventId: string, occurredAt: Date): void {
    const index = this.props.synonyms.findIndex((s) => s.term === synonym.term);
    if (index >= 0) this.props.synonyms.splice(index, 1, synonym);
    else this.props.synonyms.push(synonym);
    this.emit("search.synonyms.updated", eventId, occurredAt);
  }

  /** Adds/updates an autocomplete suggestion — deduped by term. */
  upsertSuggestion(suggestion: SearchSuggestion, eventId: string, occurredAt: Date): void {
    const index = this.props.suggestions.findIndex((s) => s.term === suggestion.term);
    if (index >= 0) this.props.suggestions.splice(index, 1, suggestion);
    else this.props.suggestions.push(suggestion);
    this.emit("search.suggestion.upserted", eventId, occurredAt);
  }

  /** Logs a search query (query logging / search analytics) — emits an event for Analytics; no PII. */
  logQuery(query: string, resultCount: number, eventId: string, occurredAt: Date): void {
    this.emit("search.query.logged", eventId, occurredAt, { query, resultCount });
  }

  startRebuild(eventId: string, occurredAt: Date): void { this.apply("rebuilding", "search.index.rebuilding", eventId, occurredAt); }
  completeRebuild(eventId: string, occurredAt: Date): void { this.apply("active", "search.index.activated", eventId, occurredAt); }
  enable(eventId: string, occurredAt: Date): void { this.apply("active", "search.index.activated", eventId, occurredAt); }
  disable(eventId: string, occurredAt: Date): void { this.apply("disabled", "search.index.disabled", eventId, occurredAt); }

  get indexKey(): string { return this.props.indexKey; }
  get status(): IndexStatus { return this.props.status; }
  get facetFields(): readonly string[] { return this.props.facetFields; }
  get sortableFields(): readonly string[] { return this.props.sortableFields; }
  get synonyms(): readonly Synonym[] { return this.props.synonyms; }
  get suggestions(): readonly SearchSuggestion[] { return this.props.suggestions; }
  get documentCount(): number { return this.props.documentCount; }

  private apply(to: IndexStatusValue, event: SearchEventName, eventId: string, occurredAt: Date): void {
    if (!canTransitionIndex(this.props.status.value, to)) {
      throw new BusinessRuleError(`Search index cannot transition from "${this.props.status.value}" to "${to}"`);
    }
    this.props.status = IndexStatus.from(to);
    this.emit(event, eventId, occurredAt);
  }

  private emit(event: SearchEventName, eventId: string, occurredAt: Date, extras: { readonly productRef?: string; readonly query?: string; readonly resultCount?: number } = {}): void {
    this.addDomainEvent(
      new IndexTransitioned(
        { eventId, aggregateId: this.id, occurredAt },
        { indexId: this.id.toString(), indexKey: this.props.indexKey, event, status: this.props.status.value, documentCount: this.props.documentCount, ...(extras.productRef !== undefined ? { productRef: extras.productRef } : {}), ...(extras.query !== undefined ? { query: extras.query } : {}), ...(extras.resultCount !== undefined ? { resultCount: extras.resultCount } : {}) },
      ),
    );
  }
}
