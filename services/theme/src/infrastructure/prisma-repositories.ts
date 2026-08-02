import type { Database, TransactionClient } from "@platform/db";
import type { EventContext, OutboxWriter } from "@platform/messaging";
import { ConcurrencyError } from "@platform/utils";
import type { Prisma } from "@prisma/client";
import type { Theme } from "../domain/theme";
import type { ThemeRepository } from "../domain/repositories";
import { ThemeMapper, type ThemeRow } from "./mappers";

export interface PrismaThemeRepositoriesDeps {
  readonly prisma: Database;
  readonly outbox: OutboxWriter<TransactionClient>;
  readonly context: EventContext;
  readonly tenantId: string;
}

/** Production `ThemeRepository` on the `theme` schema. Optimistic locking + same-transaction outbox per ADR-0003. */
export class PrismaThemeRepository implements ThemeRepository {
  private readonly deps: PrismaThemeRepositoriesDeps;

  constructor(deps: PrismaThemeRepositoriesDeps) {
    this.deps = deps;
  }

  async save(theme: Theme, tx?: unknown): Promise<void> {
    const client = this.requireTx(tx);
    const tenantId = this.deps.tenantId;
    const id = theme.id.toString();
    const row = ThemeMapper.toRow(theme, tenantId);

    if (theme.version === 0) {
      await client.theme.create({
        data: {
          ...row,
          colors: row.colors as unknown as Prisma.InputJsonValue,
          typography: row.typography as unknown as Prisma.InputJsonValue,
          spacing: row.spacing as unknown as Prisma.InputJsonValue,
          versions: row.versions as unknown as Prisma.InputJsonValue,
        },
      });
    } else {
      const updated = await client.theme.updateMany({
        where: { id, tenantId, version: theme.version },
        data: {
          colors: row.colors as unknown as Prisma.InputJsonValue,
          typography: row.typography as unknown as Prisma.InputJsonValue,
          spacing: row.spacing as unknown as Prisma.InputJsonValue,
          status: row.status,
          versions: row.versions as unknown as Prisma.InputJsonValue,
          version: { increment: 1 },
        },
      });
      if (updated.count === 0) {
        throw new ConcurrencyError(
          `Theme ${id} was modified concurrently (expected version ${theme.version})`,
        );
      }
    }

    await this.deps.outbox.write(theme.pullDomainEvents(), this.deps.context, client);
  }

  async findById(id: string, tx?: unknown): Promise<Theme | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.theme.findFirst({ where: { id, tenantId: this.deps.tenantId } });
    if (row === null) return null;
    return ThemeMapper.toDomain(this.toMapperRow(row));
  }

  async findByName(name: string, tx?: unknown): Promise<Theme | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.theme.findFirst({ where: { name, tenantId: this.deps.tenantId } });
    if (row === null) return null;
    return ThemeMapper.toDomain(this.toMapperRow(row));
  }

  private toMapperRow(row: {
    readonly id: string;
    readonly name: string;
    readonly colors: unknown;
    readonly typography: unknown;
    readonly spacing: unknown;
    readonly status: string;
    readonly versions: unknown;
    readonly version: number;
  }): ThemeRow {
    return {
      ...row,
      colors: row.colors as ThemeRow["colors"],
      typography: row.typography as ThemeRow["typography"],
      spacing: row.spacing as ThemeRow["spacing"],
      versions: row.versions as ThemeRow["versions"],
    };
  }

  private requireTx(tx: unknown): TransactionClient {
    if (tx === undefined || tx === null) {
      throw new Error(
        "PrismaThemeRepository.save requires the unit of work's transaction client (ADR-0003).",
      );
    }
    return tx as TransactionClient;
  }
}
