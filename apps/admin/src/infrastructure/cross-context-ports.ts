import type { LookupCouponByCode, PromotionsPort } from "@platform/coupons";
import type { CalculateTax, QuoteShippingRates } from "@platform/finance";
import type { ShippingProviderPort } from "@platform/fulfillment";
import type { CheckAvailability } from "@platform/inventory";
import type { CreateNotification } from "@platform/notifications";
import type { NotificationPort as OrdersNotificationPort } from "@platform/orders";
import type { ValidatePriceLines } from "@platform/pricing";
import type { CheckPromotionActive, EvaluatePromotion, PromotionReward } from "@platform/promotions";
import type { CreateShipment } from "@platform/shipping";
import type {
  InventoryValidationPort,
  PricingValidationPort,
  PromotionValidationPort,
  ShippingCalculationPort,
  TaxCalculationPort,
} from "@platform/checkout";

/**
 * Real cross-context port adapters (Integration Sprint, Phase 1). Each wraps another context's
 * typed application-layer use case (never a repository, never the HTTP-shaped `*Controller`) and
 * is composed here — the only place `no-cross-service-internals` (`.dependency-cruiser.cjs`)
 * permits a caller to see more than one service's public barrel. They add no business logic of
 * their own: every decision still belongs to the owning context.
 */

/** Real `PromotionsPort` for Coupons — Promotions is the only source of truth for `active`. */
export class RealPromotionsPort implements PromotionsPort {
  constructor(private readonly checkPromotionActive: CheckPromotionActive) {}

  async isActive(promotionRef: string): Promise<{ readonly active: boolean }> {
    const result = await this.checkPromotionActive.execute({ promotionId: promotionRef });
    // Fail-closed: an unknown/deleted promotion cannot authorize a coupon redemption.
    if (!result.ok) return { active: false };
    return { active: result.value.active };
  }
}

/** Real `InventoryValidationPort` for Checkout — Inventory is the only source of truth for stock. */
export class RealInventoryValidationPort implements InventoryValidationPort {
  constructor(private readonly checkAvailability: CheckAvailability) {}

  async validate(input: {
    readonly lines: readonly { readonly productRef: string; readonly quantity: number }[];
  }): Promise<{
    readonly valid: boolean;
    readonly availability: readonly { readonly productRef: string; readonly available: number }[];
  }> {
    const productIds = [...new Set(input.lines.map((l) => l.productRef))];
    const result = await this.checkAvailability.execute({ productIds });
    // Structural failure only (e.g. Inventory itself errored) — quantity-sufficiency is judged by
    // the caller from `availability`, exactly as the existing `ValidateCheckout` use case already
    // does for the in-memory stub (no duplicated sufficiency logic).
    if (!result.ok) return { valid: false, availability: [] };
    return {
      valid: true,
      availability: result.value.availability.map((a) => ({
        productRef: a.productId,
        available: a.available,
      })),
    };
  }
}

/** Real `PricingValidationPort` for Checkout — Pricing is the only source of truth for prices. */
export class RealPricingValidationPort implements PricingValidationPort {
  constructor(private readonly validatePriceLines: ValidatePriceLines) {}

  async validate(input: {
    readonly lines: readonly { readonly productRef: string; readonly unitPriceMinor: number }[];
    readonly currency: string;
  }): Promise<{ readonly valid: boolean; readonly issues: readonly string[] }> {
    const result = await this.validatePriceLines.execute({
      lines: input.lines.map((l) => ({ productId: l.productRef, unitAmountMinor: l.unitPriceMinor })),
      currency: input.currency,
    });
    if (!result.ok) return { valid: false, issues: ["pricing_validation_failed"] };
    return result.value;
  }
}

/**
 * Sums the cart-level monetary discount from a promotion's rewards. Only `scope: "cart"` rewards
 * of kind `percentage`/`fixed` are resolvable from what `PromotionValidationPort` carries today
 * (subtotal + quantity + product refs, no per-line pricing) — `product`/`category`/`shipping`
 * scope and `free_shipping`/`buy_x_get_y` kinds need per-line detail the port doesn't have and are
 * deliberately left at 0 rather than guessed. Extending the port is a follow-up, not a fabrication.
 */
function sumCartRewardDiscount(rewards: readonly PromotionReward[], subtotalMinor: number): number {
  let discountMinor = 0;
  for (const reward of rewards) {
    if (reward.scope !== "cart") continue;
    if (reward.kind === "percentage") discountMinor += Math.round((subtotalMinor * reward.value) / 100);
    else if (reward.kind === "fixed") discountMinor += reward.value;
  }
  return Math.min(discountMinor, subtotalMinor);
}

/**
 * Real `PromotionValidationPort` for Checkout — composes Coupons (code → authorized promotion,
 * eligibility) with Promotions (rule evaluation → rewards). Neither owning context is duplicated:
 * Coupons still owns authorization, Promotions still owns rules/rewards: this only combines their
 * two typed answers into the one shape Checkout's port expects.
 */
export class RealPromotionValidationPort implements PromotionValidationPort {
  constructor(
    private readonly lookupCouponByCode: LookupCouponByCode,
    private readonly evaluatePromotion: EvaluatePromotion,
  ) {}

  async validate(input: {
    readonly couponCodes: readonly string[];
    readonly subtotalMinor: number;
    readonly currency: string;
    readonly totalQuantity: number;
    readonly productRefs: readonly string[];
  }): Promise<{ readonly valid: boolean; readonly discountMinor: number }> {
    if (input.couponCodes.length === 0) return { valid: true, discountMinor: 0 };

    let discountMinor = 0;
    for (const code of input.couponCodes) {
      const lookup = await this.lookupCouponByCode.execute({ code });
      if (!lookup.ok || !lookup.value.valid || lookup.value.promotionRef === undefined) {
        return { valid: false, discountMinor: 0 };
      }
      const evaluated = await this.evaluatePromotion.execute({
        promotionId: lookup.value.promotionRef,
        cartSubtotalMinor: input.subtotalMinor,
        totalQuantity: input.totalQuantity,
        productRefs: input.productRefs,
      });
      if (!evaluated.ok || !evaluated.value.applicable) {
        return { valid: false, discountMinor: 0 };
      }
      discountMinor += sumCartRewardDiscount(evaluated.value.rewards, input.subtotalMinor);
    }
    return { valid: true, discountMinor: Math.min(discountMinor, input.subtotalMinor) };
  }
}

/** Real `TaxCalculationPort` for Checkout — Finance is the only source of truth for tax. */
export class RealTaxCalculationPort implements TaxCalculationPort {
  constructor(private readonly calculateTax: CalculateTax) {}

  async calculate(input: {
    readonly lines: readonly { readonly quantity: number; readonly unitPriceMinor: number }[];
    readonly shippingAddress: { readonly country: string };
    readonly currency: string;
  }): Promise<{ readonly taxMinor: number }> {
    const result = await this.calculateTax.execute({
      lines: input.lines.map((l) => ({ quantity: l.quantity, unitPriceMinor: l.unitPriceMinor })),
      jurisdiction: input.shippingAddress.country,
      currency: input.currency,
    });
    // No TaxProfile configured for this jurisdiction is a legitimate zero-tax outcome (`taxMinor:
    // 0` via `ok()`, empty `applicableRates`) — Finance returns an error `Result` only for a
    // genuinely malformed line/currency, which `TaxCalculationPort`'s signature has no channel for
    // (same constraint the in-memory stub has), so it surfaces as a thrown error rather than being
    // silently coerced to a wrong "0 tax" answer.
    if (!result.ok) throw result.error;
    return { taxMinor: result.value.taxMinor };
  }
}

/**
 * Real `ShippingCalculationPort` for Checkout — Finance is the source of truth for the money
 * (`QuoteShippingRates`, same pattern as tax); Shipping (services/shipping) stays logistics-only
 * and never computes a rate. See the Integration Sprint decision recorded alongside `CalculateTax`.
 */
export class RealShippingCalculationPort implements ShippingCalculationPort {
  constructor(private readonly quoteShippingRates: QuoteShippingRates) {}

  async quote(input: {
    readonly shippingAddress: { readonly country: string };
    readonly currency: string;
  }): Promise<{ readonly options: readonly { readonly method: string; readonly amountMinor: number }[] }> {
    const result = await this.quoteShippingRates.execute({
      jurisdiction: input.shippingAddress.country,
      currency: input.currency,
    });
    // Same signature constraint as `RealTaxCalculationPort` — `ShippingCalculationPort` has no
    // failure channel, and `QuoteShippingRates` is a pure read that never returns an error Result
    // in practice (no line-level validation to fail), so this branch is unreachable defensive code.
    if (!result.ok) return { options: [] };
    return { options: result.value.options };
  }
}

/**
 * Real `NotificationPort` for Orders — Notifications is the only source of truth for delivery.
 * `CreateOrderFromCheckout` calls this synchronously right after creating the order (a lightweight
 * "order received" acknowledgement); the purchase saga's own `sendConfirmation` step fires a
 * separate, later "order confirmed" notification once payment is truly settled — two distinct real
 * business moments through the one reused `CreateNotification` use case, not duplicated logic.
 */
export class RealOrdersNotificationPort implements OrdersNotificationPort {
  constructor(private readonly createNotification: CreateNotification) {}

  async notify(input: { readonly orderRef: string; readonly customerRef: string; readonly event: string }): Promise<void> {
    const result = await this.createNotification.execute({
      idempotencyKey: `order-${input.event}-${input.orderRef}`,
      sourceRef: input.orderRef,
      recipient: { recipientRef: input.customerRef },
      channels: ["email"],
      template: { templateKey: `order-${input.event}`, bodyTemplate: "Your order {{orderRef}} was {{event}}." },
      variables: { orderRef: input.orderRef, event: input.event },
    });
    if (!result.ok) throw result.error;
  }
}

/**
 * Real `ShippingProviderPort` for Fulfillment (architecture correction, 2026-07-26 — user directive):
 * Shipping is the SINGLE owner of all carrier integration; Fulfillment must never call a carrier
 * directly. This adapter is the only bridge — it calls Shipping's own `CreateShipment` use case
 * (carrier/service intentionally omitted so Shipping decides internally) and hands back nothing but
 * an opaque `shipmentRef`. No carrier logic, no orchestration duplicated: Shipping still owns every
 * decision, this only satisfies Fulfillment's outbound port shape.
 */
export class RealShippingRequestPort implements ShippingProviderPort {
  constructor(private readonly shippingCreateShipment: CreateShipment) {}

  // `destination`/`idempotencyKey` are part of Fulfillment's port shape but Shipping's own
  // `CreateShipment` use case needs neither (destination is a `CreateLabel`-time concern; Shipping
  // has no idempotency key on this use case yet — a pre-existing gap, not introduced here, same as
  // the in-memory stub this replaces, which also ignored both).
  async createShipment(input: {
    readonly orderRef: string;
    readonly fulfillmentRef: string;
    readonly destination: { readonly country: string; readonly postalCode: string };
    readonly packages: readonly { readonly reference: string; readonly itemRefs: readonly string[]; readonly weightGrams?: number }[];
    readonly idempotencyKey: string;
  }): Promise<{ readonly shipmentRef: string }> {
    const result = await this.shippingCreateShipment.execute({
      orderRef: input.orderRef,
      fulfillmentRef: input.fulfillmentRef,
      packages: input.packages,
    });
    if (!result.ok) throw result.error;
    return { shipmentRef: result.value.shipmentId };
  }
}
