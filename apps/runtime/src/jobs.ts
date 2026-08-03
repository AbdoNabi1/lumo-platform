import type { Logger } from "@platform/utils";
import type { RuntimeCore } from "./composition";

/** A single scheduled job — idempotent, single-flight per instance (the loop enforces the lock). */
export interface ScheduledJob {
  readonly name: string;
  readonly intervalMs: number;
  run(): Promise<void>;
}

/**
 * The platform's scheduled jobs (leaf module — no runtime-lifecycle import, so the scheduler entrypoint
 * and its runtime module can both use it without a cycle).
 *
 * Jobs today: outbox pruning (the outbox is a queue, not an event store — OutboxStore port contract).
 * Reservation expiry joins when ADR-0013's ledger lands; DLQ replay tooling joins with the ops sprint.
 * Distributed locking (Redis, Sprint 2.3) guards multi-instance schedulers.
 */
export function buildJobs(core: RuntimeCore): readonly ScheduledJob[] {
  return [
    {
      name: "outbox-prune",
      intervalMs: 60 * 60 * 1000,
      run: async () => {
        const cutoff = new Date(
          core.clock.now().getTime() - core.config.OUTBOX_RETENTION_DAYS * 24 * 60 * 60 * 1000,
        );
        const result = await core.prisma.outboxEntry.deleteMany({
          where: { status: "published", createdAt: { lt: cutoff } },
        });
        core.logger.info("outbox pruned", { deleted: result.count });
      },
    },
  ];
}

export function startJobLoop(
  jobs: readonly ScheduledJob[],
  log: Logger,
  lock?: { acquire(key: string, ttlMs: number): Promise<{ release(): Promise<boolean> } | null> },
): NodeJS.Timeout[] {
  return jobs.map((job) =>
    setInterval(() => {
      void (async () => {
        const handle = lock
          ? await lock.acquire(`job:${job.name}`, job.intervalMs)
          : { release: async () => true };
        if (handle === null) return; // another instance holds the job
        try {
          await job.run();
        } catch (error) {
          log.error("scheduled job failed", { job: job.name, error: String(error) });
        } finally {
          await handle.release();
        }
      })();
    }, job.intervalMs),
  );
}
