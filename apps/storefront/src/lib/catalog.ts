import {
  getCollections,
  getInventory,
  getPrices,
  getProducts,
  type CollectionSummary,
  type PriceSummary,
  type ProductSummary,
} from "./runtime-api";

/**
 * Storefront-facing catalog resolution. Every public list route in `runtime-api.ts` returns
 * every row regardless of publish state (`ListProducts`/`ListCollections`/`ListPrices` filter
 * only soft-deleted rows — confirmed by reading `services/catalog`/`services/pricing`'s
 * in-memory repositories) — so "published" is enforced here, once, rather than trusted from
 * the wire. No product/collection this module resolves as `"ok"` can be a draft, a scheduled
 * item, or an archived one.
 */

export type PublishedProduct = Omit<ProductSummary, "status"> & { readonly status: "published" };
export type PublishedCollection = Omit<CollectionSummary, "status"> & {
  readonly status: "published";
};

function isPublishedProduct(product: ProductSummary): product is PublishedProduct {
  return product.status === "published";
}

function isPublishedCollection(collection: CollectionSummary): collection is PublishedCollection {
  return collection.status === "published";
}

export type ProductLookupResult =
  | { readonly status: "ok"; readonly product: PublishedProduct }
  | { readonly status: "not-found" }
  | { readonly status: "error" };

export type ProductListResult =
  | { readonly status: "ok"; readonly products: readonly PublishedProduct[] }
  | { readonly status: "error" };

export type CollectionLookupResult =
  | {
      readonly status: "ok";
      readonly collection: PublishedCollection;
      readonly products: readonly PublishedProduct[];
    }
  | { readonly status: "not-found" }
  | { readonly status: "error" };

/** Every published product, degrading to `"error"` only when the API call itself failed. */
export async function listPublishedProducts(): Promise<ProductListResult> {
  const products = await getProducts();
  if (products === null) return { status: "error" };
  return { status: "ok", products: products.filter(isPublishedProduct) };
}

/** Every published collection. */
export async function listPublishedCollections(): Promise<
  | { readonly status: "ok"; readonly collections: readonly PublishedCollection[] }
  | { readonly status: "error" }
> {
  const collections = await getCollections();
  if (collections === null) return { status: "error" };
  return { status: "ok", collections: collections.filter(isPublishedCollection) };
}

/**
 * Resolves one product by slug. No public by-slug route exists, so this reads the list route
 * (already fetched at its `first=100` ceiling) and finds the match — see `runtime-api.ts`'s
 * doc comment for the scale caveat. A product that exists but isn't published resolves to
 * `"not-found"`, matching what a shopper should see: it isn't for sale yet.
 */
export async function resolveProductBySlug(slug: string): Promise<ProductLookupResult> {
  const products = await getProducts();
  if (products === null) return { status: "error" };
  const match = products.find((product) => product.slug === slug);
  if (match === undefined || !isPublishedProduct(match)) return { status: "not-found" };
  return { status: "ok", product: match };
}

/** Resolves one collection by slug, plus its published member products. */
export async function resolveCollectionBySlug(slug: string): Promise<CollectionLookupResult> {
  const [collections, products] = await Promise.all([getCollections(), getProducts()]);
  if (collections === null || products === null) return { status: "error" };

  const match = collections.find((collection) => collection.slug === slug);
  if (match === undefined || !isPublishedCollection(match)) return { status: "not-found" };

  const memberIds = new Set(match.productIds);
  const members = products
    .filter((product) => memberIds.has(product.id))
    .filter(isPublishedProduct);
  return { status: "ok", collection: match, products: members };
}

export type PriceResolution =
  | { readonly status: "ok"; readonly amountMinor: number; readonly currency: string }
  | { readonly status: "unavailable" }
  /**
   * More than one row is `"published"` for the same product — a real backend gap (Pricing has
   * no invariant preventing concurrently-published prices; `CPI-3` in
   * `docs/ui/PLATFORM_FEATURE_INVENTORY.md`). Picking one silently would risk showing a wrong
   * amount to a shopper, so this is surfaced as its own state instead of guessed at.
   */
  | { readonly status: "ambiguous" };

/** A lookup table of every product's resolved published price, built from one `getPrices()` call. */
export class PriceBook {
  private readonly byProduct = new Map<string, PriceSummary[]>();

  private constructor(prices: readonly PriceSummary[]) {
    for (const price of prices) {
      if (price.status !== "published") continue;
      const bucket = this.byProduct.get(price.productId);
      if (bucket === undefined) {
        this.byProduct.set(price.productId, [price]);
      } else {
        bucket.push(price);
      }
    }
  }

  static async load(): Promise<PriceBook | null> {
    const prices = await getPrices();
    if (prices === null) return null;
    return new PriceBook(prices);
  }

  resolve(productId: string): PriceResolution {
    const bucket = this.byProduct.get(productId);
    if (bucket === undefined || bucket.length === 0) return { status: "unavailable" };
    if (bucket.length > 1) return { status: "ambiguous" };
    const [price] = bucket;
    if (price === undefined) return { status: "unavailable" };
    return { status: "ok", amountMinor: price.amountMinor, currency: price.currency };
  }
}

export type AvailabilityResolution =
  { readonly status: "ok"; readonly available: number } | { readonly status: "unknown" };

/** A lookup table of every product's total availability (summed across warehouses). */
export class AvailabilityBook {
  private readonly byProduct = new Map<string, number>();

  private constructor(
    items: readonly { readonly productId: string; readonly available: number }[],
  ) {
    for (const item of items) {
      this.byProduct.set(
        item.productId,
        (this.byProduct.get(item.productId) ?? 0) + item.available,
      );
    }
  }

  static async load(): Promise<AvailabilityBook | null> {
    const items = await getInventory();
    if (items === null) return null;
    return new AvailabilityBook(items);
  }

  resolve(productId: string): AvailabilityResolution {
    const available = this.byProduct.get(productId);
    if (available === undefined) return { status: "unknown" };
    return { status: "ok", available };
  }
}
