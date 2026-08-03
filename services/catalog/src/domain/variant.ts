import { Entity, type Money, type UniqueEntityId } from "@platform/domain";
import type { Sku } from "./value-objects/sku";
import { VariantSelection } from "./value-objects/variant-selection";

interface VariantProps {
  readonly sku: Sku;
  readonly price: Money;
  readonly selection: VariantSelection;
}

/** A purchasable variant of a product (identity by id). */
export class Variant extends Entity<VariantProps> {
  static create(
    id: UniqueEntityId,
    sku: Sku,
    price: Money,
    selection: VariantSelection = VariantSelection.none(),
  ): Variant {
    return new Variant({ sku, price, selection }, id);
  }

  get sku(): Sku {
    return this.props.sku;
  }

  get price(): Money {
    return this.props.price;
  }

  get selection(): VariantSelection {
    return this.props.selection;
  }
}
