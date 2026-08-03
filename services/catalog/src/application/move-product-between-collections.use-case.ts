import type { UseCase } from "@platform/application";
import type { Clock, IdGenerator } from "@platform/contracts";
import { isDomainError, ProductRef } from "@platform/domain";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, NotFoundError, ValidationError } from "@platform/utils";
import type { CollectionRepository } from "../domain/collection-repository";

export interface MoveProductBetweenCollectionsInput {
  readonly productId: string;
  readonly fromCollectionId: string;
  readonly toCollectionId: string;
}

export interface MoveProductBetweenCollectionsOutput {
  readonly fromCollectionId: string;
  readonly toCollectionId: string;
}

export interface MoveProductBetweenCollectionsDeps {
  readonly collections: CollectionRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
}

/**
 * Moves a product's membership from one collection to another in one transaction: removes it from
 * the source, adds it to the destination. Both collections must exist and differ; the product must
 * currently belong to the source. Neither collection's other membership is touched.
 */
export class MoveProductBetweenCollections implements UseCase<
  MoveProductBetweenCollectionsInput,
  MoveProductBetweenCollectionsOutput,
  DomainError
> {
  private readonly deps: MoveProductBetweenCollectionsDeps;

  constructor(deps: MoveProductBetweenCollectionsDeps) {
    this.deps = deps;
  }

  async execute(
    input: MoveProductBetweenCollectionsInput,
  ): Promise<Result<MoveProductBetweenCollectionsOutput, DomainError>> {
    if (input.fromCollectionId === input.toCollectionId) {
      return err(
        new ValidationError("Source and destination collections must differ", [
          { field: "toCollectionId", message: "must not equal fromCollectionId" },
        ]),
      );
    }
    const ref = ProductRef.create(input.productId);
    if (!ref.ok) return err(ref.error);

    return this.deps.unitOfWork.run<Result<MoveProductBetweenCollectionsOutput, DomainError>>(
      async (tx) => {
        const [from, to] = await Promise.all([
          this.deps.collections.findById(input.fromCollectionId, tx),
          this.deps.collections.findById(input.toCollectionId, tx),
        ]);
        if (from === null) {
          return err(new NotFoundError(`Collection "${input.fromCollectionId}" not found`));
        }
        if (to === null) {
          return err(new NotFoundError(`Collection "${input.toCollectionId}" not found`));
        }
        const eventId1 = this.deps.idGenerator.generate();
        const eventId2 = this.deps.idGenerator.generate();
        const now = this.deps.clock.now();
        try {
          from.removeProduct(input.productId, eventId1, now);
          to.addProduct(ref.value, eventId2, now);
        } catch (error) {
          if (isDomainError(error)) return err(error);
          throw error;
        }
        await this.deps.collections.save(from, tx);
        await this.deps.collections.save(to, tx);
        return ok({ fromCollectionId: from.id.toString(), toCollectionId: to.id.toString() });
      },
    );
  }
}
