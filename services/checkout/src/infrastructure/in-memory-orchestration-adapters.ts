import type {
  InventoryValidationPort,
  PricingValidationPort,
  PromotionValidationPort,
  ShippingCalculationPort,
  TaxCalculationPort,
} from "../application/ports";

/**
 * Deterministic in-memory stubs for the checkout orchestration ports — stand-ins for the real
 * Pricing/Inventory/Finance/Shipping/Promotions adapters (or the ADR-0012 saga activities) that own the
 * truth. They let the Checkout slice run + be tested offline; production swaps them at the composition
 * root. They contain NO business logic Checkout owns — each stub represents "the owning context replied".
 */

export class InMemoryPricingValidation implements PricingValidationPort {
  async validate(): Promise<{ valid: boolean; issues: readonly string[] }> {
    return { valid: true, issues: [] };
  }
}

export class InMemoryInventoryValidation implements InventoryValidationPort {
  async validate(input: {
    readonly lines: readonly { readonly productRef: string; readonly quantity: number }[];
  }): Promise<{
    valid: boolean;
    availability: readonly { productRef: string; available: number }[];
  }> {
    return {
      valid: true,
      availability: input.lines.map((l) => ({ productRef: l.productRef, available: 999 })),
    };
  }
}

/** Stub Finance: a flat 10% tax on the line subtotal. Represents Finance's computed snapshot. */
export class InMemoryTaxCalculation implements TaxCalculationPort {
  async calculate(input: {
    readonly lines: readonly { readonly quantity: number; readonly unitPriceMinor: number }[];
  }): Promise<{ taxMinor: number }> {
    const subtotal = input.lines.reduce((acc, l) => acc + l.unitPriceMinor * l.quantity, 0);
    return { taxMinor: Math.round(subtotal * 0.1) };
  }
}

/** Stub Shipping: standard + express options. Represents Shipping's returned rates. */
export class InMemoryShippingCalculation implements ShippingCalculationPort {
  async quote(): Promise<{ options: readonly { method: string; amountMinor: number }[] }> {
    return {
      options: [
        { method: "standard", amountMinor: 500 },
        { method: "express", amountMinor: 1500 },
      ],
    };
  }
}

/** Stub Promotions: a valid `SAVE10` coupon yields 10% off the subtotal; anything else 0. */
export class InMemoryPromotionValidation implements PromotionValidationPort {
  async validate(input: {
    readonly couponCodes: readonly string[];
    readonly subtotalMinor: number;
  }): Promise<{ valid: boolean; discountMinor: number }> {
    if (input.couponCodes.includes("SAVE10")) {
      return { valid: true, discountMinor: Math.round(input.subtotalMinor * 0.1) };
    }
    return { valid: input.couponCodes.length === 0, discountMinor: 0 };
  }
}
