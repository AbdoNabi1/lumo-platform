import { getAdminApi } from "./client";

export interface ReturnItemDto {
  readonly orderItemRef: string;
  readonly productRef: string;
  readonly quantity: number;
  readonly reasonCode: string;
  readonly reasonNote: string | null;
  readonly disposition: string | null;
}

export interface ReturnDetailDto {
  readonly id: string;
  readonly orderRef: string;
  readonly status: string;
  readonly items: readonly ReturnItemDto[];
  readonly rmaNumber: string | null;
  readonly approved: boolean | null;
  readonly approvalNote: string | null;
  readonly refundOutcome: string | null;
  readonly refundAmountMinor: number | null;
  readonly refundCurrency: string | null;
}

function isReturnDetailDto(value: unknown): value is ReturnDetailDto {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { id?: unknown }).id === "string" &&
    Array.isArray((value as { items?: unknown }).items)
  );
}

export type FetchReturnResult =
  | { readonly outcome: "ok"; readonly returnRequest: ReturnDetailDto }
  | { readonly outcome: "unauthorized" }
  | { readonly outcome: "not_found" }
  | { readonly outcome: "error"; readonly message: string };

/** Fetches the return request opened for an order, if any (Order Detail screen's Returns panel). */
export async function fetchReturnByOrder(orderId: string): Promise<FetchReturnResult> {
  const result = await getAdminApi(
    `/api/v1/orders/${encodeURIComponent(orderId)}/return`,
    isReturnDetailDto,
  );
  if (result.outcome === "ok") {
    return { outcome: "ok", returnRequest: result.data };
  }
  if (result.outcome === "error") {
    return { outcome: "error", message: result.message };
  }
  return result;
}
