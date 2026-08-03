import { ValueObject } from "@platform/domain";

export interface CheckoutTotalsProps {
  readonly subtotalMinor: number;
  readonly taxMinor: number;
  readonly shippingMinor: number;
  readonly discountMinor: number;
  readonly grandTotalMinor: number;
}

/**
 * The assembled checkout totals. Checkout **assembles** these by summing the snapshots it was given
 * (item subtotals + tax snapshot + shipping snapshot − promotion snapshot). It does NOT calculate tax
 * or shipping — those snapshots come from Finance/Shipping via the checkout ports.
 */
export class CheckoutTotals extends ValueObject<CheckoutTotalsProps> {
  /** Assembles totals from the component snapshots. `grandTotal = subtotal + tax + shipping − discount`. */
  static assemble(input: {
    readonly subtotalMinor: number;
    readonly taxMinor: number;
    readonly shippingMinor: number;
    readonly discountMinor: number;
  }): CheckoutTotals {
    const grandTotalMinor = Math.max(
      0,
      input.subtotalMinor + input.taxMinor + input.shippingMinor - input.discountMinor,
    );
    return new CheckoutTotals({ ...input, grandTotalMinor });
  }

  static from(props: CheckoutTotalsProps): CheckoutTotals {
    return new CheckoutTotals(props);
  }

  get subtotalMinor(): number {
    return this.props.subtotalMinor;
  }
  get taxMinor(): number {
    return this.props.taxMinor;
  }
  get shippingMinor(): number {
    return this.props.shippingMinor;
  }
  get discountMinor(): number {
    return this.props.discountMinor;
  }
  get grandTotalMinor(): number {
    return this.props.grandTotalMinor;
  }

  toJSON(): CheckoutTotalsProps {
    return { ...this.props };
  }
}
