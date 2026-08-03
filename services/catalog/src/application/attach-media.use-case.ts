import type { UseCase } from "@platform/application";
import type { Clock, IdGenerator } from "@platform/contracts";
import { isDomainError } from "@platform/domain";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, NotFoundError } from "@platform/utils";
import type { ProductRepository } from "../domain/product-repository";
import { MediaRef } from "../domain/value-objects/media-ref";

export interface AttachMediaInput {
  readonly productId: string;
  readonly assetId: string;
}

export interface AttachMediaOutput {
  readonly id: string;
}

export interface AttachMediaDeps {
  readonly products: ProductRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
}

/** Attaches a media asset (bare ref) to a product's gallery, emitting `product.media_attached`. */
export class AttachMedia implements UseCase<AttachMediaInput, AttachMediaOutput, DomainError> {
  private readonly deps: AttachMediaDeps;

  constructor(deps: AttachMediaDeps) {
    this.deps = deps;
  }

  async execute(input: AttachMediaInput): Promise<Result<AttachMediaOutput, DomainError>> {
    const ref = MediaRef.create(input.assetId);
    if (!ref.ok) return err(ref.error);

    return this.deps.unitOfWork.run<Result<AttachMediaOutput, DomainError>>(async (tx) => {
      const product = await this.deps.products.findById(input.productId, tx);
      if (product === null) {
        return err(new NotFoundError("Product not found"));
      }
      try {
        product.attachMedia(ref.value, this.deps.idGenerator.generate(), this.deps.clock.now());
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }
      await this.deps.products.save(product, tx);
      return ok({ id: product.id.toString() });
    });
  }
}
