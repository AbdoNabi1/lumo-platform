import { logger, type Logger } from "@platform/utils";
import { loadRuntimeConfig, type RuntimeConfig } from "./config";
import { buildRuntimeCore, type RuntimeCore } from "./composition";
import { startHealthServer } from "./health-server";
import { startRuntimeTelemetry } from "./telemetry";

export interface ScheduledJob {
  readonly name: string;
  readonly intervalMs: number;
  run(): Promise<void>;
}

/**
 * Scheduler entrypoint (Sprint 2.9): a deliberately boring interval-based job runner — jobs are
 * injected, single-flight per job, failures logged and retried next tick (jobs must be
 * idempotent). Cron-expression scheduling and Temporal Schedules replace the interval loop when
 * the runtime host lands (doc 26 §7) — the JOB CONTRACT is what matters and it stays.
 *
 * Jobs today: outbox pruning (the outbox is a queue, not an event store — OutboxStore port
 * contract). Reservation expiry joins when ADR-0013's ledger lands (`expire` appends);
 * DLQ replay tooling joins with the ops sprint. Distributed locking (Redis, Sprint 2.3) guards
 * multi-instance schedulers.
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
        // C2-3: production publishing is Debezium/CDC (OutboxRelay's own doc comment: "In production
        // Debezium (CDC) streams the outbox table directly, so this relay is not deployed"). CDC reads
        // via WAL and never writes back to the row, so `markPublished` — the only thing that sets
        // status="published" — never runs on the Prisma-backed path; it only runs inside OutboxRelay
        // (local/test, InMemoryOutboxStore). Pruning on status=="published" therefore matched zero
        // production rows forever. Age is the only signal CDC leaves behind, so prune on age alone —
        // `@@index([createdAt])` (platform.prisma) exists for exactly this.
        const stillPending = await core.prisma.outboxEntry.count({
          where: { status: "pending", createdAt: { lt: cutoff } },
        });
        if (stillPending > 0) {
          // Not necessarily lost — CDC gives no completion signal to check against — but a row this
          // far past retention is old enough that CDC lag alone should not explain it. Surfaced rather
          // than pruned silently, so this job cannot mask a stalled replication slot or connector.
          core.logger.warn("outbox pruning rows CDC never confirmed published", {
            count: stillPending,
            retentionDays: core.config.OUTBOX_RETENTION_DAYS,
          });
        }
        const result = await core.prisma.outboxEntry.deleteMany({
          where: { createdAt: { lt: cutoff } },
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

export async function startScheduler(config: RuntimeConfig, core?: RuntimeCore): Promise<void> {
  const runtime = core ?? buildRuntimeCore(config);
  // H-03: see api.ts — same activation, this process's role suffix.
  const telemetry = startRuntimeTelemetry(config, "scheduler");
  const timers = startJobLoop(buildJobs(runtime), runtime.logger, runtime.distributedLock);

  // F5/F3: same reason as the worker — 22-deployment-scheduler.yaml probes /healthz + /readyz and
  // scrapes /metrics, and this process starts no Fastify server of its own.
  const health = startHealthServer(runtime.health, config.PORT, runtime.metrics);

  logger.info("scheduler started", { jobs: timers.length, env: config.APP_ENV });

  const shutdown = async (): Promise<void> => {
    logger.info("scheduler shutting down");
    health.close();
    for (const timer of timers) clearInterval(timer);
    await runtime.redis.disconnect();
    await runtime.prisma.$disconnect();
    await telemetry.shutdown();
  };
  process.once("SIGINT", () => void shutdown());
  process.once("SIGTERM", () => void shutdown());
}

if (process.argv[1]?.endsWith("scheduler.ts") || process.argv[1]?.endsWith("scheduler.js")) {
  startScheduler(loadRuntimeConfig()).catch((error: unknown) => {
    logger.error("scheduler failed to start", { error: String(error) });
    process.exitCode = 1;
  });
}
