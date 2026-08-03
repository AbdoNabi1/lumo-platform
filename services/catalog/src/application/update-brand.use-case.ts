import type { UseCase } from "@platform/application";
import type { Clock, IdGenerator } from "@platform/contracts";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, NotFoundError } from "@platform/utils";
import type { BrandRepository } from "../domain/brand-repository";
import { MediaRef } from "../domain/value-objects/media-ref";
import { Slug } from "../domain/value-objects/slug";

export interface UpdateBrandInput {
  readonly brandId: string;
  readonly name: string;
  readonly slug: string;
  /** New logo asset id, or null to clear the logo. */
  readonly logoAssetId?: string | null;
}

export interface UpdateBrandOutput {
  readonly id: string;
}

export interface UpdateBrandDeps {
  readonly brands: BrandRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
}

/** Updates a brand's attributes, emitting `brand.updated`. */
export class UpdateBrand implements UseCase<UpdateBrandInput, UpdateBrandOutput, DomainError> {
  private readonly deps: UpdateBrandDeps;

  constructor(deps: UpdateBrandDeps) {
    this.deps = deps;
  }

  async execute(input: UpdateBrandInput): Promise<Result<UpdateBrandOutput, DomainError>> {
    const slug = Slug.create(input.slug);
    if (!slug.ok) return err(slug.error);

    let logo: MediaRef | undefined;
    if (input.logoAssetId !== undefined && input.logoAssetId !== null) {
      const ref = MediaRef.create(input.logoAssetId);
      if (!ref.ok) return err(ref.error);
      logo = ref.value;
    }

    return this.deps.unitOfWork.run<Result<UpdateBrandOutput, DomainError>>(async (tx) => {
      const brand = await this.deps.brands.findById(input.brandId, tx);
      if (brand === null) {
        return err(new NotFoundError("Brand not found"));
      }

      brand.update(input.name, slug.value, logo, this.deps.idGenerator.generate(), this.deps.clock.now());
      await this.deps.brands.save(brand, tx);
      return ok({ id: brand.id.toString() });
    });
  }
}
