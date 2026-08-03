import type { UseCase } from "@platform/application";
import type { Clock, IdGenerator } from "@platform/contracts";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, NotFoundError } from "@platform/utils";
import type { CollectionRepository } from "../domain/collection-repository";
import { Slug } from "../domain/value-objects/slug";

export interface RenameCollectionInput {
  readonly collectionId: string;
  readonly name: string;
  readonly slug: string;
}

export interface RenameCollectionOutput {
  readonly id: string;
}

export interface RenameCollectionDeps {
  readonly collections: CollectionRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
}

export class RenameCollection implements UseCase<
  RenameCollectionInput,
  RenameCollectionOutput,
  DomainError
> {
  private readonly deps: RenameCollectionDeps;

  constructor(deps: RenameCollectionDeps) {
    this.deps = deps;
  }

  async execute(input: RenameCollectionInput): Promise<Result<RenameCollectionOutput, DomainError>> {
    const slug = Slug.create(input.slug);
    if (!slug.ok) return err(slug.error);

    return this.deps.unitOfWork.run<Result<RenameCollectionOutput, DomainError>>(async (tx) => {
      const collection = await this.deps.collections.findById(input.collectionId, tx);
      if (collection === null) {
        return err(new NotFoundError(`Collection "${input.collectionId}" not found`));
      }
      collection.rename(input.name, slug.value, this.deps.idGenerator.generate(), this.deps.clock.now());
      await this.deps.collections.save(collection, tx);
      return ok({ id: collection.id.toString() });
    });
  }
}
