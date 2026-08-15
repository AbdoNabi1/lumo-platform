/**
 * Shared server-only fetch helper for the runtime admin API (`apps/runtime`, served by
 * `apps/admin`'s routes) — factored out of `orders.ts`'s original `fetchRecentOrders` so
 * `customers.ts`/`payments.ts` don't duplicate the same auth/error handling. Server-side only,
 * never called from browser JS: the runtime API has no CORS configured
 * (`packages/http/src/server.ts`), and a bearer credential must never reach client code.
 * `RUNTIME_API_URL`/`TENANT_DEFAULT_ID` reuse the same env vars `apps/storefront/src/lib/
 * runtime-api.ts` already reads for the same runtime process — not new configuration surface.
 *
 * `admin-web` has no session yet, so there is no logged-in staff token to forward.
 * `ADMIN_API_TOKEN` is the server-to-server credential until that lands. Its absence or
 * rejection by the API is a normal, expected outcome here (`"unauthorized"`), not an error to
 * hide — and deliberately NOT a hardcoded dev secret minted on the fly (see `runtime-api.ts`'s
 * own doc comment for why that pattern was removed as a real security finding elsewhere).
 */

const DEFAULT_RUNTIME_API_URL = "http://localhost:3080";
const DEFAULT_TENANT_ID = "tenant-local";

export type ApiResult<T> =
  | { readonly outcome: "ok"; readonly data: T }
  | { readonly outcome: "unauthorized" }
  | { readonly outcome: "not_found" }
  | { readonly outcome: "error"; readonly message: string };

/** GETs `path` off the admin runtime API. Never throws — every failure mode is a typed outcome. */
export async function getAdminApi<T>(
  path: string,
  isValid: (value: unknown) => value is T,
): Promise<ApiResult<T>> {
  const runtimeApiUrl = process.env["RUNTIME_API_URL"] ?? DEFAULT_RUNTIME_API_URL;
  const tenantId = process.env["TENANT_DEFAULT_ID"] ?? DEFAULT_TENANT_ID;
  const token = process.env["ADMIN_API_TOKEN"];

  const headers: Record<string, string> = { "x-tenant-id": tenantId };
  if (token !== undefined && token.length > 0) {
    headers["authorization"] = `Bearer ${token}`;
  }

  let response: Response;
  try {
    response = await fetch(`${runtimeApiUrl}${path}`, { headers, cache: "no-store" });
  } catch (error) {
    return {
      outcome: "error",
      message: error instanceof Error ? error.message : "Network error reaching the admin API",
    };
  }

  if (response.status === 401 || response.status === 403) {
    return { outcome: "unauthorized" };
  }
  if (response.status === 404) {
    return { outcome: "not_found" };
  }
  if (!response.ok) {
    return { outcome: "error", message: `Admin API responded with status ${response.status}` };
  }

  const body: unknown = await response.json();
  if (!isValid(body)) {
    return { outcome: "error", message: "Admin API returned an unexpected response shape" };
  }
  return { outcome: "ok", data: body };
}
