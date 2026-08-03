import type { UseCase } from "@platform/application";
import type { Clock, IdGenerator } from "@platform/contracts";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, NotFoundError } from "@platform/utils";
import type { BrandRepository } from "../domain/brand-repository";

export interface DeleteBrandInput {
  readonly brandId: string;
}

export interface DeleteBrandOutput {
  readonly id: string;
}

export interface DeleteBrandDeps {
  readonly brands: BrandRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
}

/** Soft-deletes a brand, emitting `brand.deleted`. Products referencing it keep their bare ref (ADR-0001). */
export class DeleteBrand implements UseCase<DeleteBrandInput, DeleteBrandOutput, DomainError> {
  private readonly deps: DeleteBrandDeps;

  constructor(deps: DeleteBrandDeps) {
    this.deps = deps;
  }

  async execute(input: DeleteBrandInput): Promise<Result<DeleteBrandOutput, DomainError>> {
    return this.deps.unitOfWork.run<Result<DeleteBrandOutput, DomainError>>(async (tx) => {
      const brand = await this.deps.brands.findById(input.brandId, tx);
      if (brand === null) {
        return err(new NotFoundError(`Brand "${input.brandId}" not found`));
      }
      brand.delete(this.deps.idGenerator.generate(), this.deps.clock.now());
      await this.deps.brands.delete(brand, tx);
      return ok({ id: brand.id.toString() });
    });
  }
}
