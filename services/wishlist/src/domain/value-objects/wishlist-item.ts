import { ValidationError, ValueObject } from "@platform/domain";
import { err, ok, type Result } from "@platform/types";

interface WishlistItemProps {
  /** Bare id of the product (into Catalog — never an FK; Wishlist never owns products). */
  readonly productRef: string;
  /** Optional variant selection (a bare ref). */
  readonly variantRef?: string;
  readonly note?: string;
  readonly addedAt: Date;
}

/** A saved item on a wishlist — references a Catalog product; Wishlist stores the reference only, no product data. */
export class WishlistItem extends ValueObject<WishlistItemProps> {
  static create(productRef: string, addedAt: Date, extras: { readonly variantRef?: string; readonly note?: string } = {}): Result<WishlistItem, ValidationError> {
    if (productRef.trim().length === 0) {
      return err(new ValidationError("Invalid wishlist item", [{ field: "productRef", message: "required" }]));
    }
    return ok(new WishlistItem({ productRef, addedAt, ...(extras.variantRef !== undefined ? { variantRef: extras.variantRef } : {}), ...(extras.note !== undefined ? { note: extras.note } : {}) }));
  }

  static from(props: WishlistItemProps): WishlistItem {
    return new WishlistItem(props);
  }

  /** The dedupe key — one entry per product+variant on a wishlist. */
  get key(): string {
    return `${this.props.productRef}::${this.props.variantRef ?? ""}`;
  }

  get productRef(): string { return this.props.productRef; }
  get variantRef(): string | undefined { return this.props.variantRef; }
  get note(): string | undefined { return this.props.note; }
  get addedAt(): Date { return this.props.addedAt; }
}
