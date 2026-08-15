import { getAdminApi } from "./client";

export interface ShipmentDetailDto {
  readonly id: string;
  readonly fulfillmentRef: string;
  readonly status: string;
  readonly carrier: string | null;
  readonly carrierService: string | null;
  readonly trackingNumber: string | null;
  readonly shippedAt: string | null;
  readonly deliveredAt: string | null;
}

function isShipmentDetailDto(value: unknown): value is ShipmentDetailDto {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { id?: unknown }).id === "string" &&
    typeof (value as { status?: unknown }).status === "string"
  );
}

export type FetchShipmentResult =
  | { readonly outcome: "ok"; readonly shipment: ShipmentDetailDto }
  | { readonly outcome: "unauthorized" }
  | { readonly outcome: "not_found" }
  | { readonly outcome: "error"; readonly message: string };

/** Fetches the shipment opened for a fulfillment order, if any (Order Detail screen's Shipping panel). */
export async function fetchShipmentByFulfillment(
  fulfillmentOrderId: string,
): Promise<FetchShipmentResult> {
  const result = await getAdminApi(
    `/api/v1/fulfillments/${encodeURIComponent(fulfillmentOrderId)}/shipment`,
    isShipmentDetailDto,
  );
  if (result.outcome === "ok") {
    return { outcome: "ok", shipment: result.data };
  }
  if (result.outcome === "error") {
    return { outcome: "error", message: result.message };
  }
  return result;
}
