import type { Database, TransactionClient } from "@platform/db";
import type { EventContext, OutboxWriter } from "@platform/messaging";
import { ConcurrencyError } from "@platform/utils";
import type { Experience } from "../domain/experience";
import type { ExperienceRepository } from "../domain/repositories";
import { ExperienceMapper } from "./mappers";

export interface PrismaExperienceRepositoryDeps {
  readonly prisma: Database;
  readonly outbox: OutboxWriter<TransactionClient>;
  readonly context: EventContext;
  /** Tenant scope for every query (ADR-0008 §2) — injected by the composition root. */
  readonly tenantId: string;
}

function requireTx(tx: unknown): TransactionClient {
  if (tx === undefined || tx === null) throw new Error("Experience repository.save requires the unit of work's transaction client (ADR-0003).");
  return tx as TransactionClient;
}

/** Production `ExperienceRepository` on the `experience` schema (optimistic locking + same-tx outbox). */
export class PrismaExperienceRepository implements ExperienceRepository {
  constructor(private readonly deps: PrismaExperienceRepositoryDeps) {}

  async save(experience: Experience, tx?: unknown): Promise<void> {
    const client = requireTx(tx);
    const id = experience.id.toString();
    if (experience.version === 0) {
      await client.experience.create({ data: ExperienceMapper.toRow(experience, this.deps.tenantId) });
    } else {
      const updated = await client.experience.updateMany({ where: { id, tenantId: this.deps.tenantId, version: experience.version }, data: { ...ExperienceMapper.toUpdate(experience), version: { increment: 1 } } });
      if (updated.count === 0) throw new ConcurrencyError(`Experience ${id} was modified concurrently (expected version ${experience.version})`);
    }
    await this.deps.outbox.write(experience.pullDomainEvents(), this.deps.context, client);
  }

  async findByKey(key: string, tx?: unknown): Promise<Experience | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.experience.findFirst({ where: { tenantId: this.deps.tenantId, key } });
    return row === null ? null : ExperienceMapper.toDomain(row);
  }
}
