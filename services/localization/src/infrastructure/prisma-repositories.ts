import type { Database, TransactionClient } from "@platform/db";
import type { EventContext, OutboxWriter } from "@platform/messaging";
import { ConcurrencyError } from "@platform/utils";
import type { Locale } from "../domain/locale";
import type { LocaleRepository, TranslationSetRepository } from "../domain/repositories";
import type { TranslationSet } from "../domain/translation-set";
import { LocaleMapper, TranslationSetMapper } from "./mappers";

export interface PrismaLocalizationRepositoryDeps {
  readonly prisma: Database;
  readonly outbox: OutboxWriter<TransactionClient>;
  readonly context: EventContext;
  /** Tenant scope for every query (ADR-0008 §2) — injected by the composition root. */
  readonly tenantId: string;
}

function requireTx(tx: unknown): TransactionClient {
  if (tx === undefined || tx === null) throw new Error("Localization repository.save requires the unit of work's transaction client (ADR-0003).");
  return tx as TransactionClient;
}

/** Production `LocaleRepository` on the `localization` schema (optimistic locking + same-tx outbox). */
export class PrismaLocaleRepository implements LocaleRepository {
  constructor(private readonly deps: PrismaLocalizationRepositoryDeps) {}

  async save(locale: Locale, tx?: unknown): Promise<void> {
    const client = requireTx(tx);
    const id = locale.id.toString();
    if (locale.version === 0) {
      await client.locale.create({ data: LocaleMapper.toRow(locale, this.deps.tenantId) });
    } else {
      const updated = await client.locale.updateMany({ where: { id, tenantId: this.deps.tenantId, version: locale.version }, data: { ...LocaleMapper.toUpdate(locale), version: { increment: 1 } } });
      if (updated.count === 0) throw new ConcurrencyError(`Locale ${id} was modified concurrently (expected version ${locale.version})`);
    }
    await this.deps.outbox.write(locale.pullDomainEvents(), this.deps.context, client);
  }

  async findByCode(code: string, tx?: unknown): Promise<Locale | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.locale.findFirst({ where: { tenantId: this.deps.tenantId, code } });
    return row === null ? null : LocaleMapper.toDomain(row);
  }
}

/** Production `TranslationSetRepository` on the `localization` schema (optimistic locking + same-tx outbox). */
export class PrismaTranslationSetRepository implements TranslationSetRepository {
  constructor(private readonly deps: PrismaLocalizationRepositoryDeps) {}

  async save(set: TranslationSet, tx?: unknown): Promise<void> {
    const client = requireTx(tx);
    const id = set.id.toString();
    if (set.version === 0) {
      await client.translationSet.create({ data: TranslationSetMapper.toRow(set, this.deps.tenantId) });
    } else {
      const updated = await client.translationSet.updateMany({ where: { id, tenantId: this.deps.tenantId, version: set.version }, data: { ...TranslationSetMapper.toUpdate(set), version: { increment: 1 } } });
      if (updated.count === 0) throw new ConcurrencyError(`TranslationSet ${id} was modified concurrently (expected version ${set.version})`);
    }
    await this.deps.outbox.write(set.pullDomainEvents(), this.deps.context, client);
  }

  async findByKey(key: string, tx?: unknown): Promise<TranslationSet | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.translationSet.findFirst({ where: { tenantId: this.deps.tenantId, key } });
    return row === null ? null : TranslationSetMapper.toDomain(row);
  }
}
