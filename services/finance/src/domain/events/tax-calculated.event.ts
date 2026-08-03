import { DomainEvent, type DomainEventProps } from "@platform/domain";

export interface TaxCalculatedData {
  readonly sourceRef: string;
  readonly currency: string;
  readonly taxableMinor: number;
  readonly taxMinor: number;
}

/**
 * Raised when tax is computed for a taxable amount (`finance.tax_calculated`). PII-free: carries only
 * the bare source reference, currency and the taxable/tax magnitudes (ADR-0006).
 */
export class TaxCalculated extends DomainEvent {
  readonly eventName = "finance.tax_calculated";
  readonly data: TaxCalculatedData;

  constructor(props: DomainEventProps, data: TaxCalculatedData) {
    super(props);
    this.data = data;
  }
}
