import type { Database, TransactionClient } from "@platform/db";
import type { EventContext, OutboxWriter } from "@platform/messaging";
import { ConcurrencyError } from "@platform/utils";
import type { ComponentDefinition } from "../domain/component-definition";
import type { ComponentDefinitionRepository } from "../domain/repositories";
import { ComponentDefinitionMapper } from "./mappers";

export interface PrismaComponentsRepositoryDeps {
  readonly prisma: Database;
  readonly outbox: OutboxWriter<TransactionClient>;
  readonly context: EventContext;
  /** Tenant scope for every query (ADR-0008 §2) — injected by the composition root. */
  readonly tenantId: string;
}

function requireTx(tx: unknown): TransactionClient {
  if (tx === undefined || tx === null) throw new Error("Components repository.save requires the unit of work's transaction client (ADR-0003).");
  return tx as TransactionClient;
}

/** Production `ComponentDefinitionRepository` on the `components` schema (optimistic locking + same-tx outbox). */
export class PrismaComponentDefinitionRepository implements ComponentDefinitionRepository {
  constructor(private readonly deps: PrismaComponentsRepositoryDeps) {}

  async save(definition: ComponentDefinition, tx?: unknown): Promise<void> {
    const client = requireTx(tx);
    const id = definition.id.toString();
    if (definition.version === 0) {
      await client.componentDefinition.create({ data: ComponentDefinitionMapper.toRow(definition, this.deps.tenantId) });
    } else {
      const updated = await client.componentDefinition.updateMany({ where: { id, tenantId: this.deps.tenantId, version: definition.version }, data: { ...ComponentDefinitionMapper.toUpdate(definition), version: { increment: 1 } } });
      if (updated.count === 0) throw new ConcurrencyError(`ComponentDefinition ${id} was modified concurrently (expected version ${definition.version})`);
    }
    await this.deps.outbox.write(definition.pullDomainEvents(), this.deps.context, client);
  }

  async findByKey(key: string, tx?: unknown): Promise<ComponentDefinition | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.componentDefinition.findFirst({ where: { tenantId: this.deps.tenantId, key } });
    return row === null ? null : ComponentDefinitionMapper.toDomain(row);
  }
}
