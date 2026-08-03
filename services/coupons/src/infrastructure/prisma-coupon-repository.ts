import type { Database, TransactionClient } from "@platform/db";
import type { EventContext, OutboxWriter } from "@platform/messaging";
import { ConcurrencyError } from "@platform/utils";
import type { Coupon } from "../domain/coupon";
import type { CouponRepository } from "../domain/coupon-repository";
import { CouponMapper } from "./coupon.mapper";

export interface PrismaCouponRepositoryDeps {
  readonly prisma: Database;
  readonly outbox: OutboxWriter<TransactionClient>;
  readonly context: EventContext;
  /** Tenant scope for every query (ADR-0008 §2) — injected by the composition root. */
  readonly tenantId: string;
}

/**
 * Production `CouponRepository` on the `coupons` schema. Optimistic locking + same-transaction outbox per
 * ADR-0003. Redemptions are stored as JSONB on the single row — read as a unit.
 */
export class PrismaCouponRepository implements CouponRepository {
  private readonly deps: PrismaCouponRepositoryDeps;

  constructor(deps: PrismaCouponRepositoryDeps) {
    this.deps = deps;
  }

  async save(coupon: Coupon, tx?: unknown): Promise<void> {
    const client = this.requireTx(tx);
    const tenantId = this.deps.tenantId;
    const id = coupon.id.toString();

    if (coupon.version === 0) {
      await client.coupon.create({ data: CouponMapper.toRow(coupon, tenantId) });
    } else {
      const updated = await client.coupon.updateMany({
        where: { id, tenantId, version: coupon.version },
        data: { ...CouponMapper.toUpdate(coupon), version: { increment: 1 } },
      });
      if (updated.count === 0) {
        throw new ConcurrencyError(
          `Coupon ${id} was modified concurrently (expected version ${coupon.version})`,
        );
      }
    }
    await this.deps.outbox.write(coupon.pullDomainEvents(), this.deps.context, client);
  }

  async findById(id: string, tx?: unknown): Promise<Coupon | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.coupon.findFirst({ where: { id, tenantId: this.deps.tenantId } });
    return row === null ? null : CouponMapper.toDomain(row);
  }

  async findByCode(code: string, tx?: unknown): Promise<Coupon | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.coupon.findFirst({ where: { tenantId: this.deps.tenantId, code } });
    return row === null ? null : CouponMapper.toDomain(row);
  }

  private requireTx(tx: unknown): TransactionClient {
    if (tx === undefined || tx === null) {
      throw new Error(
        "PrismaCouponRepository.save requires the unit of work's transaction client (ADR-0003).",
      );
    }
    return tx as TransactionClient;
  }
}
