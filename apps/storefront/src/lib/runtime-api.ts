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

export interface CartItemSummary {
  readonly productId: string;
  readonly quantity: number;
  readonly unitPriceAmountMinor: number;
  readonly currency: string;
  readonly lineTotalAmountMinor: number;
  readonly metadata?: Readonly<Record<string, unknown>>;
}

export interface CartSummary {
  readonly id: string;
  readonly status: string;
  readonly currency: string;
  readonly isGuest: boolean;
  readonly items: readonly CartItemSummary[];
  readonly subtotalAmountMinor: number;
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
/** The routes' own cursor-pagination ceiling (`packages/repository`'s `MAX_PAGE_SIZE`). */
const MAX_PAGE_SIZE = 100;

async function fetchList<T>(path: string, first?: number): Promise<readonly T[] | null> {
  try {
    const query = first !== undefined ? `?first=${first}` : "";
    const response = await fetch(`${RUNTIME_API_URL}${path}${query}`, {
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

/**
 * Fetches a single-item PUBLIC route. Unlike `fetchList` (which collapses every failure to
 * `null`), this returns the real HTTP status alongside the body — Cart's empty-state (404, no
 * cart yet) and error-state (network/5xx failure) render differently, so the caller needs to
 * tell them apart rather than have both collapse to the same "no data" signal.
 */
async function fetchItem<T>(
  path: string,
): Promise<{ readonly status: number; readonly body: T | null }> {
  try {
    const response = await fetch(`${RUNTIME_API_URL}${path}`, {
      headers: { "x-tenant-id": TENANT_ID },
      cache: "no-store",
    });
    if (!response.ok) return { status: response.status, body: null };
    return { status: response.status, body: (await response.json()) as T };
  } catch {
    return { status: 0, body: null };
  }
}

/**
 * Posts to a PUBLIC mutation route (Phase 17.1). Unlike `fetchItem`, the body is read regardless
 * of status: a 404 (unowned/unknown cart) or 422 (validation) still carries a JSON error envelope
 * the caller may want to distinguish from a network failure — only a thrown exception (the Runtime
 * API unreachable) collapses to `status: 0, body: null`.
 */
async function postItem<T>(
  path: string,
  body: unknown,
): Promise<{ readonly status: number; readonly body: T | null }> {
  try {
    const response = await fetch(`${RUNTIME_API_URL}${path}`, {
      method: "POST",
      headers: { "x-tenant-id": TENANT_ID, "content-type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
    });
    const parsed = (await response.json().catch(() => null)) as T | null;
    return { status: response.status, body: parsed };
  } catch {
    return { status: 0, body: null };
  }
}

/**
 * Products — Catalog (`GET /public/products`, Phase 9). No public by-slug/by-id route exists,
 * so resolving a single product (Phase 2's Product Detail page) reads this same list at the
 * route's own page-size ceiling (`first=100`) and filters client-side — a real limitation on
 * catalogs larger than 100 products, not a hidden one; see the Phase 2 report.
 */
export function getProducts(
  first: number = MAX_PAGE_SIZE,
): Promise<readonly ProductSummary[] | null> {
  return fetchList<ProductSummary>("/api/v1/public/products", first);
}

/** Categories — Catalog (`GET /public/categories`, Phase 9). */
export function getCategories(): Promise<readonly CategorySummary[] | null> {
  return fetchList<CategorySummary>("/api/v1/public/categories");
}

/** Collections — Catalog (`GET /public/collections`, Phase 9). Same by-slug caveat as products. */
export function getCollections(
  first: number = MAX_PAGE_SIZE,
): Promise<readonly CollectionSummary[] | null> {
  return fetchList<CollectionSummary>("/api/v1/public/collections", first);
}

/**
 * Prices — Pricing (`GET /public/prices`, Phase 9). Despite the route's summary comment
 * ("list published prices"), `ListPrices` filters only soft-deleted rows, not `status` — this
 * can return `"draft"` prices too. Callers must filter `status === "published"` themselves;
 * see `resolvePublishedPrice` in `lib/catalog.ts`, which is the only place this should happen.
 */
export function getPrices(first: number = MAX_PAGE_SIZE): Promise<readonly PriceSummary[] | null> {
  return fetchList<PriceSummary>("/api/v1/public/prices", first);
}

/** Stock levels — Inventory (`GET /public/inventory`, Phase 9). */
export function getInventory(
  first: number = MAX_PAGE_SIZE,
): Promise<readonly InventoryItemSummary[] | null> {
  return fetchList<InventoryItemSummary>("/api/v1/public/inventory", first);
}

export interface CurrentCartResponse {
  readonly cart: CartSummary | null;
}

export interface AddCartItemInput {
  readonly sessionRef: string;
  readonly productId: string;
  readonly quantity: number;
  readonly inventoryAvailable?: number;
}

/**
 * The guest Cart transport (Phase 17.1 — Guest Cart Foundation). Every call carries the caller's
 * `sessionRef` — read server-side from the storefront's own HttpOnly session cookie
 * (`apps/storefront/src/app/cart/actions.ts`), never accepted from the browser directly — which
 * the Runtime API checks against `cart.sessionRef` before any read/mutation. `POST` bodies never
 * carry a `customerRef`: these routes create and operate on guest carts only.
 *
 * `AddCartItemInput` carries no `unitPriceAmountMinor`/`currency` (H-01 remediation, Phase 17.1
 * security follow-up) — the route rejects those fields outright now; the price is always resolved
 * server-side from Pricing's published-price data, never from whatever this module sends.
 */
export function getCurrentCart(
  sessionRef: string,
): Promise<{ readonly status: number; readonly body: CurrentCartResponse | null }> {
  return fetchItem<CurrentCartResponse>(
    `/api/v1/public/carts/current?sessionRef=${encodeURIComponent(sessionRef)}`,
  );
}

export function createCart(
  sessionRef: string,
  currency: string,
): Promise<{ readonly status: number; readonly body: CartSummary | null }> {
  return postItem<CartSummary>("/api/v1/public/carts", { sessionRef, currency });
}

export function addCartItem(
  cartId: string,
  input: AddCartItemInput,
): Promise<{ readonly status: number; readonly body: CartSummary | null }> {
  return postItem<CartSummary>(`/api/v1/public/carts/${encodeURIComponent(cartId)}/items`, input);
}

export function changeCartItemQuantity(
  cartId: string,
  sessionRef: string,
  productId: string,
  quantity: number,
): Promise<{ readonly status: number; readonly body: CartSummary | null }> {
  return postItem<CartSummary>(
    `/api/v1/public/carts/${encodeURIComponent(cartId)}/items/quantity`,
    { sessionRef, productId, quantity },
  );
}

export function removeCartItem(
  cartId: string,
  sessionRef: string,
  productId: string,
): Promise<{ readonly status: number; readonly body: CartSummary | null }> {
  return postItem<CartSummary>(`/api/v1/public/carts/${encodeURIComponent(cartId)}/items/remove`, {
    sessionRef,
    productId,
  });
}

export function clearCart(
  cartId: string,
  sessionRef: string,
): Promise<{ readonly status: number; readonly body: CartSummary | null }> {
  return postItem<CartSummary>(`/api/v1/public/carts/${encodeURIComponent(cartId)}/clear`, {
    sessionRef,
  });
}
