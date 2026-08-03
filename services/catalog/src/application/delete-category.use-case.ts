import type { UseCase } from "@platform/application";
import type { Clock, IdGenerator } from "@platform/contracts";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, NotFoundError, ValidationError } from "@platform/utils";
import type { CategoryRepository } from "../domain/category-repository";

export interface DeleteCategoryInput {
  readonly categoryId: string;
}

export interface DeleteCategoryOutput {
  readonly id: string;
}

export interface DeleteCategoryDeps {
  readonly categories: CategoryRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
}

/**
 * Soft-deletes a category, emitting `category.deleted`. Rejects deleting a category that still has
 * children (the caller must re-parent or delete them first) — deleting a parent out from under a
 * live child would silently orphan the tree.
 */
export class DeleteCategory implements UseCase<DeleteCategoryInput, DeleteCategoryOutput, DomainError> {
  private readonly deps: DeleteCategoryDeps;

  constructor(deps: DeleteCategoryDeps) {
    this.deps = deps;
  }

  async execute(input: DeleteCategoryInput): Promise<Result<DeleteCategoryOutput, DomainError>> {
    return this.deps.unitOfWork.run<Result<DeleteCategoryOutput, DomainError>>(async (tx) => {
      const category = await this.deps.categories.findById(input.categoryId, tx);
      if (category === null) {
        return err(new NotFoundError(`Category "${input.categoryId}" not found`));
      }
      const hasChild = await this.hasChild(category.id.toString(), tx);
      if (hasChild) {
        return err(
          new ValidationError("Category still has children", [
            { field: "categoryId", message: "re-parent or delete child categories first" },
          ]),
        );
      }
      category.delete(this.deps.idGenerator.generate(), this.deps.clock.now());
      await this.deps.categories.delete(category, tx);
      return ok({ id: category.id.toString() });
    });
  }

  /** Walks every category page looking for a child of `parentId` (bounded by the catalog's true size). */
  private async hasChild(parentId: string, tx: unknown): Promise<boolean> {
    let cursor: string | undefined;
    for (;;) {
      const page = await this.deps.categories.list({ first: 100, after: cursor }, tx);
      if (page.items.some((c) => c.parent?.value === parentId)) return true;
      if (!page.pageInfo.hasNextPage || page.pageInfo.endCursor === null) return false;
      cursor = page.pageInfo.endCursor;
    }
  }
}
