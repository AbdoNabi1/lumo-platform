import type { Coupon } from "./coupon";

/** Persistence port for {@link Coupon}. The optional `tx` scopes the call to the caller's transaction (ADR-0003). */
export interface CouponRepository {
  save(coupon: Coupon, tx?: unknown): Promise<void>;
  findById(id: string, tx?: unknown): Promise<Coupon | null>;
  /** Looks a coupon up by its (normalized) code within the tenant — used to redeem by code. */
  findByCode(code: string, tx?: unknown): Promise<Coupon | null>;
}
