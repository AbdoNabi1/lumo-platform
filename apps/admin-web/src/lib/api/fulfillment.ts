import { getAdminApi } from "./client";

export interface FulfillmentItemDto {
  readonly productRef: string;
  readonly quantity: number;
}

export interface FulfillmentDetailDto {
  readonly id: string;
  readonly orderRef: string;
  readonly status: string;
  readonly items: readonly FulfillmentItemDto[];
  readonly carrier: string | null;
  readonly carrierShipmentId: string | null;
  readonly trackingNumber: string | null;
  readonly deliveredAt: string | null;
  readonly packages: readonly {
    readonly reference: string;
    readonly itemRefs: readonly string[];
    readonly weightGrams: number;
  }[];
}

function isFulfillmentDetailDto(value: unknown): value is FulfillmentDetailDto {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { id?: unknown }).id === "string" &&
    Array.isArray((value as { items?: unknown }).items)
  );
}

export type FetchFulfillmentResult =
  | { readonly outcome: "ok"; readonly fulfillment: FulfillmentDetailDto }
  | { readonly outcome: "unauthorized" }
  | { readonly outcome: "not_found" }
  | { readonly outcome: "error"; readonly message: string };

/** Fetches the fulfillment order opened for an order, if any (Order Detail screen). */
export async function fetchFulfillmentByOrder(orderId: string): Promise<FetchFulfillmentResult> {
  const result = await getAdminApi(
    `/api/v1/orders/${encodeURIComponent(orderId)}/fulfillment`,
    isFulfillmentDetailDto,
  );
  if (result.outcome === "ok") {
    return { outcome: "ok", fulfillment: result.data };
  }
  if (result.outcome === "error") {
    return { outcome: "error", message: result.message };
  }
  return result;
}
