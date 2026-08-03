import { ValueObject } from "@platform/domain";

/** The wishlist lifecycle. Status is a closed set of internal states — never input. */
export type WishlistStatusValue = "active" | "archived";

const TRANSITIONS: Readonly<Record<WishlistStatusValue, readonly WishlistStatusValue[]>> = {
  active: ["archived"],
  archived: ["active"],
};

export function canTransitionWishlist(from: WishlistStatusValue, to: WishlistStatusValue): boolean {
  return TRANSITIONS[from].includes(to);
}

interface WishlistStatusProps {
  readonly value: WishlistStatusValue;
}

/** The lifecycle state of a wishlist. */
export class WishlistStatus extends ValueObject<WishlistStatusProps> {
  static active(): WishlistStatus {
    return new WishlistStatus({ value: "active" });
  }

  /** Rehydrates a persisted status value (infrastructure trusts stored data; G-12). */
  static from(value: WishlistStatusValue): WishlistStatus {
    return new WishlistStatus({ value });
  }

  get value(): WishlistStatusValue {
    return this.props.value;
  }
}
