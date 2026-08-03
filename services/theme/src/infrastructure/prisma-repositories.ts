import type { Database, TransactionClient } from "@platform/db";
import type { EventContext, OutboxWriter } from "@platform/messaging";
import { ConcurrencyError } from "@platform/utils";
import type { ThemeRepository } from "../domain/repositories";
import type { Theme } from "../domain/theme";
import { ThemeMapper } from "./mappers";

export interface PrismaThemeRepositoryDeps {
  readonly prisma: Database;
  readonly outbox: OutboxWriter<TransactionClient>;
  readonly context: EventContext;
  /** Tenant scope for every query (ADR-0008 §2) — injected by the composition root. */
  readonly tenantId: string;
}

function requireTx(tx: unknown): TransactionClient {
  if (tx === undefined || tx === null) throw new Error("Theme repository.save requires the unit of work's transaction client (ADR-0003).");
  return tx as TransactionClient;
}

/** Production `ThemeRepository` on the `theme` schema (optimistic locking + same-tx outbox). */
export class PrismaThemeRepository implements ThemeRepository {
  constructor(private readonly deps: PrismaThemeRepositoryDeps) {}

  async save(theme: Theme, tx?: unknown): Promise<void> {
    const client = requireTx(tx);
    const id = theme.id.toString();
    if (theme.version === 0) {
      await client.theme.create({ data: ThemeMapper.toRow(theme, this.deps.tenantId) });
    } else {
      const updated = await client.theme.updateMany({ where: { id, tenantId: this.deps.tenantId, version: theme.version }, data: { ...ThemeMapper.toUpdate(theme), version: { increment: 1 } } });
      if (updated.count === 0) throw new ConcurrencyError(`Theme ${id} was modified concurrently (expected version ${theme.version})`);
    }
    await this.deps.outbox.write(theme.pullDomainEvents(), this.deps.context, client);
  }

  async findByKey(key: string, tx?: unknown): Promise<Theme | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.theme.findFirst({ where: { tenantId: this.deps.tenantId, key } });
    return row === null ? null : ThemeMapper.toDomain(row);
  }
}
