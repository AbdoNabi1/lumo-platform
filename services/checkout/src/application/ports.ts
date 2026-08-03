import type { CheckoutItem } from "../domain/value-objects/checkout-item";

export interface PricingValidationResult {
  readonly valid: boolean;
  readonly reason?: string;
}

/** Requests price validation for the session's item snapshots — Checkout never prices anything itself. */
export interface PricingValidationPort {
  validate(items: readonly CheckoutItem[], currency: string): Promise<PricingValidationResult>;
}

export interface InventoryValidationResult {
  readonly valid: boolean;
  readonly reason?: string;
}

/** Requests stock-availability validation — Checkout never reserves/modifies stock itself. */
export interface InventoryValidationPort {
  validate(items: readonly CheckoutItem[]): Promise<InventoryValidationResult>;
}

export interface TaxCalculationResult {
  readonly taxMinor: number;
}

/** Requests a tax calculation from Finance (ADR-0024) — Checkout stores the returned snapshot verbatim, never computes tax. */
export interface TaxCalculationPort {
  calculate(
    items: readonly CheckoutItem[],
    shippingAddress: { readonly country: string },
    currency: string,
  ): Promise<TaxCalculationResult>;
}

export interface ShippingQuote {
  readonly method: string;
  readonly rateAmountMinor: number;
}

/** Requests shipping rate quotes from Shipping — Checkout stores the chosen quote's snapshot verbatim, never computes rates. */
export interface ShippingCalculationPort {
  quote(
    shippingAddress: { readonly country: string; readonly postalCode: string },
    currency: string,
  ): Promise<readonly ShippingQuote[]>;
}

export interface PromotionValidationResult {
  readonly valid: boolean;
  readonly discountMinor: number;
  readonly reason?: string;
}

/** Requests promotion/coupon validation — Checkout is reference-only, never computes/applies a discount itself. */
export interface PromotionValidationPort {
  validate(promotionRef: string | undefined, currency: string): Promise<PromotionValidationResult>;
}
