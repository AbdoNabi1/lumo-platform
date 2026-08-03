import type { Database, TransactionClient } from "@platform/db";
import type { EventContext, OutboxWriter } from "@platform/messaging";
import { ConcurrencyError } from "@platform/utils";
import type { Wishlist } from "../domain/wishlist";
import type { WishlistRepository } from "../domain/wishlist-repository";
import { WishlistMapper } from "./wishlist.mapper";

export interface PrismaWishlistRepositoryDeps {
  readonly prisma: Database;
  readonly outbox: OutboxWriter<TransactionClient>;
  readonly context: EventContext;
  /** Tenant scope for every query (ADR-0008 §2) — injected by the composition root. */
  readonly tenantId: string;
}

/**
 * Production `WishlistRepository` on the `wishlist` schema. Optimistic locking + same-transaction outbox per
 * ADR-0003. Items are stored as JSONB on the single row — read as a unit.
 */
export class PrismaWishlistRepository implements WishlistRepository {
  private readonly deps: PrismaWishlistRepositoryDeps;

  constructor(deps: PrismaWishlistRepositoryDeps) {
    this.deps = deps;
  }

  async save(wishlist: Wishlist, tx?: unknown): Promise<void> {
    const client = this.requireTx(tx);
    const tenantId = this.deps.tenantId;
    const id = wishlist.id.toString();

    if (wishlist.version === 0) {
      await client.wishlist.create({ data: WishlistMapper.toRow(wishlist, tenantId) });
    } else {
      const updated = await client.wishlist.updateMany({
        where: { id, tenantId, version: wishlist.version },
        data: { ...WishlistMapper.toUpdate(wishlist), version: { increment: 1 } },
      });
      if (updated.count === 0) {
        throw new ConcurrencyError(`Wishlist ${id} was modified concurrently (expected version ${wishlist.version})`);
      }
    }
    await this.deps.outbox.write(wishlist.pullDomainEvents(), this.deps.context, client);
  }

  async findById(id: string, tx?: unknown): Promise<Wishlist | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.wishlist.findFirst({ where: { id, tenantId: this.deps.tenantId } });
    return row === null ? null : WishlistMapper.toDomain(row);
  }

  private requireTx(tx: unknown): TransactionClient {
    if (tx === undefined || tx === null) {
      throw new Error("PrismaWishlistRepository.save requires the unit of work's transaction client (ADR-0003).");
    }
    return tx as TransactionClient;
  }
}
