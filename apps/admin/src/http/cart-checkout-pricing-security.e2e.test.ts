import { describe, expect, it } from "vitest";
import type { Clock, IdGenerator, Principal } from "@platform/contracts";
import { InMemoryEventSerializer } from "@platform/domain-events/testing";
import { wireAdmin, type WiredAdmin } from "../composition";
import { cartRoutes } from "./cart-routes";
import { checkoutRoutes } from "./checkout-routes";
import type { RouteDefinition } from "@platform/http";

/**
 * Phase 17.2 — Authenticated Cart & Checkout pricing-manipulation regression suite.
 *
 * Drives the REAL `wireAdmin()` composition (in-memory branch) through the actual
 * `RouteDefinition.handle()` boundary for `cart-routes.ts` and `checkout-routes.ts` — same
 * technique `public-cart-routes.test.ts` used for H-01, extended to the admin-authenticated
 * surface and to Checkout's `loadItems` → `recalculateTotals` → `generatePaymentIntentRequest`
 * chain. Every attack authenticates as an ordinary `kind: "customer"` principal (never `"staff"`),
 * since `AllowAllAccessControl` (ADR-0007, permissive until Phase 2) does not currently
 * distinguish an admin/backoffice operator from any other authenticated caller — see the Phase
 * 17.2 security audit report for the full trust-boundary analysis.
 *
 * Every "attack" test below calls the route handler directly, bypassing Zod (this repo's own
 * established pattern — `public-cart-routes.test.ts` does the same) — so these tests prove the
 * *handler* ignores forged monetary fields, not merely that Zod's `.strict()` would reject them
 * over real HTTP. A companion schema-level test proves the `.strict()` rejection too.
 */

const clock: Clock = { now: () => new Date("2026-08-10T00:00:00.000Z") };

function buildAdmin(): WiredAdmin {
  let n = 0;
  const idGenerator: IdGenerator = { generate: () => `id-${(n += 1)}` };
  return wireAdmin({ serializer: new InMemoryEventSerializer(), idGenerator, clock });
}

/** The attacker: an ordinary authenticated customer — never granted any staff/admin role. */
const attacker: Principal = { id: "customer-attacker", kind: "customer", roles: [] };
/** A second, distinct customer identity — used for the cross-user cart-access check. */
const victim: Principal = { id: "customer-victim", kind: "customer", roles: [] };
/** Used only to seed price fixtures — any principal works under the current stub guard. */
const staff: Principal = { id: "staff-1", kind: "staff", roles: ["admin"] };

interface Response {
  readonly status: number;
  readonly body: unknown;
}

function byPathAndMethod(
  routes: readonly RouteDefinition[],
  method: string,
  path: string,
): RouteDefinition {
  const route = routes.find((r) => r.method === method && r.path === path);
  if (route === undefined) throw new Error(`no route ${method} ${path}`);
  return route;
}

function call(
  route: RouteDefinition,
  principal: Principal,
  params: Record<string, string>,
  body: unknown,
): Promise<Response> {
  return route.handle({
    body,
    params,
    query: {},
    context: { tenantId: "tenant-local", principal, requestId: "req-1" },
  } as never) as Promise<Response>;
}

async function createPrice(
  admin: WiredAdmin,
  productId: string,
  amountMinor: number,
  currency = "USD",
): Promise<string> {
  const created = await admin.pricing.createPrice(staff, {
    priceListId: "price-list-1",
    productId,
    amountMinor,
    currency,
  });
  if (created.status < 200 || created.status >= 300) {
    throw new Error(`createPrice failed (${created.status}): ${JSON.stringify(created.body)}`);
  }
  return (created.body as { id: string }).id;
}

/** Creates and publishes a real `Price` through the admin Pricing facade (never fabricated repository state). */
async function seedPublishedPrice(
  admin: WiredAdmin,
  productId: string,
  amountMinor: number,
  currency = "USD",
): Promise<void> {
  const id = await createPrice(admin, productId, amountMinor, currency);
  const published = await admin.pricing.publishPrice(staff, { priceId: id });
  if (published.status < 200 || published.status >= 300) {
    throw new Error(
      `seedPublishedPrice: publish failed (${published.status}): ${JSON.stringify(published.body)}`,
    );
  }
}

function unwrap<T>(response: Response, action: string): T {
  if (response.status < 200 || response.status >= 300) {
    throw new Error(`${action} failed (${response.status}): ${JSON.stringify(response.body)}`);
  }
  return response.body as T;
}

describe("Phase 17.2 — authenticated Cart admin route: forged pricing is ignored", () => {
  it("legitimate request: real published price is used", async () => {
    const admin = buildAdmin();
    await seedPublishedPrice(admin, "product-1", 1999, "USD");
    const routes = cartRoutes(admin);
    const create = byPathAndMethod(routes, "POST", "/carts");
    const addItem = byPathAndMethod(routes, "POST", "/carts/:cartId/items");

    const created = unwrap<{ cartId: string }>(
      await call(create, attacker, {}, { sessionRef: "session-attacker", currency: "USD" }),
      "create cart",
    );
    const added = unwrap<{ totalAmountMinor: number }>(
      await call(
        addItem,
        attacker,
        { cartId: created.cartId },
        { productId: "product-1", quantity: 1 },
      ),
      "add item",
    );
    expect(added.totalAmountMinor).toBe(1999);
  });

  it("Attack A (cheap price) — a forged 1-cent price is ignored; the real seeded price is used", async () => {
    const admin = buildAdmin();
    const REAL_PRICE = 1999;
    await seedPublishedPrice(admin, "product-1", REAL_PRICE, "USD");
    const routes = cartRoutes(admin);
    const create = byPathAndMethod(routes, "POST", "/carts");
    const addItem = byPathAndMethod(routes, "POST", "/carts/:cartId/items");

    const created = unwrap<{ cartId: string }>(
      await call(create, attacker, {}, { sessionRef: "session-attacker", currency: "USD" }),
      "create cart",
    );
    // Bypasses Zod entirely (handler invoked directly) — proves the handler itself never reads these fields.
    const added = await call(
      addItem,
      attacker,
      { cartId: created.cartId },
      {
        productId: "product-1",
        quantity: 1,
        unitPriceAmountMinor: 1,
        currency: "USD",
      },
    );

    expect(added.status).toBe(200);
    expect((added.body as { totalAmountMinor: number }).totalAmountMinor).toBe(REAL_PRICE);
  });

  it("Attack B (inflated price) — a forged huge price is ignored; the real seeded price is used", async () => {
    const admin = buildAdmin();
    const REAL_PRICE = 1999;
    await seedPublishedPrice(admin, "product-1", REAL_PRICE, "USD");
    const routes = cartRoutes(admin);
    const create = byPathAndMethod(routes, "POST", "/carts");
    const addItem = byPathAndMethod(routes, "POST", "/carts/:cartId/items");

    const created = unwrap<{ cartId: string }>(
      await call(create, attacker, {}, { sessionRef: "session-attacker", currency: "USD" }),
      "create cart",
    );
    const added = await call(
      addItem,
      attacker,
      { cartId: created.cartId },
      {
        productId: "product-1",
        quantity: 1,
        unitPriceAmountMinor: 999_999_999,
        currency: "USD",
      },
    );

    expect(added.status).toBe(200);
    expect((added.body as { totalAmountMinor: number }).totalAmountMinor).toBe(REAL_PRICE);
  });

  it("Attack C (currency forgery) — a forged currency cannot smuggle a price past Pricing; mismatched cart currency 409s instead", async () => {
    const admin = buildAdmin();
    // The product is only ever published in USD.
    await seedPublishedPrice(admin, "product-1", 1999, "USD");
    const routes = cartRoutes(admin);
    const create = byPathAndMethod(routes, "POST", "/carts");
    const addItem = byPathAndMethod(routes, "POST", "/carts/:cartId/items");

    const created = unwrap<{ cartId: string }>(
      await call(create, attacker, {}, { sessionRef: "session-attacker", currency: "EUR" }),
      "create cart",
    );
    const added = await call(
      addItem,
      attacker,
      { cartId: created.cartId },
      {
        productId: "product-1",
        quantity: 1,
        unitPriceAmountMinor: 1,
        currency: "EUR",
      },
    );

    // The resolved price is USD 19.99; the cart is EUR — Cart's pre-existing currency-match
    // invariant (unrelated to this fix) rejects it with 409, never with the forged EUR amount.
    expect(added.status).toBe(409);
  });

  it("unknown product (no price at all) → 422, no item persisted", async () => {
    const admin = buildAdmin();
    const routes = cartRoutes(admin);
    const create = byPathAndMethod(routes, "POST", "/carts");
    const addItem = byPathAndMethod(routes, "POST", "/carts/:cartId/items");

    const created = unwrap<{ cartId: string }>(
      await call(create, attacker, {}, { sessionRef: "session-attacker", currency: "USD" }),
      "create cart",
    );
    const added = await call(
      addItem,
      attacker,
      { cartId: created.cartId },
      {
        productId: "does-not-exist",
        quantity: 1,
      },
    );
    expect(added.status).toBe(422);
  });

  it("draft (unpublished) price → 422, treated as unavailable", async () => {
    const admin = buildAdmin();
    await createPrice(admin, "product-draft", 999, "USD"); // created but never published
    const routes = cartRoutes(admin);
    const create = byPathAndMethod(routes, "POST", "/carts");
    const addItem = byPathAndMethod(routes, "POST", "/carts/:cartId/items");

    const created = unwrap<{ cartId: string }>(
      await call(create, attacker, {}, { sessionRef: "session-attacker", currency: "USD" }),
      "create cart",
    );
    const added = await call(
      addItem,
      attacker,
      { cartId: created.cartId },
      {
        productId: "product-draft",
        quantity: 1,
      },
    );
    expect(added.status).toBe(422);
  });

  it("ambiguous price (two published rows for one product) → 422, never guessed at", async () => {
    const admin = buildAdmin();
    await seedPublishedPrice(admin, "product-ambiguous", 500, "USD");
    await seedPublishedPrice(admin, "product-ambiguous", 700, "USD");
    const routes = cartRoutes(admin);
    const create = byPathAndMethod(routes, "POST", "/carts");
    const addItem = byPathAndMethod(routes, "POST", "/carts/:cartId/items");

    const created = unwrap<{ cartId: string }>(
      await call(create, attacker, {}, { sessionRef: "session-attacker", currency: "USD" }),
      "create cart",
    );
    const added = await call(
      addItem,
      attacker,
      { cartId: created.cartId },
      {
        productId: "product-ambiguous",
        quantity: 1,
      },
    );
    expect(added.status).toBe(422);
  });

  it("schema-level rejection: a real HTTP request carrying unitPriceAmountMinor/currency fails Zod validation", () => {
    const routes = cartRoutes(buildAdmin());
    const addItemSchema = byPathAndMethod(routes, "POST", "/carts/:cartId/items").schema?.body;
    const replaceSchema = byPathAndMethod(routes, "POST", "/carts/:cartId/items/replace").schema
      ?.body;
    expect(
      addItemSchema?.safeParse({
        productId: "p-1",
        quantity: 1,
        unitPriceAmountMinor: 1,
        currency: "USD",
      }).success,
    ).toBe(false);
    expect(addItemSchema?.safeParse({ productId: "p-1", quantity: 1 }).success).toBe(true);
    expect(
      replaceSchema?.safeParse({
        oldProductId: "p-1",
        newProductId: "p-2",
        quantity: 1,
        unitPriceAmountMinor: 1,
        currency: "USD",
      }).success,
    ).toBe(false);
  });

  it("cross-cart access: an authenticated customer can still act on another customer's cart id (unchanged, pre-existing admin-facade characteristic), but the price is always authoritative", async () => {
    const admin = buildAdmin();
    const REAL_PRICE = 1999;
    await seedPublishedPrice(admin, "product-1", REAL_PRICE, "USD");
    const routes = cartRoutes(admin);
    const create = byPathAndMethod(routes, "POST", "/carts");
    const addItem = byPathAndMethod(routes, "POST", "/carts/:cartId/items");

    const victimCart = unwrap<{ cartId: string }>(
      await call(create, victim, {}, { sessionRef: "session-victim", currency: "USD" }),
      "victim creates cart",
    );
    const added = await call(
      addItem,
      attacker,
      { cartId: victimCart.cartId },
      {
        productId: "product-1",
        quantity: 1,
        unitPriceAmountMinor: 1,
        currency: "USD",
      },
    );

    // Object-level cart access is unchanged by this fix (see the audit report's Remaining Risks) —
    // what this fix guarantees is that whichever cart is touched, the price is never forgeable.
    expect(added.status).toBe(200);
    expect((added.body as { totalAmountMinor: number }).totalAmountMinor).toBe(REAL_PRICE);
  });
});

describe("Phase 17.2 — Checkout: the payment-intent amount is always re-derived from Cart, never client-supplied", () => {
  it("legitimate flow: payment-intent-request amount matches the real Cart total", async () => {
    const admin = buildAdmin();
    const REAL_PRICE = 1999;
    await seedPublishedPrice(admin, "product-1", REAL_PRICE, "USD");

    const cart = cartRoutes(admin);
    const createCart = byPathAndMethod(cart, "POST", "/carts");
    const addItem = byPathAndMethod(cart, "POST", "/carts/:cartId/items");
    const createdCart = unwrap<{ cartId: string }>(
      await call(createCart, attacker, {}, { sessionRef: "session-attacker", currency: "USD" }),
      "create cart",
    );
    unwrap(
      await call(
        addItem,
        attacker,
        { cartId: createdCart.cartId },
        { productId: "product-1", quantity: 2 },
      ),
      "add item",
    );

    const checkout = checkoutRoutes(admin);
    const start = byPathAndMethod(checkout, "POST", "/checkouts");
    const loadItems = byPathAndMethod(checkout, "POST", "/checkouts/:checkoutSessionId/items");
    const setBilling = byPathAndMethod(
      checkout,
      "POST",
      "/checkouts/:checkoutSessionId/billing-address",
    );
    const setShipping = byPathAndMethod(
      checkout,
      "POST",
      "/checkouts/:checkoutSessionId/shipping-address",
    );
    const recalc = byPathAndMethod(checkout, "POST", "/checkouts/:checkoutSessionId/recalculate");
    const selectPayment = byPathAndMethod(
      checkout,
      "POST",
      "/checkouts/:checkoutSessionId/payment-selection",
    );
    const paymentIntentRequest = byPathAndMethod(
      checkout,
      "GET",
      "/checkouts/:checkoutSessionId/payment-intent-request",
    );

    const started = unwrap<{ checkoutSessionId: string }>(
      await call(
        start,
        attacker,
        {},
        {
          cartRef: createdCart.cartId,
          sessionRef: "session-attacker",
          currency: "USD",
        },
      ),
      "start checkout",
    );
    const params = { checkoutSessionId: started.checkoutSessionId };

    unwrap(await call(loadItems, attacker, params, { cartId: createdCart.cartId }), "load items");
    const address = { line1: "1 Main St", city: "Town", postalCode: "12345", country: "US" };
    unwrap(await call(setBilling, attacker, params, address), "set billing address");
    unwrap(await call(setShipping, attacker, params, address), "set shipping address");
    unwrap(await call(recalc, attacker, params, undefined), "recalculate");
    unwrap(
      await call(selectPayment, attacker, params, { paymentMethodRef: "pm-1", provider: "stripe" }),
      "select payment",
    );

    const intentReq = unwrap<{ amountMinor: number; currency: string }>(
      await call(paymentIntentRequest, attacker, params, undefined),
      "generate payment intent request",
    );
    expect(intentReq.amountMinor).toBe(REAL_PRICE * 2);
    expect(intentReq.currency).toBe("USD");
  });

  it("Attack D — a forged raw items[] body is ignored; items are always re-derived from the named Cart", async () => {
    const admin = buildAdmin();
    const REAL_PRICE = 1999;
    await seedPublishedPrice(admin, "product-1", REAL_PRICE, "USD");

    const cart = cartRoutes(admin);
    const createCart = byPathAndMethod(cart, "POST", "/carts");
    const addItem = byPathAndMethod(cart, "POST", "/carts/:cartId/items");
    const createdCart = unwrap<{ cartId: string }>(
      await call(createCart, attacker, {}, { sessionRef: "session-attacker", currency: "USD" }),
      "create cart",
    );
    unwrap(
      await call(
        addItem,
        attacker,
        { cartId: createdCart.cartId },
        { productId: "product-1", quantity: 1 },
      ),
      "add item",
    );

    const checkout = checkoutRoutes(admin);
    const start = byPathAndMethod(checkout, "POST", "/checkouts");
    const loadItems = byPathAndMethod(checkout, "POST", "/checkouts/:checkoutSessionId/items");
    const setBilling = byPathAndMethod(
      checkout,
      "POST",
      "/checkouts/:checkoutSessionId/billing-address",
    );
    const setShipping = byPathAndMethod(
      checkout,
      "POST",
      "/checkouts/:checkoutSessionId/shipping-address",
    );
    const validate = byPathAndMethod(checkout, "POST", "/checkouts/:checkoutSessionId/validate");
    const recalc = byPathAndMethod(checkout, "POST", "/checkouts/:checkoutSessionId/recalculate");
    const selectPayment = byPathAndMethod(
      checkout,
      "POST",
      "/checkouts/:checkoutSessionId/payment-selection",
    );
    const paymentIntentRequest = byPathAndMethod(
      checkout,
      "GET",
      "/checkouts/:checkoutSessionId/payment-intent-request",
    );

    const started = unwrap<{ checkoutSessionId: string }>(
      await call(
        start,
        attacker,
        {},
        {
          cartRef: createdCart.cartId,
          sessionRef: "session-attacker",
          currency: "USD",
        },
      ),
      "start checkout",
    );
    const params = { checkoutSessionId: started.checkoutSessionId };

    // Bypasses Zod directly: smuggles a legacy-shaped forged `items` array alongside the real
    // `cartId` — the handler no longer reads `body.items` under any circumstance.
    unwrap(
      await call(loadItems, attacker, params, {
        cartId: createdCart.cartId,
        items: [{ productId: "product-1", quantity: 1, unitPriceAmountMinor: 1, currency: "USD" }],
      }),
      "load items (with smuggled forged items[])",
    );

    const address = { line1: "1 Main St", city: "Town", postalCode: "12345", country: "US" };
    unwrap(await call(setBilling, attacker, params, address), "set billing address");
    unwrap(await call(setShipping, attacker, params, address), "set shipping address");

    const validated = unwrap<{ valid: boolean }>(
      await call(validate, attacker, params, undefined),
      "validate",
    );
    expect(validated.valid).toBe(true); // the stub port itself is unchanged/out of scope — see report

    unwrap(await call(recalc, attacker, params, undefined), "recalculate");
    unwrap(
      await call(selectPayment, attacker, params, { paymentMethodRef: "pm-1", provider: "stripe" }),
      "select payment",
    );

    const intentReq = unwrap<{ amountMinor: number }>(
      await call(paymentIntentRequest, attacker, params, undefined),
      "generate payment intent request",
    );

    // PROOF: the smuggled forged 1-cent line never reached the payment-intent amount.
    expect(intentReq.amountMinor).toBe(REAL_PRICE);
    expect(intentReq.amountMinor).not.toBe(1);
  });

  it("schema-level rejection: a real HTTP request carrying a raw items[] body fails Zod validation", () => {
    const routes = checkoutRoutes(buildAdmin());
    const schema = byPathAndMethod(routes, "POST", "/checkouts/:checkoutSessionId/items").schema
      ?.body;
    expect(
      schema?.safeParse({
        items: [{ productId: "p-1", quantity: 1, unitPriceAmountMinor: 1, currency: "USD" }],
      }).success,
    ).toBe(false);
    expect(schema?.safeParse({ cartId: "cart-1" }).success).toBe(true);
  });
});
