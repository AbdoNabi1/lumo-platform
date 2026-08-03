import type { UseCase } from "@platform/application";
import type { CursorPage, Paginated } from "@platform/types";
import { ok, type Result } from "@platform/types";
import type { DomainError } from "@platform/utils";
import type { Category } from "../domain/category";
import type { CategoryRepository } from "../domain/category-repository";

export interface ListCategoriesInput {
  readonly page?: CursorPage;
}

export interface CategoryDto {
  readonly id: string;
  readonly name: string;
  readonly slug: string;
  readonly parentId: string | null;
}

export type ListCategoriesOutput = Paginated<CategoryDto>;

export interface ListCategoriesDeps {
  readonly categories: CategoryRepository;
}

/** Lists categories (read-only, no unit of work) as flat DTOs for external transport. */
export class ListCategories implements UseCase<ListCategoriesInput, ListCategoriesOutput, DomainError> {
  private readonly deps: ListCategoriesDeps;

  constructor(deps: ListCategoriesDeps) {
    this.deps = deps;
  }

  async execute(input: ListCategoriesInput): Promise<Result<ListCategoriesOutput, DomainError>> {
    const page = await this.deps.categories.list(input.page ?? {});
    return ok({
      items: page.items.map(toCategoryDto),
      pageInfo: page.pageInfo,
    });
  }
}

function toCategoryDto(category: Category): CategoryDto {
  return {
    id: category.id.toString(),
    name: category.name,
    slug: category.slug.value,
    parentId: category.parent?.value ?? null,
  };
}
