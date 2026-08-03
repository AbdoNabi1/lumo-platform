import { DomainEvent, type DomainEventProps } from "@platform/domain";
import type { IndexStatusValue } from "../value-objects/index-status";

/** The canonical integration-event names Search publishes — each a 3-segment `<context>.<aggregate>.<event>`. */
export type SearchEventName =
  | "search.index.created"
  | "search.index.rebuilding"
  | "search.index.activated"
  | "search.index.disabled"
  | "search.document.indexed"
  | "search.document.removed"
  | "search.synonyms.updated"
  | "search.suggestion.upserted"
  | "search.query.logged";

export interface IndexTransitionedData {
  readonly indexId: string;
  readonly indexKey: string;
  readonly event: SearchEventName;
  readonly status: IndexStatusValue;
  readonly documentCount: number;
  /** The product ref of a document-scoped fact, when applicable. */
  readonly productRef?: string;
  /** The query text of a `search.query.logged` fact, when applicable (analytics; no PII). */
  readonly query?: string;
  readonly resultCount?: number;
}

/**
 * Raised on every validated search-index fact (lifecycle, document (un)index, synonyms, suggestion, query log).
 * The translator maps it to the canonical `event` type it carries. Search publishes index facts only — it owns
 * no products (Catalog is the source of truth) and indexes snapshots asynchronously. Analytics consumes these.
 */
export class IndexTransitioned extends DomainEvent {
  readonly eventName = "search.index.transitioned";
  readonly data: IndexTransitionedData;

  constructor(props: DomainEventProps, data: IndexTransitionedData) {
    super(props);
    this.data = data;
  }
}
