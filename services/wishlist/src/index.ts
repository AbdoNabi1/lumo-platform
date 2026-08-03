export { wireWishlist } from "./composition";
export type { WishlistWiringDeps, WiredWishlist } from "./composition";
export { WishlistController } from "./interfaces/wishlist.controller";
export type { ControllerResponse } from "./interfaces/presenter";
export { Wishlist } from "./domain/wishlist";
export type { WishlistStatusValue } from "./domain/value-objects/wishlist-status";
export type { WishlistRepository } from "./domain/wishlist-repository";
export type { CartPort } from "./application/ports";
export { PrismaWishlistRepository, type PrismaWishlistRepositoryDeps } from "./infrastructure/prisma-wishlist-repository";
/** Canonical integration events Wishlist publishes (runtime-verified by `wishlistModule`). */
export { WISHLIST_PUBLISHED_EVENTS } from "./infrastructure/wishlist-event-translator";
