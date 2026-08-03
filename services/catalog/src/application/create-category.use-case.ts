import type { UseCase } from "@platform/application";
import type { Clock, IdGenerator } from "@platform/contracts";
import { UniqueEntityId } from "@platform/domain";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, ValidationError } from "@platform/utils";
import { Category } from "../domain/category";
import type { CategoryRepository } from "../domain/category-repository";
import { CategoryRef } from "../domain/value-objects/category-ref";
import { Slug } from "../domain/value-objects/slug";

export interface CreateCategoryInput {
  readonly name: string;
  readonly slug: string;
  readonly parentId?: string;
}

export interface CreateCategoryOutput {
  readonly id: string;
}

export interface CreateCategoryDeps {
  readonly categories: CategoryRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
}

/** Creates a category, optionally under an existing parent (which must exist). */
export class CreateCategory implements UseCase<
  CreateCategoryInput,
  CreateCategoryOutput,
  DomainError
> {
  private readonly deps: CreateCategoryDeps;

  constructor(deps: CreateCategoryDeps) {
    this.deps = deps;
  }

  async execute(input: CreateCategoryInput): Promise<Result<CreateCategoryOutput, DomainError>> {
    const slug = Slug.create(input.slug);
    if (!slug.ok) return err(slug.error);

    let parent: CategoryRef | undefined;
    if (input.parentId !== undefined) {
      const ref = CategoryRef.create(input.parentId);
      if (!ref.ok) return err(ref.error);
      parent = ref.value;
    }

    return this.deps.unitOfWork.run<Result<CreateCategoryOutput, DomainError>>(async (tx) => {
      if (parent) {
        const parentCategory = await this.deps.categories.findById(parent.value, tx);
        if (parentCategory === null) {
          return err(
            new ValidationError("Parent category not found", [
              { field: "parentId", message: "no category exists with this id" },
            ]),
          );
        }
      }
      const id = UniqueEntityId.from(this.deps.idGenerator.generate());
      const category = Category.create(
        id,
        { name: input.name, slug: slug.value, parent },
        this.deps.idGenerator.generate(),
        this.deps.clock.now(),
      );
      await this.deps.categories.save(category, tx);
      return ok({ id: id.toString() });
    });
  }
}
