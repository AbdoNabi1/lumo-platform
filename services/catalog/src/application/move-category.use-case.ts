import type { UseCase } from "@platform/application";
import type { Clock, IdGenerator } from "@platform/contracts";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, NotFoundError, ValidationError } from "@platform/utils";
import type { CategoryRepository } from "../domain/category-repository";
import { CategoryRef } from "../domain/value-objects/category-ref";

export interface MoveCategoryInput {
  readonly categoryId: string;
  /** New parent id, or null/omitted to promote the category to a root. */
  readonly parentId?: string | null;
}

export interface MoveCategoryOutput {
  readonly id: string;
}

export interface MoveCategoryDeps {
  readonly categories: CategoryRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
}

/**
 * Re-parents a category. Rejects moves that would introduce a cycle by walking the prospective
 * parent's ancestor chain (the aggregate only guards the trivial self-parent case).
 */
export class MoveCategory implements UseCase<
  MoveCategoryInput,
  MoveCategoryOutput,
  DomainError
> {
  private readonly deps: MoveCategoryDeps;

  constructor(deps: MoveCategoryDeps) {
    this.deps = deps;
  }

  async execute(input: MoveCategoryInput): Promise<Result<MoveCategoryOutput, DomainError>> {
    let parent: CategoryRef | undefined;
    if (input.parentId !== undefined && input.parentId !== null) {
      const ref = CategoryRef.create(input.parentId);
      if (!ref.ok) return err(ref.error);
      parent = ref.value;
    }

    return this.deps.unitOfWork.run<Result<MoveCategoryOutput, DomainError>>(async (tx) => {
      const category = await this.deps.categories.findById(input.categoryId, tx);
      if (category === null) {
        return err(new NotFoundError(`Category "${input.categoryId}" not found`));
      }

      if (parent) {
        const cycle = await this.wouldCreateCycle(input.categoryId, parent.value, tx);
        if (cycle) {
          return err(
            new ValidationError("Move would create a category cycle", [
              { field: "parentId", message: "the target parent is a descendant of this category" },
            ]),
          );
        }
      }

      category.moveTo(parent, this.deps.idGenerator.generate(), this.deps.clock.now());
      await this.deps.categories.save(category, tx);
      return ok({ id: category.id.toString() });
    });
  }

  /** Walks up from the prospective parent; a cycle exists if we reach the moving category. */
  private async wouldCreateCycle(movingId: string, parentId: string, tx: unknown): Promise<boolean> {
    let cursor: string | undefined = parentId;
    const visited = new Set<string>();
    while (cursor !== undefined) {
      if (cursor === movingId) return true;
      if (visited.has(cursor)) return false;
      visited.add(cursor);
      const node = await this.deps.categories.findById(cursor, tx);
      cursor = node?.parent?.value;
    }
    return false;
  }
}
