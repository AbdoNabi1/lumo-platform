import { AggregateRoot, BusinessRuleError, type UniqueEntityId } from "@platform/domain";
import type { ShippingRate } from "./value-objects/shipping-rate";

interface ShippingRateCardProps {
  name: string;
  readonly rates: ShippingRate[];
  active: boolean;
}

/**
 * A named set of shipping rates (e.g. a country/market rate card). Mirrors {@link TaxProfile}'s
 * shape and role — Finance owns the money, Shipping (services/shipping) stays logistics-only and
 * only ever consumes a calculated charge, never computes one. Mutable (deactivate).
 */
export class ShippingRateCard extends AggregateRoot<ShippingRateCardProps> {
  static create(id: UniqueEntityId, name: string, rates: readonly ShippingRate[]): ShippingRateCard {
    if (rates.length === 0) {
      throw new BusinessRuleError("A shipping rate card must declare at least one rate");
    }
    return new ShippingRateCard({ name, rates: [...rates], active: true }, id);
  }

  static reconstitute(
    id: UniqueEntityId,
    props: { name: string; rates: readonly ShippingRate[]; active: boolean; version: number },
  ): ShippingRateCard {
    return new ShippingRateCard(
      { name: props.name, rates: [...props.rates], active: props.active },
      id,
      props.version,
    );
  }

  deactivate(): void {
    this.props.active = false;
  }

  get name(): string {
    return this.props.name;
  }
  get rates(): readonly ShippingRate[] {
    return this.props.rates;
  }
  get active(): boolean {
    return this.props.active;
  }
}
