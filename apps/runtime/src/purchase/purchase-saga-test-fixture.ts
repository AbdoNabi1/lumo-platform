import type { Clock, IdGenerator } from "@platform/contracts";
import { InMemoryEventSerializer } from "@platform/domain-events/testing";
import {
  RealInventoryValidationPort,
  RealOrdersNotificationPort,
  RealPricingValidationPort,
  RealPromotionsPort,
  RealPromotionValidationPort,
  RealShippingCalculationPort,
  RealTaxCalculationPort,
} from "@platform/admin";
import { wireCatalog } from "@platform/catalog";
import { wireCheckout } from "@platform/checkout";
import { wireCoupons } from "@platform/coupons";
import { wireFinance } from "@platform/finance";
import { wireInventory } from "@platform/inventory";
import { wireNotifications } from "@platform/notifications";
import { wireOrders } from "@platform/orders";
import { wirePayments } from "@platform/payments";
import { wirePricing } from "@platform/pricing";
import { wirePromotions } from "@platform/promotions";
import { RuntimePurchaseSagaActivities } from "../purchase-saga-activities";

function sequentialIds(): IdGenerator {
  let counter = 0;
  return { generate: () => `id-${(counter += 1)}` };
}

export const testClock: Clock = { now: () => new Date("2026-06-30T00:00:00.000Z") };
export const usAddress = { name: "Ada", line1: "1 St", city: "Town", postalCode: "12345", country: "US" };

/**
 * Wires every context the purchase saga touches, in-memory (no Prisma — this environment has no
 * live Postgres, consistent with every prior sprint's documented constraint), using the SAME real
 * cross-context adapter classes `apps/admin`/`apps/runtime`'s production composition uses — proving
 * the saga activities call real application-layer logic end to end, not fakes. Shared by
 * `purchase-saga-activities.e2e.test.ts` and `purchase-saga-routes.test.ts` so the wiring is
 * defined once, not duplicated per test file.
 */
export function wireAll(clock: Clock = testClock) {
  const base = { serializer: new InMemoryEventSerializer(), idGenerator: sequentialIds(), clock };
  const catalog = wireCatalog(base);
  const promotions = wirePromotions(base);
  const coupons = wireCoupons({ ...base, promotions: new RealPromotionsPort(promotions.queries.checkPromotionActive) });
  const pricing = wirePricing(base);
  const inventory = wireInventory(base);
  const finance = wireFinance(base);
  const checkout = wireCheckout({
    ...base,
    inventory: new RealInventoryValidationPort(inventory.queries.checkAvailability),
    pricing: new RealPricingValidationPort(pricing.queries.validatePriceLines),
    promotion: new RealPromotionValidationPort(coupons.queries.lookupCouponByCode, promotions.queries.evaluatePromotion),
    tax: new RealTaxCalculationPort(finance.queries.calculateTax),
    shipping: new RealShippingCalculationPort(finance.queries.quoteShippingRates),
  });
  const payments = wirePayments(base);
  const notifications = wireNotifications(base);
  const orders = wireOrders({
    ...base,
    notifications: new RealOrdersNotificationPort(notifications.activities.createNotification),
  });

  const activities = new RuntimePurchaseSagaActivities({
    checkout: checkout.activities,
    catalog: catalog.queries,
    inventory: { ...inventory.activities, checkAvailability: inventory.queries.checkAvailability },
    payments: payments.activities,
    orders: orders.activities,
    notifications: notifications.activities,
  });

  return { catalog, pricing, inventory, checkout, payments, orders, notifications, finance, activities };
}

export type PurchaseTestApp = ReturnType<typeof wireAll>;

/**
 * Seeds a published+priced+stocked product, a shipping rate card + tax profile, and assembles a
 * fully-validated, recalculated checkout session — exactly as the storefront/API would before
 * calling the saga trigger. Returns the ids the saga needs to run.
 */
export async function seedReadyCheckout(
  app: PurchaseTestApp,
): Promise<{ readonly checkoutSessionId: string; readonly productId: string }> {
  const product = await app.catalog.products.create({
    sku: "P-1",
    name: "Toy Wagon",
    slug: "toy-wagon",
    variants: [{ sku: "P-1-RED", priceAmountMinor: 1999, currency: "USD" }],
  });
  if (product.status !== 201) throw new Error("seed: product create failed");
  const productId = (product.body as { id: string }).id;
  await app.catalog.products.publish({ productId });

  const priceList = await app.pricing.priceLists.create({ name: "Retail", currency: "USD" });
  await app.pricing.priceLists.activate({ priceListId: (priceList.body as { id: string }).id });
  const price = await app.pricing.prices.create({
    priceListId: (priceList.body as { id: string }).id,
    productId,
    amountMinor: 1999,
    currency: "USD",
  });
  if (price.status !== 201) throw new Error("seed: price create failed");
  await app.pricing.prices.publish({ priceId: (price.body as { id: string }).id });

  const stock = await app.inventory.inventory.receive({ productId, warehouseId: "wh-1", quantity: 10 });
  if (stock.status !== 200) throw new Error("seed: stock receive failed");

  // A shipping rate card + tax profile must exist for RequestShippingQuote/RequestTaxCalculation
  // to return anything — no fallback flat rate is fabricated when none is configured (real
  // behavior, not a test-only shortcut; see RealShippingCalculationPort/RealTaxCalculationPort).
  const rateCard = await app.finance.finance.defineShippingRateCard({
    subject: "ops-admin",
    name: "US Standard",
    rates: [{ method: "standard", amountMinor: 500, currency: "USD", jurisdiction: "US" }],
  });
  if (rateCard.status !== 201) throw new Error("seed: shipping rate card failed");
  const taxProfile = await app.finance.finance.defineTaxProfile({
    subject: "ops-admin",
    name: "US Sales Tax",
    rates: [{ kind: "sales_tax", basisPoints: 1000, jurisdiction: "US" }],
  });
  if (taxProfile.status !== 201) throw new Error("seed: tax profile failed");

  const started = await app.checkout.checkout.start({
    cartRef: "cart-1",
    customerRef: "customer-1",
    currency: "USD",
    items: [{ productRef: productId, quantity: 2, unitPriceMinor: 1999 }],
  });
  if (started.status !== 201) throw new Error("seed: checkout start failed");
  const checkoutSessionId = (started.body as { checkoutSessionId: string }).checkoutSessionId;

  await app.checkout.checkout.setBilling({ checkoutSessionId, address: usAddress });
  await app.checkout.checkout.setShipping({ checkoutSessionId, address: usAddress });
  const validation = await app.checkout.checkout.validate({ checkoutSessionId });
  if (!(validation.body as { valid: boolean }).valid) throw new Error("seed: checkout validation failed");
  await app.checkout.checkout.requestTax({ checkoutSessionId });
  const quote = await app.checkout.checkout.requestShipping({ checkoutSessionId });
  const [option] = (quote.body as { options: { method: string; amountMinor: number }[] }).options;
  if (option === undefined) throw new Error("seed: expected at least one shipping option");
  await app.checkout.checkout.selectShippingMethod({ checkoutSessionId, method: option.method, amountMinor: option.amountMinor });
  await app.checkout.checkout.selectPaymentMethod({ checkoutSessionId, method: "card" });
  const recalculated = await app.checkout.checkout.recalculate({ checkoutSessionId });
  if (recalculated.status !== 200) throw new Error("seed: recalculate failed");

  return { checkoutSessionId, productId };
}
