import { getAdminApi } from "./client";

export interface OrderListItemDto {
  readonly id: string;
  readonly orderNumber: string;
  readonly customerRef: string;
  readonly status: string;
  readonly currency: string;
  readonly totalMinor: number;
  readonly createdAt: string;
}

export interface OrdersPageInfo {
  readonly hasNextPage: boolean;
  readonly endCursor: string | null;
}

interface OrdersPageDto {
  readonly items: readonly OrderListItemDto[];
  readonly pageInfo: OrdersPageInfo;
}

export type FetchOrdersResult =
  | { readonly outcome: "ok"; readonly orders: readonly OrderListItemDto[] }
  | { readonly outcome: "unauthorized" }
  | { readonly outcome: "error"; readonly message: string };

function isOrdersPageDto(value: unknown): value is OrdersPageDto {
  return (
    typeof value === "object" &&
    value !== null &&
    Array.isArray((value as { items?: unknown }).items)
  );
}

/** Fetches the `first` most-recently-placed orders (Dashboard's Recent Orders widget). Never throws — every failure mode is a typed outcome. */
export async function fetchRecentOrders(first: number): Promise<FetchOrdersResult> {
  const result = await getAdminApi(`/api/v1/orders?first=${first}`, isOrdersPageDto);
  if (result.outcome === "ok") {
    return { outcome: "ok", orders: result.data.items };
  }
  if (result.outcome === "unauthorized") {
    return { outcome: "unauthorized" };
  }
  return {
    outcome: "error",
    message: result.outcome === "not_found" ? "Not found" : result.message,
  };
}

export interface OrdersListQuery {
  readonly first?: number;
  readonly after?: string;
  readonly status?: string;
  readonly search?: string;
}

export type FetchOrdersPageResult =
  | {
      readonly outcome: "ok";
      readonly items: readonly OrderListItemDto[];
      readonly pageInfo: OrdersPageInfo;
    }
  | { readonly outcome: "unauthorized" }
  | { readonly outcome: "error"; readonly message: string };

/** Fetches a filtered, cursor-paginated page of orders for the Orders list screen. */
export async function fetchOrdersPage(query: OrdersListQuery): Promise<FetchOrdersPageResult> {
  const params = new URLSearchParams();
  if (query.first !== undefined) params.set("first", String(query.first));
  if (query.after !== undefined) params.set("after", query.after);
  if (query.status !== undefined) params.set("status", query.status);
  if (query.search !== undefined) params.set("search", query.search);

  const result = await getAdminApi(`/api/v1/orders?${params.toString()}`, isOrdersPageDto);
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

export interface OrderDetailItemDto {
  readonly id: string;
  readonly productId: string;
  readonly name: string;
  readonly unitPriceMinor: number;
  readonly quantity: number;
  readonly lineTotalMinor: number;
}

export interface OrderAddressDto {
  readonly line1: string;
  readonly city: string;
  readonly postalCode: string;
  readonly country: string;
}

export interface OrderTotalsDto {
  readonly subtotalMinor: number;
  readonly taxMinor: number;
  readonly shippingMinor: number;
  readonly discountMinor: number;
  readonly totalMinor: number;
  readonly currency: string;
}

export interface OrderHistoryEntryDto {
  readonly type: string;
  readonly occurredAt: string;
}

export interface OrderDetailDto {
  readonly id: string;
  readonly orderNumber: string;
  readonly customerRef: string;
  readonly status: string;
  readonly currency: string;
  readonly totalMinor: number;
  readonly createdAt: string;
  readonly items: readonly OrderDetailItemDto[];
  readonly shippingAddress: OrderAddressDto;
  readonly billingAddress: OrderAddressDto | null;
  readonly totals: OrderTotalsDto | null;
  readonly checkoutRef: string | null;
  readonly paymentRef: string | null;
  readonly fulfillmentRef: string | null;
  readonly history: readonly OrderHistoryEntryDto[];
}

function isOrderDetailDto(value: unknown): value is OrderDetailDto {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { id?: unknown }).id === "string" &&
    Array.isArray((value as { items?: unknown }).items)
  );
}

export type FetchOrderResult =
  | { readonly outcome: "ok"; readonly order: OrderDetailDto }
  | { readonly outcome: "unauthorized" }
  | { readonly outcome: "not_found" }
  | { readonly outcome: "error"; readonly message: string };

/** Fetches a single order for the Order Detail screen. */
export async function fetchOrder(orderId: string): Promise<FetchOrderResult> {
  const result = await getAdminApi(
    `/api/v1/orders/${encodeURIComponent(orderId)}`,
    isOrderDetailDto,
  );
  if (result.outcome === "ok") {
    return { outcome: "ok", order: result.data };
  }
  if (result.outcome === "error") {
    return { outcome: "error", message: result.message };
  }
  return result;
}
