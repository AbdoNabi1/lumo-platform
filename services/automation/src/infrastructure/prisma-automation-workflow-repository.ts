import type { Database, TransactionClient } from "@platform/db";
import type { EventContext, OutboxWriter } from "@platform/messaging";
import { ConcurrencyError } from "@platform/utils";
import type { AutomationWorkflow } from "../domain/automation-workflow";
import type { AutomationWorkflowRepository } from "../domain/automation-workflow-repository";
import { AutomationWorkflowMapper } from "./automation-workflow.mapper";

export interface PrismaAutomationWorkflowRepositoryDeps {
  readonly prisma: Database;
  readonly outbox: OutboxWriter<TransactionClient>;
  readonly context: EventContext;
  /** Tenant scope for every query (ADR-0008 §2) — injected by the composition root. */
  readonly tenantId: string;
}

/**
 * Production `AutomationWorkflowRepository` on the `automation` schema. Optimistic locking + same-transaction
 * outbox per ADR-0003. Trigger/actions/executions are stored as JSONB on the single row.
 */
export class PrismaAutomationWorkflowRepository implements AutomationWorkflowRepository {
  private readonly deps: PrismaAutomationWorkflowRepositoryDeps;

  constructor(deps: PrismaAutomationWorkflowRepositoryDeps) {
    this.deps = deps;
  }

  async save(workflow: AutomationWorkflow, tx?: unknown): Promise<void> {
    const client = this.requireTx(tx);
    const tenantId = this.deps.tenantId;
    const id = workflow.id.toString();

    if (workflow.version === 0) {
      await client.automationWorkflow.create({ data: AutomationWorkflowMapper.toRow(workflow, tenantId) });
    } else {
      const updated = await client.automationWorkflow.updateMany({
        where: { id, tenantId, version: workflow.version },
        data: { ...AutomationWorkflowMapper.toUpdate(workflow), version: { increment: 1 } },
      });
      if (updated.count === 0) {
        throw new ConcurrencyError(`AutomationWorkflow ${id} was modified concurrently (expected version ${workflow.version})`);
      }
    }
    await this.deps.outbox.write(workflow.pullDomainEvents(), this.deps.context, client);
  }

  async findById(id: string, tx?: unknown): Promise<AutomationWorkflow | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.automationWorkflow.findFirst({ where: { id, tenantId: this.deps.tenantId } });
    return row === null ? null : AutomationWorkflowMapper.toDomain(row);
  }

  async findByKey(key: string, tx?: unknown): Promise<AutomationWorkflow | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.automationWorkflow.findFirst({ where: { tenantId: this.deps.tenantId, key } });
    return row === null ? null : AutomationWorkflowMapper.toDomain(row);
  }

  private requireTx(tx: unknown): TransactionClient {
    if (tx === undefined || tx === null) {
      throw new Error("PrismaAutomationWorkflowRepository.save requires the unit of work's transaction client (ADR-0003).");
    }
    return tx as TransactionClient;
  }
}
