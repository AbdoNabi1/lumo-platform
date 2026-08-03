import { AggregateRoot, BusinessRuleError, Money, type UniqueEntityId } from "@platform/domain";
import type { CostComponent } from "./value-objects/cost-component";

interface CogsSnapshotProps {
  readonly productRef: string;
  readonly variantRef?: string;
  readonly components: readonly CostComponent[];
  readonly currency: string;
  readonly effectiveFrom: Date;
}

export interface NewCogsSnapshot {
  readonly productRef: string;
  readonly variantRef?: string;
  readonly components: readonly CostComponent[];
  readonly effectiveFrom: Date;
}

/**
 * An **immutable, effective-dated** unit-cost snapshot for a product/variant. Historical COGS never
 * changes — an order booked against the snapshot effective at its date keeps that cost forever, so
 * historical margins are reproducible. The unit cost is the sum of its cost components.
 */
export class CogsSnapshot extends AggregateRoot<CogsSnapshotProps> {
  static create(id: UniqueEntityId, props: NewCogsSnapshot): CogsSnapshot {
    if (props.components.length === 0) {
      throw new BusinessRuleError("A COGS snapshot must have at least one cost component");
    }
    const currency = props.components[0]!.amount.currency;
    for (const component of props.components) {
      if (component.amount.currency !== currency) {
        throw new BusinessRuleError("All COGS cost components must share one currency");
      }
    }
    return new CogsSnapshot(
      {
        productRef: props.productRef,
        variantRef: props.variantRef,
        components: [...props.components],
        currency,
        effectiveFrom: props.effectiveFrom,
      },
      id,
    );
  }

  static reconstitute(
    id: UniqueEntityId,
    props: {
      productRef: string;
      variantRef?: string;
      components: readonly CostComponent[];
      currency: string;
      effectiveFrom: Date;
      version: number;
    },
  ): CogsSnapshot {
    return new CogsSnapshot(
      {
        productRef: props.productRef,
        variantRef: props.variantRef,
        components: [...props.components],
        currency: props.currency,
        effectiveFrom: props.effectiveFrom,
      },
      id,
      props.version,
    );
  }

  /** Unit cost = sum of components (all same currency). */
  unitCost(): Money {
    return this.props.components.reduce(
      (total, component) => total.plus(component.amount),
      Money.zero(this.props.currency),
    );
  }

  get productRef(): string {
    return this.props.productRef;
  }

  get variantRef(): string | undefined {
    return this.props.variantRef;
  }

  get components(): readonly CostComponent[] {
    return this.props.components;
  }

  get effectiveFrom(): Date {
    return this.props.effectiveFrom;
  }
}
