import { describe, expect, it, vi } from "vitest";
import { HealthRegistry } from "@platform/health";
import { PlatformRuntime, type RuntimeModule } from "./module";
import type { RuntimeCore } from "./composition";
import { createPlatformRuntime } from "./platform";
import { reportStartupDiagnostics } from "./diagnostics";
import { RuntimeMetrics } from "./metrics";
import { httpApiModule } from "./modules/http-api.module";
import { ordersConsumerModule } from "./modules/orders-consumer.module";
import { schedulerModule } from "./modules/scheduler.module";
import { healthServerModule } from "./modules/health-server.module";

function fakeCore(overrides: Partial<{ DATABASE_URL: string }> = {}): RuntimeCore {
  return {
    config: {
      APP_ENV: "local",
      DATABASE_URL: overrides.DATABASE_URL ?? "postgres://localhost/lumo",
      TENANT_DEFAULT_ID: "tenant-test",
      // H-3 provider selection defaults (the zod schema always supplies these).
      SECURITY_KMS_PROVIDER: "local",
      SECURITY_THREAT_PROVIDERS: "",
      SECURITY_HSM_PROVIDER: "none",
    },
    logger: { debug: () => undefined, info: () => undefined, warn: () => undefined, error: () => undefined, child: () => undefined },
    health: new HealthRegistry(),
  } as unknown as RuntimeCore;
}

describe("PlatformRuntime (module runtime + boot verification)", () => {
  it("verifies then starts modules in dependency order", async () => {
    const order: string[] = [];
    const mod = (name: string, dependsOn?: string[]): RuntimeModule => ({
      name,
      dependsOn,
      start: () => void order.push(name),
    });
    const runtime = new PlatformRuntime().register(mod("a", ["b"])).register(mod("b")).register(mod("c", ["a"]));
    const booted = await runtime.boot(fakeCore());
    expect(order.indexOf("b")).toBeLessThan(order.indexOf("a"));
    expect(order.indexOf("a")).toBeLessThan(order.indexOf("c"));
    expect(booted.diagnostics().map((m) => m.status)).toEqual(["started", "started", "started"]);
  });

  it("aborts the boot when ANY module fails verification — and starts NOTHING", async () => {
    const start = vi.fn();
    const runtime = new PlatformRuntime()
      .register({ name: "ok", start })
      .register({ name: "bad", validate: () => { throw new Error("missing prerequisite"); } });
    await expect(runtime.boot(fakeCore())).rejects.toThrow(/verification failed/i);
    expect(start).not.toHaveBeenCalled(); // fail-closed: no partial boot
  });

  it("rolls back already-started modules when a later start fails", async () => {
    const stop = vi.fn();
    const runtime = new PlatformRuntime()
      .register({ name: "first", start: () => ({ stop }) })
      .register({ name: "second", dependsOn: ["first"], start: () => { throw new Error("boom"); } });
    await expect(runtime.boot(fakeCore())).rejects.toThrow(/failed to start/i);
    expect(stop).toHaveBeenCalledOnce(); // "first" was rolled back
  });

  it("detects a cyclic module dependency", async () => {
    const runtime = new PlatformRuntime()
      .register({ name: "x", dependsOn: ["y"] })
      .register({ name: "y", dependsOn: ["x"] });
    await expect(runtime.boot(fakeCore())).rejects.toThrow(/cyclic/i);
  });

  it("rejects a dependency on an unknown module and a duplicate registration", async () => {
    const runtime = new PlatformRuntime().register({ name: "a", dependsOn: ["ghost"] });
    await expect(runtime.boot(fakeCore())).rejects.toThrow(/unknown module/i);
    expect(() => new PlatformRuntime().register({ name: "a" }).register({ name: "a" })).toThrow(/duplicate/i);
  });

  it("stops modules in reverse order", async () => {
    const stopped: string[] = [];
    const runtime = new PlatformRuntime()
      .register({ name: "a", start: () => ({ stop: () => void stopped.push("a") }) })
      .register({ name: "b", dependsOn: ["a"], start: () => ({ stop: () => void stopped.push("b") }) });
    const booted = await runtime.boot(fakeCore());
    await booted.stop();
    expect(stopped).toEqual(["b", "a"]); // reverse of start order
  });
});

describe("Platform modules (all bounded contexts)", () => {
  it("boots every real bounded-context module and registers their health", async () => {
    const core = fakeCore();
    const booted = await createPlatformRuntime().boot(core);
    const names = booted.diagnostics().map((m) => m.name).sort();
    expect(names).toEqual([
      "analytics",
      "automation",
      "cart",
      "catalog",
      "checkout",
      "components",
      "content",
      "coupons",
      "customer360",
      "entitlement",
      "experience",
      "experimentation",
      "feature-flags",
      "feature-registry",
      "finance",
      "fulfillment",
      "identity",
      "inventory",
      "licensing",
      "localization",
      "loyalty",
      "media",
      "notifications",
      "orders",
      "pages",
      "payments",
      "platform-console",
      "pricing",
      "promotions",
      "recommendations",
      "reporting",
      "returns",
      "reviews",
      "search",
      "security",
      "seo",
      "shipping",
      "tenancy",
      "theme",
      "tracking",
      "wishlist",
    ]);
    const report = await core.health.run();
    expect(report.components.some((c) => c.name === "analytics-semantic-layer")).toBe(true);
  });

  it("fails the boot (fail-closed, all failures collected) when DATABASE_URL is missing", async () => {
    await expect(createPlatformRuntime().boot(fakeCore({ DATABASE_URL: "" }))).rejects.toThrow(
      /identity requires DATABASE_URL/,
    );
    await expect(createPlatformRuntime().boot(fakeCore({ DATABASE_URL: "" }))).rejects.toThrow(
      /finance requires DATABASE_URL/,
    );
  });

  it("produces startup diagnostics", async () => {
    const core = fakeCore();
    const booted = await createPlatformRuntime().boot(core);
    const diag = reportStartupDiagnostics(core, booted);
    expect(diag.modules).toHaveLength(41);
    expect(diag.appEnv).toBe("local");
  });
});

describe("Process modules (entrypoint runtime adoption)", () => {
  // start()/stop() bind live infrastructure (HTTP/Kafka/Redis) and run in the entrypoints; the module
  // contracts (identity, dependency order, health) are verified offline here.
  const metrics = new RuntimeMetrics();

  it("the HTTP API module depends on context verification and contributes an auth readiness probe", () => {
    const mod = httpApiModule(metrics);
    expect(mod.name).toBe("http-api");
    expect(mod.dependsOn).toEqual(["finance", "analytics"]);
    const checks = mod.health?.({ core: fakeCore() } as never) ?? [];
    expect(checks.map((c) => c.name)).toContain("jwks");
  });

  it("worker + scheduler + health-server modules declare correct lifecycle dependencies", () => {
    expect(ordersConsumerModule(metrics).dependsOn).toEqual(["finance", "analytics"]);
    expect(schedulerModule().dependsOn).toEqual(["finance", "analytics"]);
    expect(healthServerModule(metrics, ["orders-consumer"]).dependsOn).toEqual(["orders-consumer"]);
  });

  it("composes a valid, acyclic module graph for each entrypoint", () => {
    // A composed platform must not throw on registration (unique names) — the boot's ordering pass
    // would then verify the DAG. (Booting is not exercised here: start() needs live infrastructure.)
    expect(() => createPlatformRuntime().register(httpApiModule(metrics))).not.toThrow();
    expect(() =>
      createPlatformRuntime().register(ordersConsumerModule(metrics)).register(healthServerModule(metrics, ["orders-consumer"])),
    ).not.toThrow();
    expect(() =>
      createPlatformRuntime().register(schedulerModule()).register(healthServerModule(metrics, ["scheduler"])),
    ).not.toThrow();
  });
});
