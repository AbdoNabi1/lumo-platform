import type { UseCase } from "@platform/application";
import type { Clock, IdGenerator } from "@platform/contracts";
import { Guard, isDomainError, UniqueEntityId } from "@platform/domain";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, ConflictError, NotFoundError } from "@platform/utils";
import { SearchIndex } from "../domain/search-index";
import type { SearchIndexRepository } from "../domain/search-index-repository";
import { SearchDocument } from "../domain/value-objects/search-document";
import type { IndexStatusValue } from "../domain/value-objects/index-status";
import type { IndexProviderPort } from "./ports";

export interface CreateIndexInput {
  readonly name: string;
}

export interface IndexStatusOutput {
  readonly indexId: string;
  readonly status: string;
  readonly documentCount: number;
}

export interface IndexIdInput {
  readonly indexId: string;
}

export interface SearchDeps {
  readonly indexes: SearchIndexRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
}

export interface SearchProviderDeps extends SearchDeps {
  readonly provider: IndexProviderPort;
}

function toOutput(index: SearchIndex): IndexStatusOutput {
  return {
    indexId: index.id.toString(),
    status: index.status.value,
    documentCount: index.documentCount,
  };
}

/** Creates a search index — one per `name`. */
export class CreateIndex implements UseCase<CreateIndexInput, IndexStatusOutput, DomainError> {
  private readonly deps: SearchDeps;

  constructor(deps: SearchDeps) {
    this.deps = deps;
  }

  async execute(input: CreateIndexInput): Promise<Result<IndexStatusOutput, DomainError>> {
    const name = Guard.againstEmpty(input.name, "name");
    if (!name.ok) return err(name.error);

    return this.deps.unitOfWork.run<Result<IndexStatusOutput, DomainError>>(async (tx) => {
      const existing = await this.deps.indexes.findByName(input.name, tx);
      if (existing !== null) {
        return err(new ConflictError(`Search index "${input.name}" already exists`));
      }
      const id = UniqueEntityId.from(this.deps.idGenerator.generate());
      const index = SearchIndex.create(id, input.name);
      await this.deps.indexes.save(index, tx);
      return ok(toOutput(index));
    });
  }
}

export interface AdvanceIndexInput extends IndexIdInput {
  readonly toStatus: IndexStatusValue;
}

/** Generic validated transition — used for rebuild/activate/disable. */
export class AdvanceIndex implements UseCase<AdvanceIndexInput, IndexStatusOutput, DomainError> {
  private readonly deps: SearchDeps;

  constructor(deps: SearchDeps) {
    this.deps = deps;
  }

  async execute(input: AdvanceIndexInput): Promise<Result<IndexStatusOutput, DomainError>> {
    return this.deps.unitOfWork.run<Result<IndexStatusOutput, DomainError>>(async (tx) => {
      const index = await this.deps.indexes.findById(input.indexId, tx);
      if (index === null) return err(new NotFoundError("Search index not found"));

      try {
        index.transition(input.toStatus, this.deps.idGenerator.generate(), this.deps.clock.now());
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }

      await this.deps.indexes.save(index, tx);
      return ok(toOutput(index));
    });
  }
}

export interface UpsertDocumentInput extends IndexIdInput {
  readonly productRef: string;
  readonly title: string;
  readonly categoryRefs: readonly string[];
  readonly attributes?: Readonly<Record<string, string>>;
}

/** Indexes a product **snapshot** via `IndexProviderPort` — idempotent upsert, async indexing. */
export class UpsertDocument implements UseCase<
  UpsertDocumentInput,
  IndexStatusOutput,
  DomainError
> {
  private readonly deps: SearchProviderDeps;

  constructor(deps: SearchProviderDeps) {
    this.deps = deps;
  }

  async execute(input: UpsertDocumentInput): Promise<Result<IndexStatusOutput, DomainError>> {
    return this.deps.unitOfWork.run<Result<IndexStatusOutput, DomainError>>(async (tx) => {
      const index = await this.deps.indexes.findById(input.indexId, tx);
      if (index === null) return err(new NotFoundError("Search index not found"));

      const document = SearchDocument.create(
        input.productRef,
        input.title,
        input.categoryRefs,
        input.attributes,
      );
      await this.deps.provider.upsert(document);

      try {
        index.recordDocumentUpserted(
          input.productRef,
          this.deps.idGenerator.generate(),
          this.deps.clock.now(),
        );
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }

      await this.deps.indexes.save(index, tx);
      return ok(toOutput(index));
    });
  }
}

export interface DeleteDocumentInput extends IndexIdInput {
  readonly productRef: string;
}

/** Removes a product snapshot via `IndexProviderPort`. */
export class DeleteDocument implements UseCase<
  DeleteDocumentInput,
  IndexStatusOutput,
  DomainError
> {
  private readonly deps: SearchProviderDeps;

  constructor(deps: SearchProviderDeps) {
    this.deps = deps;
  }

  async execute(input: DeleteDocumentInput): Promise<Result<IndexStatusOutput, DomainError>> {
    return this.deps.unitOfWork.run<Result<IndexStatusOutput, DomainError>>(async (tx) => {
      const index = await this.deps.indexes.findById(input.indexId, tx);
      if (index === null) return err(new NotFoundError("Search index not found"));

      await this.deps.provider.delete(input.productRef);

      try {
        index.recordDocumentDeleted(
          input.productRef,
          this.deps.idGenerator.generate(),
          this.deps.clock.now(),
        );
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }

      await this.deps.indexes.save(index, tx);
      return ok(toOutput(index));
    });
  }
}

export interface SynonymInput extends IndexIdInput {
  readonly term: string;
  readonly synonyms?: readonly string[];
}

/** Adds (or replaces) a merchant synonym entry. */
export class AddSynonym implements UseCase<SynonymInput, IndexStatusOutput, DomainError> {
  private readonly deps: SearchDeps;

  constructor(deps: SearchDeps) {
    this.deps = deps;
  }

  async execute(input: SynonymInput): Promise<Result<IndexStatusOutput, DomainError>> {
    return this.deps.unitOfWork.run<Result<IndexStatusOutput, DomainError>>(async (tx) => {
      const index = await this.deps.indexes.findById(input.indexId, tx);
      if (index === null) return err(new NotFoundError("Search index not found"));

      index.addSynonym(
        input.term,
        input.synonyms ?? [],
        this.deps.idGenerator.generate(),
        this.deps.clock.now(),
      );
      await this.deps.indexes.save(index, tx);
      return ok(toOutput(index));
    });
  }
}

/** Removes a merchant synonym entry. */
export class RemoveSynonym implements UseCase<SynonymInput, IndexStatusOutput, DomainError> {
  private readonly deps: SearchDeps;

  constructor(deps: SearchDeps) {
    this.deps = deps;
  }

  async execute(input: SynonymInput): Promise<Result<IndexStatusOutput, DomainError>> {
    return this.deps.unitOfWork.run<Result<IndexStatusOutput, DomainError>>(async (tx) => {
      const index = await this.deps.indexes.findById(input.indexId, tx);
      if (index === null) return err(new NotFoundError("Search index not found"));

      index.removeSynonym(input.term, this.deps.idGenerator.generate(), this.deps.clock.now());
      await this.deps.indexes.save(index, tx);
      return ok(toOutput(index));
    });
  }
}

export interface SuggestionInput extends IndexIdInput {
  readonly term: string;
}

/** Adds an autocomplete suggestion term. */
export class AddSuggestion implements UseCase<SuggestionInput, IndexStatusOutput, DomainError> {
  private readonly deps: SearchDeps;

  constructor(deps: SearchDeps) {
    this.deps = deps;
  }

  async execute(input: SuggestionInput): Promise<Result<IndexStatusOutput, DomainError>> {
    return this.deps.unitOfWork.run<Result<IndexStatusOutput, DomainError>>(async (tx) => {
      const index = await this.deps.indexes.findById(input.indexId, tx);
      if (index === null) return err(new NotFoundError("Search index not found"));

      index.addSuggestion(input.term, this.deps.idGenerator.generate(), this.deps.clock.now());
      await this.deps.indexes.save(index, tx);
      return ok(toOutput(index));
    });
  }
}

export interface LogQueryInput extends IndexIdInput {
  readonly term: string;
}

/** Logs a search query for analytics (`search.query.logged`) — pure logging, no state mutation. */
export class LogQuery implements UseCase<LogQueryInput, IndexStatusOutput, DomainError> {
  private readonly deps: SearchDeps;

  constructor(deps: SearchDeps) {
    this.deps = deps;
  }

  async execute(input: LogQueryInput): Promise<Result<IndexStatusOutput, DomainError>> {
    return this.deps.unitOfWork.run<Result<IndexStatusOutput, DomainError>>(async (tx) => {
      const index = await this.deps.indexes.findById(input.indexId, tx);
      if (index === null) return err(new NotFoundError("Search index not found"));

      index.logQuery(input.term, this.deps.idGenerator.generate(), this.deps.clock.now());
      await this.deps.indexes.save(index, tx);
      return ok(toOutput(index));
    });
  }
}
