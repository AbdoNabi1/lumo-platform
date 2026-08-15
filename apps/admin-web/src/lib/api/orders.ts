/**
 * Typed client for the real Orders read surface (`GET /orders`, `apps/admin`'s routes served by
 * `apps/runtime`). Server-side only — called from a Server Component, never from browser JS: the
 * runtime API has no CORS configured (`packages/http/src/server.ts`), and a bearer credential must
 * never reach client code. `RUNTIME_API_URL`/`TENANT_DEFAULT_ID` reuse the same env vars
 * `apps/storefront/src/lib/runtime-api.ts` already reads for the same runtime process — not new
 * configuration surface.
 *
 * `admin-web` has no session yet (`app/page.tsx`'s hardcoded `CURRENT_USER` — Identity isn't wired
 * into this app), so there is no logged-in staff token to forward. `ADMIN_API_TOKEN` is the
 * server-to-server credential until that lands. Its absence or rejection by the API is a normal,
 * expected outcome here (`"unauthorized"`), not an error to hide — and deliberately NOT a hardcoded
 * dev secret minted on the fly: the storefront used to do exactly that (mint a Hydra
 * `client_credentials` token against a hardcoded fallback secret with no environment gate) and it
 * was removed as a real security finding (see `runtime-api.ts`'s own doc comment). This route is
 * genuinely authenticated admin data, not a public storefront read, so it doesn't get that shortcut.
 */

export interface OrderListItemDto {
  readonly id: string;
  readonly orderNumber: string;
  readonly customerRef: string;
  readonly status: string;
  readonly currency: string;
  readonly totalMinor: number;
  readonly createdAt: string;
}

interface OrdersPageDto {
  readonly items: readonly OrderListItemDto[];
  readonly pageInfo: { readonly hasNextPage: boolean; readonly endCursor: string | null };
}

export type FetchOrdersResult =
  | { readonly outcome: "ok"; readonly orders: readonly OrderListItemDto[] }
  | { readonly outcome: "unauthorized" }
  | { readonly outcome: "error"; readonly message: string };

const DEFAULT_RUNTIME_API_URL = "http://localhost:3080";
const DEFAULT_TENANT_ID = "tenant-local";

function isOrdersPageDto(value: unknown): value is OrdersPageDto {
  return (
    typeof value === "object" &&
    value !== null &&
    Array.isArray((value as { items?: unknown }).items)
  );
}

/** Fetches the `first` most-recently-placed orders. Never throws — every failure mode is a typed outcome. */
export async function fetchRecentOrders(first: number): Promise<FetchOrdersResult> {
  const runtimeApiUrl = process.env["RUNTIME_API_URL"] ?? DEFAULT_RUNTIME_API_URL;
  const tenantId = process.env["TENANT_DEFAULT_ID"] ?? DEFAULT_TENANT_ID;
  const token = process.env["ADMIN_API_TOKEN"];

  const headers: Record<string, string> = { "x-tenant-id": tenantId };
  if (token !== undefined && token.length > 0) {
    headers["authorization"] = `Bearer ${token}`;
  }

  let response: Response;
  try {
    response = await fetch(`${runtimeApiUrl}/api/v1/orders?first=${first}`, {
      headers,
      cache: "no-store",
    });
  } catch (error) {
    return {
      outcome: "error",
      message: error instanceof Error ? error.message : "Network error reaching the Orders API",
    };
  }

  if (response.status === 401 || response.status === 403) {
    return { outcome: "unauthorized" };
  }
  if (!response.ok) {
    return { outcome: "error", message: `Orders API responded with status ${response.status}` };
  }

  const body: unknown = await response.json();
  if (!isOrdersPageDto(body)) {
    return { outcome: "error", message: "Orders API returned an unexpected response shape" };
  }
  return { outcome: "ok", orders: body.items };
}
