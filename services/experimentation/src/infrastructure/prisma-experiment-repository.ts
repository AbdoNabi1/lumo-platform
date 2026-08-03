import type { Database, TransactionClient } from "@platform/db";
import type { EventContext, OutboxWriter } from "@platform/messaging";
import { ConcurrencyError } from "@platform/utils";
import type { Experiment } from "../domain/experiment";
import type { ExperimentRepository } from "../domain/experiment-repository";
import { ExperimentMapper } from "./experiment.mapper";

export interface PrismaExperimentRepositoryDeps {
  readonly prisma: Database;
  readonly outbox: OutboxWriter<TransactionClient>;
  readonly context: EventContext;
  /** Tenant scope for every query (ADR-0008 §2) — injected by the composition root. */
  readonly tenantId: string;
}

/**
 * Production `ExperimentRepository` on the `experiment` schema. Optimistic locking + same-transaction outbox per
 * ADR-0003. Variants/audience/results are stored as JSONB on the single row.
 */
export class PrismaExperimentRepository implements ExperimentRepository {
  private readonly deps: PrismaExperimentRepositoryDeps;

  constructor(deps: PrismaExperimentRepositoryDeps) {
    this.deps = deps;
  }

  async save(experiment: Experiment, tx?: unknown): Promise<void> {
    const client = this.requireTx(tx);
    const tenantId = this.deps.tenantId;
    const id = experiment.id.toString();

    if (experiment.version === 0) {
      await client.experiment.create({ data: ExperimentMapper.toRow(experiment, tenantId) });
    } else {
      const updated = await client.experiment.updateMany({
        where: { id, tenantId, version: experiment.version },
        data: { ...ExperimentMapper.toUpdate(experiment), version: { increment: 1 } },
      });
      if (updated.count === 0) {
        throw new ConcurrencyError(`Experiment ${id} was modified concurrently (expected version ${experiment.version})`);
      }
    }
    await this.deps.outbox.write(experiment.pullDomainEvents(), this.deps.context, client);
  }

  async findById(id: string, tx?: unknown): Promise<Experiment | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.experiment.findFirst({ where: { id, tenantId: this.deps.tenantId } });
    return row === null ? null : ExperimentMapper.toDomain(row);
  }

  async findByKey(key: string, tx?: unknown): Promise<Experiment | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.experiment.findFirst({ where: { tenantId: this.deps.tenantId, key } });
    return row === null ? null : ExperimentMapper.toDomain(row);
  }

  private requireTx(tx: unknown): TransactionClient {
    if (tx === undefined || tx === null) {
      throw new Error("PrismaExperimentRepository.save requires the unit of work's transaction client (ADR-0003).");
    }
    return tx as TransactionClient;
  }
}
