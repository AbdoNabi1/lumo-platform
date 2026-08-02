import type { Database, TransactionClient } from "@platform/db";
import type { EventContext, OutboxWriter } from "@platform/messaging";
import { ConcurrencyError } from "@platform/utils";
import type { Prisma } from "@prisma/client";
import type { Locale } from "../domain/locale";
import type { LocaleRepository, TranslationSetRepository } from "../domain/repositories";
import type { TranslationSet } from "../domain/translation-set";
import {
  LocaleMapper,
  TranslationSetMapper,
  type LocaleRow,
  type TranslationSetRow,
} from "./mappers";

export interface PrismaLocalizationRepositoriesDeps {
  readonly prisma: Database;
  readonly outbox: OutboxWriter<TransactionClient>;
  readonly context: EventContext;
  readonly tenantId: string;
}

export class PrismaLocaleRepository implements LocaleRepository {
  private readonly deps: PrismaLocalizationRepositoriesDeps;

  constructor(deps: PrismaLocalizationRepositoriesDeps) {
    this.deps = deps;
  }

  async save(locale: Locale, tx?: unknown): Promise<void> {
    const client = this.requireTx(tx);
    const tenantId = this.deps.tenantId;
    const id = locale.id.toString();
    const row = LocaleMapper.toRow(locale, tenantId);

    if (locale.version === 0) {
      await client.locale.create({ data: row });
    } else {
      const updated = await client.locale.updateMany({
        where: { id, tenantId, version: locale.version },
        data: { status: row.status, version: { increment: 1 } },
      });
      if (updated.count === 0) {
        throw new ConcurrencyError(
          `Locale ${id} was modified concurrently (expected version ${locale.version})`,
        );
      }
    }

    await this.deps.outbox.write(locale.pullDomainEvents(), this.deps.context, client);
  }

  async findById(id: string, tx?: unknown): Promise<Locale | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.locale.findFirst({ where: { id, tenantId: this.deps.tenantId } });
    return row === null ? null : LocaleMapper.toDomain(row as LocaleRow);
  }

  async findByCode(code: string, tx?: unknown): Promise<Locale | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.locale.findFirst({ where: { code, tenantId: this.deps.tenantId } });
    return row === null ? null : LocaleMapper.toDomain(row as LocaleRow);
  }

  private requireTx(tx: unknown): TransactionClient {
    if (tx === undefined || tx === null) {
      throw new Error(
        "PrismaLocaleRepository.save requires the unit of work's transaction client (ADR-0003).",
      );
    }
    return tx as TransactionClient;
  }
}

export class PrismaTranslationSetRepository implements TranslationSetRepository {
  private readonly deps: PrismaLocalizationRepositoriesDeps;

  constructor(deps: PrismaLocalizationRepositoriesDeps) {
    this.deps = deps;
  }

  async save(set: TranslationSet, tx?: unknown): Promise<void> {
    const client = this.requireTx(tx);
    const tenantId = this.deps.tenantId;
    const id = set.id.toString();
    const row = TranslationSetMapper.toRow(set, tenantId);

    if (set.version === 0) {
      await client.translationSet.create({
        data: { ...row, translations: row.translations as unknown as Prisma.InputJsonValue },
      });
    } else {
      const updated = await client.translationSet.updateMany({
        where: { id, tenantId, version: set.version },
        data: {
          translations: row.translations as unknown as Prisma.InputJsonValue,
          version: { increment: 1 },
        },
      });
      if (updated.count === 0) {
        throw new ConcurrencyError(
          `Translation set ${id} was modified concurrently (expected version ${set.version})`,
        );
      }
    }

    await this.deps.outbox.write(set.pullDomainEvents(), this.deps.context, client);
  }

  async findById(id: string, tx?: unknown): Promise<TranslationSet | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.translationSet.findFirst({
      where: { id, tenantId: this.deps.tenantId },
    });
    if (row === null) return null;
    return TranslationSetMapper.toDomain(this.toMapperRow(row));
  }

  async findByLocaleAndNamespace(
    localeRef: string,
    namespace: string,
    tx?: unknown,
  ): Promise<TranslationSet | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.translationSet.findFirst({
      where: { localeRef, namespace, tenantId: this.deps.tenantId },
    });
    if (row === null) return null;
    return TranslationSetMapper.toDomain(this.toMapperRow(row));
  }

  private toMapperRow(row: {
    readonly id: string;
    readonly localeRef: string;
    readonly namespace: string;
    readonly translations: unknown;
    readonly version: number;
  }): TranslationSetRow {
    return { ...row, translations: row.translations as TranslationSetRow["translations"] };
  }

  private requireTx(tx: unknown): TransactionClient {
    if (tx === undefined || tx === null) {
      throw new Error(
        "PrismaTranslationSetRepository.save requires the unit of work's transaction client (ADR-0003).",
      );
    }
    return tx as TransactionClient;
  }
}
