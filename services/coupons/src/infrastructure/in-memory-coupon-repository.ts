import type { EventContext, OutboxWriter } from "@platform/messaging";
import type { Coupon } from "../domain/coupon";
import type { CouponRepository } from "../domain/coupon-repository";

export interface InMemoryCouponRepositoryDeps {
  readonly outbox: OutboxWriter;
  readonly context: EventContext;
}

/** In-memory `CouponRepository`. Writes the aggregate's events to the outbox on save; indexes by code. */
export class InMemoryCouponRepository implements CouponRepository {
  private readonly store = new Map<string, Coupon>();
  private readonly byCode = new Map<string, string>();
  private readonly deps: InMemoryCouponRepositoryDeps;

  constructor(deps: InMemoryCouponRepositoryDeps) {
    this.deps = deps;
  }

  async save(coupon: Coupon, tx?: unknown): Promise<void> {
    this.store.set(coupon.id.toString(), coupon);
    this.byCode.set(coupon.code.value, coupon.id.toString());
    await this.deps.outbox.write(coupon.pullDomainEvents(), this.deps.context, tx);
  }

  async findById(id: string): Promise<Coupon | null> {
    return this.store.get(id) ?? null;
  }

  async findByCode(code: string): Promise<Coupon | null> {
    const id = this.byCode.get(code);
    return id !== undefined ? (this.store.get(id) ?? null) : null;
  }
}
