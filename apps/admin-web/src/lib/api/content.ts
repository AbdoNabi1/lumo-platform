import { getAdminApi } from "./client";

export interface ContentBlockListItemDto {
  readonly id: string;
  readonly name: string;
  readonly blockType: string;
  readonly status: string;
  readonly locale: string | null;
}

export interface ContentPageInfo {
  readonly hasNextPage: boolean;
  readonly endCursor: string | null;
}

interface ContentBlocksPageDto {
  readonly items: readonly ContentBlockListItemDto[];
  readonly pageInfo: ContentPageInfo;
}

function isContentBlocksPageDto(value: unknown): value is ContentBlocksPageDto {
  return (
    typeof value === "object" &&
    value !== null &&
    Array.isArray((value as { items?: unknown }).items)
  );
}

export type FetchContentBlocksPageResult =
  | {
      readonly outcome: "ok";
      readonly items: readonly ContentBlockListItemDto[];
      readonly pageInfo: ContentPageInfo;
    }
  | { readonly outcome: "unauthorized" }
  | { readonly outcome: "error"; readonly message: string };

/** Fetches a cursor-paginated page of content blocks for the Content list screen. */
export async function fetchContentBlocksPage(query: {
  readonly first?: number;
  readonly after?: string;
}): Promise<FetchContentBlocksPageResult> {
  const params = new URLSearchParams();
  if (query.first !== undefined) params.set("first", String(query.first));
  if (query.after !== undefined) params.set("after", query.after);

  const result = await getAdminApi(
    `/api/v1/content-blocks?${params.toString()}`,
    isContentBlocksPageDto,
  );
  if (result.outcome === "ok") {
    return { outcome: "ok", items: result.data.items, pageInfo: result.data.pageInfo };
  }
  if (result.outcome === "unauthorized") {
    return { outcome: "unauthorized" };
  }
  return {
    outcome: "error",
    message: result.outcome === "not_found" ? "Not found" : result.message,
  };
}
