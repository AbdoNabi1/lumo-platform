import { getAdminApi } from "./client";

export interface CouponListItemDto {
  readonly id: string;
  readonly code: string;
  readonly promotionRef: string;
  readonly status: string;
  readonly usageLimit: number | null;
  readonly usageCount: number;
  readonly expiresAt: string | null;
}

export interface DiscountsPageInfo {
  readonly hasNextPage: boolean;
  readonly endCursor: string | null;
}

interface CouponsPageDto {
  readonly items: readonly CouponListItemDto[];
  readonly pageInfo: DiscountsPageInfo;
}

function isCouponsPageDto(value: unknown): value is CouponsPageDto {
  return (
    typeof value === "object" &&
    value !== null &&
    Array.isArray((value as { items?: unknown }).items)
  );
}

export type FetchCouponsPageResult =
  | {
      readonly outcome: "ok";
      readonly items: readonly CouponListItemDto[];
      readonly pageInfo: DiscountsPageInfo;
    }
  | { readonly outcome: "unauthorized" }
  | { readonly outcome: "error"; readonly message: string };

/** Fetches a cursor-paginated page of coupons for the Discounts list screen. */
export async function fetchCouponsPage(query: {
  readonly first?: number;
  readonly after?: string;
}): Promise<FetchCouponsPageResult> {
  const params = new URLSearchParams();
  if (query.first !== undefined) params.set("first", String(query.first));
  if (query.after !== undefined) params.set("after", query.after);

  const result = await getAdminApi(`/api/v1/coupons?${params.toString()}`, isCouponsPageDto);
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
