/**
 * Outbound ports (hexagonal) — Wishlist REFERENCES the Cart context; it never implements it. Moving an item to
 * the cart requests the add through this port (Cart owns the cart); Wishlist modifies no cart itself. In-memory
 * stubs live in `infrastructure/`; production swaps the real Cart adapter.
 */

/** Cart owns the shopping cart — Wishlist only REQUESTS an add when moving an item to cart (reference only). */
export interface CartPort {
  addItem(input: { readonly customerRef: string; readonly productRef: string; readonly variantRef?: string; readonly quantity: number }): Promise<{ readonly added: boolean }>;
}
