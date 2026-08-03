/**
 * Outbound orchestration ports (hexagonal). Checkout REQUESTS calculations/validations through these
 * and stores the returned snapshots — it never performs the calculations itself. Adapters live outside
 * Checkout: Pricing/Inventory/Finance(tax)/Shipping/Promotions each own their truth and implement the
 * matching port (in production via their application layers or the saga activities, ADR-0012). The
 * in-memory adapters in `infrastructure/` are deterministic stubs for offline dev + tests.
 */

export interface CheckoutLineRef {
  readonly productRef: string;
  readonly quantity: number;
  readonly unitPriceMinor: number;
}

export interface AddressRef {
  readonly country: string;
  readonly postalCode: string;
}

/** Pricing is the source of truth for prices — Checkout asks it to confirm the snapshotted prices. */
export interface PricingValidationPort {
  validate(input: {
    readonly lines: readonly CheckoutLineRef[];
    readonly currency: string;
  }): Promise<{ readonly valid: boolean; readonly issues: readonly string[] }>;
}

/** Inventory is the source of truth for stock — Checkout asks it to confirm availability (no reserve). */
export interface InventoryValidationPort {
  validate(input: {
    readonly lines: readonly CheckoutLineRef[];
  }): Promise<{
    readonly valid: boolean;
    readonly availability: readonly { readonly productRef: string; readonly available: number }[];
  }>;
}

/** Finance is the source of truth for tax calculation — Checkout requests it, storing the snapshot. */
export interface TaxCalculationPort {
  calculate(input: {
    readonly lines: readonly CheckoutLineRef[];
    readonly shippingAddress: AddressRef;
    readonly currency: string;
  }): Promise<{ readonly taxMinor: number }>;
}

/** Shipping is the source of truth for rates — Checkout requests quotes, storing the chosen snapshot. */
export interface ShippingCalculationPort {
  quote(input: {
    readonly shippingAddress: AddressRef;
    readonly lines: readonly CheckoutLineRef[];
    readonly currency: string;
  }): Promise<{ readonly options: readonly { readonly method: string; readonly amountMinor: number }[] }>;
}

/** Promotions is the source of truth for discounts — Checkout validates coupons/promos by reference. */
export interface PromotionValidationPort {
  validate(input: {
    readonly couponCodes: readonly string[];
    readonly subtotalMinor: number;
    readonly currency: string;
    /** Passed through so the owning context can evaluate quantity/product/category conditions. */
    readonly totalQuantity: number;
    readonly productRefs: readonly string[];
  }): Promise<{ readonly valid: boolean; readonly discountMinor: number }>;
}
