import { describe, expect, it } from "vitest";
import { createPlatformRuntime } from "./platform";
import { RuntimeMetrics } from "./metrics";
import { httpApiModule } from "./modules/http-api.module";
import { ordersConsumerModule } from "./modules/orders-consumer.module";
import { securityConsumerModule } from "./modules/security-consumer.module";
import { securityProvisioningModule } from "./modules/security-provisioning.module";
import { trackingIngestModule } from "./modules/tracking-ingest.module";
import { schedulerModule } from "./modules/scheduler.module";
import { healthServerModule } from "./modules/health-server.module";

/**
 * Phase 8.1 smoke check — the three entrypoints' EXACT module-registration graphs (api.ts/worker.ts/
 * scheduler.ts), built with zero I/O. `createPlatformRuntime()` + `.register()` are pure (a Map insert
 * + a duplicate-name guard) — no `RuntimeCore`, no Postgres/Redis/Kafka needed — so this proves every
 * entrypoint's module graph is well-formed (every context module registers exactly once, no name
 * collisions with the cross-cutting modules layered on top) without booting real infra. It does NOT
 * prove `start()` succeeds against live services — that needs the Docker host every prior sprint has
 * recorded as unavailable here; `composition.test.ts` already covers the honest "unhealthy without
 * infra" health-check case for the api graph.
 */
describe("platform module graphs (Phase 8.1 smoke — zero I/O)", () => {
  it("api entrypoint's graph registers without duplicate/unknown-module errors", () => {
    const metrics = new RuntimeMetrics();
    expect(() => createPlatformRuntime().register(httpApiModule(metrics))).not.toThrow();
  });

  it("worker entrypoint's graph registers without duplicate/unknown-module errors", () => {
    const metrics = new RuntimeMetrics();
    expect(() =>
      createPlatformRuntime()
        .register(ordersConsumerModule(metrics))
        .register(securityConsumerModule(metrics))
        .register(securityProvisioningModule(metrics))
        .register(trackingIngestModule(metrics))
        .register(healthServerModule(metrics, ["orders-consumer"])),
    ).not.toThrow();
  });

  it("scheduler entrypoint's graph registers without duplicate/unknown-module errors", () => {
    const metrics = new RuntimeMetrics();
    expect(() =>
      createPlatformRuntime().register(schedulerModule()).register(healthServerModule(metrics, ["scheduler"])),
    ).not.toThrow();
  });

  it("rejects a genuinely duplicate module name (the guard this smoke test relies on actually works)", () => {
    const metrics = new RuntimeMetrics();
    expect(() =>
      createPlatformRuntime().register(httpApiModule(metrics)).register(httpApiModule(metrics)),
    ).toThrow(/Duplicate runtime module/);
  });
});
