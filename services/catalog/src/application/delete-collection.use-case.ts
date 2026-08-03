import type { UseCase } from "@platform/application";
import type { Clock, IdGenerator } from "@platform/contracts";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, NotFoundError } from "@platform/utils";
import type { CollectionRepository } from "../domain/collection-repository";

export interface DeleteCollectionInput {
  readonly collectionId: string;
}

export interface DeleteCollectionOutput {
  readonly id: string;
}

export interface DeleteCollectionDeps {
  readonly collections: CollectionRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
}

/** Soft-deletes a collection. Product membership rows are left for cascade cleanup; no product is touched. */
export class DeleteCollection implements UseCase<
  DeleteCollectionInput,
  DeleteCollectionOutput,
  DomainError
> {
  private readonly deps: DeleteCollectionDeps;

  constructor(deps: DeleteCollectionDeps) {
    this.deps = deps;
  }

  async execute(input: DeleteCollectionInput): Promise<Result<DeleteCollectionOutput, DomainError>> {
    return this.deps.unitOfWork.run<Result<DeleteCollectionOutput, DomainError>>(async (tx) => {
      const collection = await this.deps.collections.findById(input.collectionId, tx);
      if (collection === null) {
        return err(new NotFoundError(`Collection "${input.collectionId}" not found`));
      }
      collection.delete(this.deps.idGenerator.generate(), this.deps.clock.now());
      await this.deps.collections.delete(collection, tx);
      return ok({ id: collection.id.toString() });
    });
  }
}
