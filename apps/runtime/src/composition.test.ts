import { describe, expect, it } from "vitest";
import { loadRuntimeConfig } from "./config";
import { buildPaymentCapturedRuntime, buildRuntimeCore } from "./composition";
import { buildJobs, startJobLoop } from "./scheduler";
import type { Logger } from "@platform/utils";

const validEnv = {
  APP_ENV: "local",
  DATABASE_URL: "postgresql://lumo:lumo@localhost:5432/lumo",
  REDIS_URL: "redis://localhost:6379",
  KAFKA_BROKERS: "localhost:19092",
  AUTH_ISSUER_URL: "https://auth.lumo.local",
  AUTH_JWKS_URL: "https://auth.lumo.local/.well-known/jwks.json",
} as NodeJS.ProcessEnv;

describe("runtime configuration (the ONLY process.env reader)", () => {
  it("parses a valid environment with typed defaults", () => {
    const config = loadRuntimeConfig(validEnv);
    expect(config.TENANT_DEFAULT_ID).toBe("tenant-local");
    expect(config.AUTH_AUDIENCE).toBe("lumo-admin");
    expect(config.OUTBOX_RETENTION_DAYS).toBe(7);
  });

  it("rejects a missing database url with a field-named error", () => {
    expect(() => loadRuntimeConfig({ ...validEnv, DATABASE_URL: undefined })).toThrow(
      /DATABASE_URL/,
    );
  });
});

describe("composition root (lazy clients — graph builds without any Docker runtime)", () => {
  it("builds the full core graph side-effect-free", () => {
    const core = buildRuntimeCore(loadRuntimeConfig(validEnv));
    expect(core.authenticator).toBeDefined();
    expect(core.rateLimiter).toBeDefined();
    expect(core.idempotencyKeys).toBeDefined();
    expect(core.distributedLock).toBeDefined();
  });

  it("REQUIRES a JWKS issuer — no fake identity provider exists (D-048)", () => {
    expect(() =>
      buildRuntimeCore(loadRuntimeConfig({ ...validEnv, AUTH_JWKS_URL: undefined })),
    ).toThrow(/AUTH_JWKS_URL/);
  });

  it("FAILS CLOSED outside local when Keto is not configured", () => {
    expect(() =>
      buildRuntimeCore(loadRuntimeConfig({ ...validEnv, APP_ENV: "production" })),
    ).toThrow(/KETO_READ_URL/);
  });

  it("composes the production payment-captured consumer graph (worker slice)", () => {
    const core = buildRuntimeCore(loadRuntimeConfig(validEnv));
    const slice = buildPaymentCapturedRuntime(core);
    expect(slice.runtime.topic).toBe("payments.payment_intent.captured.v1");
    expect(slice.runtime.consumerGroup).toBe("orders.payment-captured");
    expect(slice.runtime.isRunning).toBe(false); // built, not started — start() needs the broker
  });

  it("registers postgres + redis health checks on the core registry", async () => {
    const core = buildRuntimeCore(loadRuntimeConfig(validEnv));
    const report = await core.health.run();
    expect(report.components.map((c) => c.name)).toEqual(
      expect.arrayContaining(["postgres", "redis"]),
    );
    expect(report.status).toBe("unhealthy"); // honest: nothing is running on this machine
  });
});

describe("scheduler jobs", () => {
  it("defines the outbox-prune job and the loop respects the distributed lock", async () => {
    const core = buildRuntimeCore(loadRuntimeConfig(validEnv));
    const jobs = buildJobs(core);
    expect(jobs.map((j) => j.name)).toEqual(["outbox-prune"]);

    let ran = 0;
    const silent: Logger = {
      debug: () => undefined,
      info: () => undefined,
      warn: () => undefined,
      error: () => undefined,
      child: () => silent,
    };
    const timers = startJobLoop(
      [{ name: "t", intervalMs: 5, run: async () => void (ran += 1) }],
      silent,
      { acquire: async () => null }, // another instance holds the lock
    );
    await new Promise((resolve) => setTimeout(resolve, 25));
    for (const t of timers) clearInterval(t);
    expect(ran).toBe(0); // lock respected — single-flight across instances
  });
});
