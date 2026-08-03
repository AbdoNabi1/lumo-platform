import type { UseCase } from "@platform/application";
import type { Clock, IdGenerator } from "@platform/contracts";
import { isDomainError, UniqueEntityId } from "@platform/domain";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, BusinessRuleError, NotFoundError } from "@platform/utils";
import { SearchIndex } from "../domain/search-index";
import type { SearchIndexRepository } from "../domain/search-index-repository";
import { SearchSuggestion, Synonym } from "../domain/value-objects/index-config";
import { SearchDocument } from "../domain/value-objects/search-document";
import type { IndexProviderPort } from "./ports";

export interface IndexOutput {
  readonly indexId: string;
  readonly status: string;
  readonly documentCount: number;
}

export interface SearchDeps {
  readonly indexes: SearchIndexRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
}

function present(index: SearchIndex): IndexOutput {
  return { indexId: index.id.toString(), status: index.status.value, documentCount: index.documentCount };
}

export interface CreateIndexInput {
  readonly indexKey: string;
  readonly facetFields?: readonly string[];
  readonly sortableFields?: readonly string[];
}

/** Creates a search index (idempotent per key). */
export class CreateIndex implements UseCase<CreateIndexInput, IndexOutput, DomainError> {
  constructor(private readonly deps: SearchDeps) {}
  async execute(input: CreateIndexInput): Promise<Result<IndexOutput, DomainError>> {
    return this.deps.unitOfWork.run<Result<IndexOutput, DomainError>>(async (tx) => {
      const existing = await this.deps.indexes.findByKey(input.indexKey, tx);
      if (existing !== null) return ok(present(existing)); // idempotent create
      const id = UniqueEntityId.from(this.deps.idGenerator.generate());
      let index: SearchIndex;
      try {
        index = SearchIndex.create(id, input.indexKey, { ...(input.facetFields !== undefined ? { facetFields: input.facetFields } : {}), ...(input.sortableFields !== undefined ? { sortableFields: input.sortableFields } : {}) }, this.deps.idGenerator.generate(), this.deps.clock.now());
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }
      await this.deps.indexes.save(index, tx);
      return ok(present(index));
    });
  }
}

async function withIndexByKey(deps: SearchDeps, indexKey: string, apply: (i: SearchIndex) => void | Promise<void>): Promise<Result<IndexOutput, DomainError>> {
  return deps.unitOfWork.run<Result<IndexOutput, DomainError>>(async (tx) => {
    const index = await deps.indexes.findByKey(indexKey, tx);
    if (index === null) return err(new NotFoundError("Search index not found"));
    try {
      await apply(index);
    } catch (error) {
      if (isDomainError(error)) return err(error);
      throw error;
    }
    await deps.indexes.save(index, tx);
    return ok(present(index));
  });
}

export interface IndexDocumentDeps extends SearchDeps {
  readonly provider: IndexProviderPort;
}
export interface IndexProductInput {
  readonly indexKey: string;
  readonly productRef: string;
  readonly title: string;
  readonly tokens?: readonly string[];
  readonly facets?: Readonly<Record<string, string>>;
}

/**
 * Indexes a product **snapshot** — asynchronously projecting it into the search backend via the provider port
 * (idempotent upsert), then recording the fact on the index. Search never reads the product from Catalog; the
 * snapshot is supplied by the caller/CDC. Catalog remains the source of truth.
 */
export class IndexProduct implements UseCase<IndexProductInput, IndexOutput, DomainError> {
  constructor(private readonly deps: IndexDocumentDeps) {}
  async execute(input: IndexProductInput): Promise<Result<IndexOutput, DomainError>> {
    const document = SearchDocument.create(input.productRef, input.title, { ...(input.tokens !== undefined ? { tokens: input.tokens } : {}), ...(input.facets !== undefined ? { facets: input.facets } : {}) });
    if (!document.ok) return err(document.error);
    const found = await this.deps.indexes.findByKey(input.indexKey);
    if (found === null) return err(new NotFoundError("Search index not found"));
    const { created } = await this.deps.provider.upsert({ indexKey: input.indexKey, productRef: document.value.productRef, title: document.value.title, tokens: [...document.value.tokens], facets: { ...document.value.facets } });
    return withIndexByKey(this.deps, input.indexKey, (i) => i.recordIndexed(document.value.productRef, created, this.deps.idGenerator.generate(), this.deps.clock.now()));
  }
}

export interface RemoveDocumentInput {
  readonly indexKey: string;
  readonly productRef: string;
}

/** Removes a product snapshot from the index (via the provider port). */
export class RemoveDocument implements UseCase<RemoveDocumentInput, IndexOutput, DomainError> {
  constructor(private readonly deps: IndexDocumentDeps) {}
  async execute(input: RemoveDocumentInput): Promise<Result<IndexOutput, DomainError>> {
    const { existed } = await this.deps.provider.remove({ indexKey: input.indexKey, productRef: input.productRef });
    return withIndexByKey(this.deps, input.indexKey, (i) => i.recordRemoved(input.productRef, existed, this.deps.idGenerator.generate(), this.deps.clock.now()));
  }
}

export interface AddSynonymInput {
  readonly indexKey: string;
  readonly term: string;
  readonly synonyms: readonly string[];
}

/** Adds/updates a merchant synonym group (the Search-owned write side). */
export class AddSynonym implements UseCase<AddSynonymInput, IndexOutput, DomainError> {
  constructor(private readonly deps: SearchDeps) {}
  async execute(input: AddSynonymInput): Promise<Result<IndexOutput, DomainError>> {
    const synonym = Synonym.create(input.term, input.synonyms);
    if (!synonym.ok) return err(synonym.error);
    return withIndexByKey(this.deps, input.indexKey, (i) => i.upsertSynonym(synonym.value, this.deps.idGenerator.generate(), this.deps.clock.now()));
  }
}

export interface UpsertSuggestionInput {
  readonly indexKey: string;
  readonly term: string;
  readonly weight: number;
}

/** Adds/updates an autocomplete suggestion. */
export class UpsertSuggestion implements UseCase<UpsertSuggestionInput, IndexOutput, DomainError> {
  constructor(private readonly deps: SearchDeps) {}
  async execute(input: UpsertSuggestionInput): Promise<Result<IndexOutput, DomainError>> {
    const suggestion = SearchSuggestion.create(input.term, input.weight);
    if (!suggestion.ok) return err(suggestion.error);
    return withIndexByKey(this.deps, input.indexKey, (i) => i.upsertSuggestion(suggestion.value, this.deps.idGenerator.generate(), this.deps.clock.now()));
  }
}

export interface LogQueryInput {
  readonly indexKey: string;
  readonly query: string;
  readonly resultCount: number;
}

/** Logs a search query (query logging / search analytics) — emits an event for Analytics. */
export class LogQuery implements UseCase<LogQueryInput, IndexOutput, DomainError> {
  constructor(private readonly deps: SearchDeps) {}
  async execute(input: LogQueryInput): Promise<Result<IndexOutput, DomainError>> {
    if (input.query.trim().length === 0) return err(new BusinessRuleError("A search query is required"));
    return withIndexByKey(this.deps, input.indexKey, (i) => i.logQuery(input.query, input.resultCount, this.deps.idGenerator.generate(), this.deps.clock.now()));
  }
}

export interface AdvanceIndexInput {
  readonly indexKey: string;
  readonly to: string;
}

/** Advances the index lifecycle (rebuild/activate/disable). */
export class AdvanceIndex implements UseCase<AdvanceIndexInput, IndexOutput, DomainError> {
  constructor(private readonly deps: SearchDeps) {}
  async execute(input: AdvanceIndexInput): Promise<Result<IndexOutput, DomainError>> {
    return withIndexByKey(this.deps, input.indexKey, (i) => {
      const eventId = this.deps.idGenerator.generate();
      const now = this.deps.clock.now();
      if (input.to === "rebuilding") i.startRebuild(eventId, now);
      else if (input.to === "active") i.enable(eventId, now);
      else if (input.to === "disabled") i.disable(eventId, now);
      else throw new BusinessRuleError(`"${input.to}" is not a permitted search index advance target`);
    });
  }
}
