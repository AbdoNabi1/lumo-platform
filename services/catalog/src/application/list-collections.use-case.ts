import type { UseCase } from "@platform/application";
import type { CursorPage, Paginated } from "@platform/types";
import { ok, type Result } from "@platform/types";
import type { DomainError } from "@platform/utils";
import type { Collection } from "../domain/collection";
import type { CollectionRepository } from "../domain/collection-repository";

export interface ListCollectionsInput {
  readonly page?: CursorPage;
}

export interface CollectionDto {
  readonly id: string;
  readonly name: string;
  readonly slug: string;
  readonly status: string;
  readonly productIds: readonly string[];
}

export type ListCollectionsOutput = Paginated<CollectionDto>;

export interface ListCollectionsDeps {
  readonly collections: CollectionRepository;
}

/** Lists collections (read-only, no unit of work) as flat DTOs for external transport. */
export class ListCollections
  implements UseCase<ListCollectionsInput, ListCollectionsOutput, DomainError>
{
  private readonly deps: ListCollectionsDeps;

  constructor(deps: ListCollectionsDeps) {
    this.deps = deps;
  }

  async execute(input: ListCollectionsInput): Promise<Result<ListCollectionsOutput, DomainError>> {
    const page = await this.deps.collections.list(input.page ?? {});
    return ok({
      items: page.items.map(toCollectionDto),
      pageInfo: page.pageInfo,
    });
  }
}

function toCollectionDto(collection: Collection): CollectionDto {
  return {
    id: collection.id.toString(),
    name: collection.name,
    slug: collection.slug.value,
    status: collection.status.value,
    productIds: collection.products.map((p) => p.value),
  };
}
