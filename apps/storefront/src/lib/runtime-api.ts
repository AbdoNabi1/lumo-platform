const RUNTIME_API_URL = process.env.RUNTIME_API_URL ?? "http://localhost:3080";
const TENANT_ID = process.env.TENANT_DEFAULT_ID ?? "tenant-local";

export interface ProductVariantSummary {
  readonly id: string;
  readonly sku: string;
  readonly priceAmountMinor: number;
  readonly currency: string;
}

export interface ProductSummary {
  readonly id: string;
  readonly sku: string;
  readonly name: string;
  readonly slug: string;
  readonly status: string;
  readonly variants: readonly ProductVariantSummary[];
}

export interface CategorySummary {
  readonly id: string;
  readonly name: string;
  readonly slug: string;
  readonly parentId: string | null;
}

export interface CollectionSummary {
  readonly id: string;
  readonly name: string;
  readonly slug: string;
  readonly status: string;
  readonly productIds: readonly string[];
}

export interface PriceSummary {
  readonly id: string;
  readonly productId: string;
  readonly amountMinor: number;
  readonly currency: string;
  readonly status: string;
}

export interface InventoryItemSummary {
  readonly id: string;
  readonly productId: string;
  readonly warehouseId: string;
  readonly onHand: number;
  readonly reserved: number;
  readonly available: number;
}

/**
 * Fetches a cursor-paginated PUBLIC list route from the Runtime API for the storefront's server
 * components (Phase 9 hardening). Previously this module authenticated as an admin principal —
 * minting a Hydra `client_credentials` token with `audience: "lumo-admin"` via a hardcoded dev
 * secret with no environment gate — to call the same admin-guarded routes `apps/admin` itself uses.
 * The storefront is a customer-facing surface; it has no business holding admin credentials, and a
 * hardcoded fallback secret with no gate was a real finding, not a hypothetical one. The Runtime
 * Gateway now exposes these five reads at genuinely public, unauthenticated `/public/*` paths
 * (`apps/admin/src/http/public-catalog-routes.ts`) — no token to mint, no secret to hardcode. Never
 * throws: any failure (the Runtime API down, a non-200 response) is swallowed and `null` is returned
 * so `next dev`/`next build` keep working before anyone has run the infra stack — every page
 * consuming this degrades to a friendly fallback, never a hard error.
 */
async function fetchList<T>(path: string): Promise<readonly T[] | null> {
  try {
    const response = await fetch(`${RUNTIME_API_URL}${path}`, {
      headers: { "x-tenant-id": TENANT_ID },
      cache: "no-store",
    });
    if (!response.ok) return null;
    const json = (await response.json()) as { items?: readonly T[] };
    return json.items ?? [];
  } catch {
    return null;
  }
}

/** Products — Catalog (`GET /public/products`, Phase 9). */
export function getProducts(): Promise<readonly ProductSummary[] | null> {
  return fetchList<ProductSummary>("/api/v1/public/products");
}

/** Categories — Catalog (`GET /public/categories`, Phase 9). */
export function getCategories(): Promise<readonly CategorySummary[] | null> {
  return fetchList<CategorySummary>("/api/v1/public/categories");
}

/** Collections — Catalog (`GET /public/collections`, Phase 9). */
export function getCollections(): Promise<readonly CollectionSummary[] | null> {
  return fetchList<CollectionSummary>("/api/v1/public/collections");
}

/** Published prices — Pricing (`GET /public/prices`, Phase 9). */
export function getPrices(): Promise<readonly PriceSummary[] | null> {
  return fetchList<PriceSummary>("/api/v1/public/prices");
}

/** Stock levels — Inventory (`GET /public/inventory`, Phase 9). */
export function getInventory(): Promise<readonly InventoryItemSummary[] | null> {
  return fetchList<InventoryItemSummary>("/api/v1/public/inventory");
}
