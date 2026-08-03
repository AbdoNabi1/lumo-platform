import { AggregateRoot, BusinessRuleError, type UniqueEntityId } from "@platform/domain";
import type { TaxRate } from "./value-objects/tax-rate";

interface TaxProfileProps {
  name: string;
  readonly rates: TaxRate[];
  active: boolean;
}

/** A named set of tax rates (e.g. a country/market profile). Rates are applied by the Tax service. */
export class TaxProfile extends AggregateRoot<TaxProfileProps> {
  static create(id: UniqueEntityId, name: string, rates: readonly TaxRate[]): TaxProfile {
    if (rates.length === 0) {
      throw new BusinessRuleError("A tax profile must declare at least one rate");
    }
    return new TaxProfile({ name, rates: [...rates], active: true }, id);
  }

  static reconstitute(
    id: UniqueEntityId,
    props: { name: string; rates: readonly TaxRate[]; active: boolean; version: number },
  ): TaxProfile {
    return new TaxProfile({ name: props.name, rates: [...props.rates], active: props.active }, id, props.version);
  }

  deactivate(): void {
    this.props.active = false;
  }

  get name(): string {
    return this.props.name;
  }

  get rates(): readonly TaxRate[] {
    return this.props.rates;
  }

  get active(): boolean {
    return this.props.active;
  }
}
