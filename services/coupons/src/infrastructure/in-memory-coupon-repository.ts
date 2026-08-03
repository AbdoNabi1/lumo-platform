import type { EventContext, OutboxWriter } from "@platform/messaging";
import type { Coupon } from "../domain/coupon";
import type { CouponRepository } from "../domain/coupon-repository";

export interface InMemoryCouponRepositoryDeps {
  readonly outbox: OutboxWriter;
  readonly context: EventContext;
}

/** In-memory `CouponRepository`. Persists the aggregate and writes events to the outbox on save. */
export class InMemoryCouponRepository implements CouponRepository {
  private readonly store = new Map<string, Coupon>();
  private readonly outbox: OutboxWriter;
  private readonly context: EventContext;

  constructor(deps: InMemoryCouponRepositoryDeps) {
    this.outbox = deps.outbox;
    this.context = deps.context;
  }

  async save(coupon: Coupon, tx?: unknown): Promise<void> {
    this.store.set(coupon.id.toString(), coupon);
    await this.outbox.write(coupon.pullDomainEvents(), this.context, tx);
  }

  async findById(id: string): Promise<Coupon | null> {
    return this.store.get(id) ?? null;
  }

  async findByCode(code: string): Promise<Coupon | null> {
    for (const coupon of this.store.values()) {
      if (coupon.code.value === code) return coupon;
    }
    return null;
  }

  async hasRedemption(couponId: string, idempotencyKey: string): Promise<boolean> {
    const coupon = this.store.get(couponId);
    if (coupon === undefined) return false;
    return coupon.redemptions.some((r) => r.idempotencyKey === idempotencyKey);
  }
}
