import { getAdminApi } from "./client";

export interface ProductListItemDto {
  readonly id: string;
  readonly sku: string;
  readonly name: string;
  readonly slug: string;
  readonly status: string;
  readonly variantCount: number;
  readonly priceAmountMinor: number | null;
  readonly currency: string | null;
}

export interface ProductsPageInfo {
  readonly hasNextPage: boolean;
  readonly endCursor: string | null;
}

interface ProductsPageDto {
  readonly items: readonly ProductListItemDto[];
  readonly pageInfo: ProductsPageInfo;
}

function isProductsPageDto(value: unknown): value is ProductsPageDto {
  return (
    typeof value === "object" &&
    value !== null &&
    Array.isArray((value as { items?: unknown }).items)
  );
}

export interface ProductsListQuery {
  readonly first?: number;
  readonly after?: string;
  readonly query?: string;
}

export type FetchProductsPageResult =
  | {
      readonly outcome: "ok";
      readonly items: readonly ProductListItemDto[];
      readonly pageInfo: ProductsPageInfo;
    }
  | { readonly outcome: "unauthorized" }
  | { readonly outcome: "error"; readonly message: string };

/** Fetches a filtered, cursor-paginated page of products for the Products list screen. */
export async function fetchProductsPage(
  query: ProductsListQuery,
): Promise<FetchProductsPageResult> {
  const params = new URLSearchParams();
  if (query.first !== undefined) params.set("first", String(query.first));
  if (query.after !== undefined) params.set("after", query.after);
  if (query.query !== undefined) params.set("query", query.query);

  const result = await getAdminApi(`/api/v1/products?${params.toString()}`, isProductsPageDto);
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

export interface ProductVariantDto {
  readonly id: string;
  readonly sku: string;
  readonly priceAmountMinor: number;
  readonly currency: string;
  readonly selection: Readonly<Record<string, string>> | null;
}

export interface ProductOptionDto {
  readonly name: string;
  readonly values: readonly string[];
}

export interface ProductDetailDto {
  readonly id: string;
  readonly sku: string;
  readonly name: string;
  readonly slug: string;
  readonly status: string;
  readonly scheduledAt: string | null;
  readonly brandId: string | null;
  readonly categoryIds: readonly string[];
  readonly options: readonly ProductOptionDto[];
  readonly seoTitle: string | null;
  readonly seoDescription: string | null;
  readonly variants: readonly ProductVariantDto[];
  readonly mediaAssetIds: readonly string[];
}

function isProductDetailDto(value: unknown): value is ProductDetailDto {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { id?: unknown }).id === "string" &&
    Array.isArray((value as { variants?: unknown }).variants)
  );
}

export type FetchProductResult =
  | { readonly outcome: "ok"; readonly product: ProductDetailDto }
  | { readonly outcome: "unauthorized" }
  | { readonly outcome: "not_found" }
  | { readonly outcome: "error"; readonly message: string };

/** Fetches a single product for the Product Detail screen. */
export async function fetchProduct(productId: string): Promise<FetchProductResult> {
  const result = await getAdminApi(
    `/api/v1/products/${encodeURIComponent(productId)}`,
    isProductDetailDto,
  );
  if (result.outcome === "ok") {
    return { outcome: "ok", product: result.data };
  }
  if (result.outcome === "error") {
    return { outcome: "error", message: result.message };
  }
  return result;
}

export interface ProductInventoryRowDto {
  readonly warehouseId: string;
  readonly onHand: number;
  readonly reserved: number;
  readonly available: number;
}

function isProductInventoryRows(value: unknown): value is readonly ProductInventoryRowDto[] {
  return Array.isArray(value);
}

export type FetchProductInventoryResult =
  | { readonly outcome: "ok"; readonly rows: readonly ProductInventoryRowDto[] }
  | { readonly outcome: "unauthorized" }
  | { readonly outcome: "error"; readonly message: string };

/** Fetches a product's stock across every warehouse for the Product Detail screen. */
export async function fetchProductInventory(
  productId: string,
): Promise<FetchProductInventoryResult> {
  const result = await getAdminApi(
    `/api/v1/products/${encodeURIComponent(productId)}/inventory`,
    isProductInventoryRows,
  );
  if (result.outcome === "ok") {
    return { outcome: "ok", rows: result.data };
  }
  if (result.outcome === "unauthorized") {
    return { outcome: "unauthorized" };
  }
  return {
    outcome: "error",
    message: result.outcome === "not_found" ? "Not found" : result.message,
  };
}
