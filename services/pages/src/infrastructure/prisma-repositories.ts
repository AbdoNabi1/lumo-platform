import type { Database, TransactionClient } from "@platform/db";
import type { EventContext, OutboxWriter } from "@platform/messaging";
import { ConcurrencyError } from "@platform/utils";
import type { Page } from "../domain/page";
import type { PageRepository, TemplateRepository } from "../domain/repositories";
import type { Template } from "../domain/template";
import { PageMapper, TemplateMapper } from "./mappers";

export interface PrismaPagesRepositoryDeps {
  readonly prisma: Database;
  readonly outbox: OutboxWriter<TransactionClient>;
  readonly context: EventContext;
  /** Tenant scope for every query (ADR-0008 §2) — injected by the composition root. */
  readonly tenantId: string;
}

function requireTx(tx: unknown): TransactionClient {
  if (tx === undefined || tx === null) throw new Error("Pages repository.save requires the unit of work's transaction client (ADR-0003).");
  return tx as TransactionClient;
}

/** Production `PageRepository` on the `pages` schema (optimistic locking + same-tx outbox). */
export class PrismaPageRepository implements PageRepository {
  constructor(private readonly deps: PrismaPagesRepositoryDeps) {}

  async save(page: Page, tx?: unknown): Promise<void> {
    const client = requireTx(tx);
    const id = page.id.toString();
    if (page.version === 0) {
      await client.page.create({ data: PageMapper.toRow(page, this.deps.tenantId) });
    } else {
      const updated = await client.page.updateMany({ where: { id, tenantId: this.deps.tenantId, version: page.version }, data: { ...PageMapper.toUpdate(page), version: { increment: 1 } } });
      if (updated.count === 0) throw new ConcurrencyError(`Page ${id} was modified concurrently (expected version ${page.version})`);
    }
    await this.deps.outbox.write(page.pullDomainEvents(), this.deps.context, client);
  }

  async findByKey(key: string, tx?: unknown): Promise<Page | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.page.findFirst({ where: { tenantId: this.deps.tenantId, key } });
    return row === null ? null : PageMapper.toDomain(row);
  }

  async findByPath(path: string, localeRef: string | null, tx?: unknown): Promise<Page | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.page.findFirst({ where: { tenantId: this.deps.tenantId, path, localeRef } });
    return row === null ? null : PageMapper.toDomain(row);
  }
}

/** Production `TemplateRepository` on the `pages` schema (optimistic locking + same-tx outbox). */
export class PrismaTemplateRepository implements TemplateRepository {
  constructor(private readonly deps: PrismaPagesRepositoryDeps) {}

  async save(template: Template, tx?: unknown): Promise<void> {
    const client = requireTx(tx);
    const id = template.id.toString();
    if (template.version === 0) {
      await client.pageTemplate.create({ data: TemplateMapper.toRow(template, this.deps.tenantId) });
    } else {
      const updated = await client.pageTemplate.updateMany({ where: { id, tenantId: this.deps.tenantId, version: template.version }, data: { ...TemplateMapper.toUpdate(template), version: { increment: 1 } } });
      if (updated.count === 0) throw new ConcurrencyError(`Template ${id} was modified concurrently (expected version ${template.version})`);
    }
    await this.deps.outbox.write(template.pullDomainEvents(), this.deps.context, client);
  }

  async findByKey(key: string, tx?: unknown): Promise<Template | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.pageTemplate.findFirst({ where: { tenantId: this.deps.tenantId, key } });
    return row === null ? null : TemplateMapper.toDomain(row);
  }
}
