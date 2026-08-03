import type { UseCase } from "@platform/application";
import type { Clock, IdGenerator } from "@platform/contracts";
import { UniqueEntityId } from "@platform/domain";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import type { DomainError } from "@platform/utils";
import { Brand } from "../domain/brand";
import type { BrandRepository } from "../domain/brand-repository";
import { MediaRef } from "../domain/value-objects/media-ref";
import { Slug } from "../domain/value-objects/slug";

export interface CreateBrandInput {
  readonly name: string;
  readonly slug: string;
  readonly logoAssetId?: string;
}

export interface CreateBrandOutput {
  readonly id: string;
}

export interface CreateBrandDeps {
  readonly brands: BrandRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
}

/** Creates a brand, emitting `brand.created`. */
export class CreateBrand implements UseCase<CreateBrandInput, CreateBrandOutput, DomainError> {
  private readonly deps: CreateBrandDeps;

  constructor(deps: CreateBrandDeps) {
    this.deps = deps;
  }

  async execute(input: CreateBrandInput): Promise<Result<CreateBrandOutput, DomainError>> {
    const slug = Slug.create(input.slug);
    if (!slug.ok) return err(slug.error);

    let logo: MediaRef | undefined;
    if (input.logoAssetId !== undefined) {
      const ref = MediaRef.create(input.logoAssetId);
      if (!ref.ok) return err(ref.error);
      logo = ref.value;
    }

    return this.deps.unitOfWork.run<Result<CreateBrandOutput, DomainError>>(async (tx) => {
      const id = UniqueEntityId.from(this.deps.idGenerator.generate());
      const brand = Brand.create(
        id,
        { name: input.name, slug: slug.value, logo },
        this.deps.idGenerator.generate(),
        this.deps.clock.now(),
      );
      await this.deps.brands.save(brand, tx);
      return ok({ id: id.toString() });
    });
  }
}
