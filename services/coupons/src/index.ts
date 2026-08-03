export { wireCoupons } from "./composition";
export type { CouponsWiringDeps, WiredCoupons } from "./composition";
export { LookupCouponByCode } from "./application/coupon.use-cases";
export type {
  LookupCouponByCodeInput,
  LookupCouponByCodeOutput,
} from "./application/coupon.use-cases";
export { CouponsController } from "./interfaces/coupons.controller";
export type { ControllerResponse } from "./interfaces/presenter";
export { Coupon } from "./domain/coupon";
export type { CouponStatusValue } from "./domain/value-objects/coupon-status";
export type { CouponRepository } from "./domain/coupon-repository";
export type { PromotionsPort } from "./application/ports";
export {
  PrismaCouponRepository,
  type PrismaCouponRepositoryDeps,
} from "./infrastructure/prisma-coupon-repository";
/** Canonical integration events Coupons publishes (runtime-verified by `couponsModule`). */
export { COUPONS_PUBLISHED_EVENTS } from "./infrastructure/coupons-event-translator";
