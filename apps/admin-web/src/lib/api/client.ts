/**
 * Shared server-only fetch helper for the runtime admin API (`apps/runtime`, served by
 * `apps/admin`'s routes) — factored out of `orders.ts`'s original `fetchRecentOrders` so
 * `customers.ts`/`payments.ts` don't duplicate the same auth/error handling. Server-side only,
 * never called from browser JS: the runtime API has no CORS configured
 * (`packages/http/src/server.ts`), and a bearer credential must never reach client code.
 * `RUNTIME_API_URL`/`TENANT_DEFAULT_ID` reuse the same env vars `apps/storefront/src/lib/
 * runtime-api.ts` already reads for the same runtime process — not new configuration surface.
 *
 * Phase A.32: `admin-web` now has a real per-request session (the Hydra-issued JWT in the
 * `lumo_admin_session` cookie — see `lib/auth/session.ts` and `middleware.ts`), so the logged-in
 * staff member's own token is forwarded when present. `ADMIN_API_TOKEN` remains the fallback
 * server-to-server credential for contexts with no session (e.g. build-time rendering) — its
 * absence or rejection by the API is a normal, expected outcome here (`"unauthorized"`), not an
 * error to hide.
 *
 * Phase A.34 (A.33 P0 #7, P1 #6): `RUNTIME_API_URL`/`TENANT_DEFAULT_ID` now fail closed outside
 * `APP_ENV=local|development` instead of silently targeting `localhost` (`lib/env.ts`), and every
 * fetch has a timeout (`lib/fetch-with-timeout.ts`) so a hung Admin API no longer hangs this
 * Suspense boundary indefinitely.
 */
import { readSession } from "@/lib/auth/session";
import { requireProdEnv } from "@/lib/env";
import { fetchWithTimeout } from "@/lib/fetch-with-timeout";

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
  const runtimeApiUrl = requireProdEnv("RUNTIME_API_URL", DEFAULT_RUNTIME_API_URL);
  const tenantId = requireProdEnv("TENANT_DEFAULT_ID", DEFAULT_TENANT_ID);
  const session = await readSession();
  const token = session?.token ?? process.env["ADMIN_API_TOKEN"];

  const headers: Record<string, string> = { "x-tenant-id": tenantId };
  if (token !== undefined && token.length > 0) {
    headers["authorization"] = `Bearer ${token}`;
  }

  let response: Response;
  try {
    response = await fetchWithTimeout(`${runtimeApiUrl}${path}`, { headers, cache: "no-store" });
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
