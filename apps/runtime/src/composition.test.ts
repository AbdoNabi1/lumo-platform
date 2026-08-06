import { describe, expect, it, vi } from "vitest";
import type { Database } from "@platform/db";
import { loadRuntimeConfig } from "./config";
import {
  buildPaymentCapturedRuntime,
  buildRuntimeCore,
  PrismaPaymentVerificationAdapter,
} from "./composition";
import { buildJobs, startJobLoop } from "./scheduler";
import {
  assertProductionLicensingBillingConfigured,
  assertProductionObjectStorageConfigured,
  assertProductionPaymentProviderConfigured,
  startApi,
} from "./api";
import { InMemoryObjectStorage, StorageServiceObjectStorage } from "@platform/media";
import { StripePaymentProvider } from "@platform/psp-stripe";
import type { Logger } from "@platform/utils";

const validEnv = {
  APP_ENV: "local",
  DATABASE_URL: "postgresql://lumo:lumo@localhost:5432/lumo",
  REDIS_URL: "redis://localhost:6379",
  KAFKA_BROKERS: "localhost:19092",
  AUTH_ISSUER_URL: "https://auth.lumo.local",
  AUTH_JWKS_URL: "https://auth.lumo.local/.well-known/jwks.json",
  KETO_WRITE_URL: "https://keto.lumo.local:4467",
  KRATOS_PUBLIC_URL: "https://kratos.lumo.local:4433",
  KRATOS_ADMIN_URL: "https://kratos.lumo.local:4434",
} as NodeJS.ProcessEnv;

describe("runtime configuration (the ONLY process.env reader)", () => {
  it("parses a valid environment with typed defaults", () => {
    const config = loadRuntimeConfig(validEnv);
    expect(config.TENANT_DEFAULT_ID).toBe("tenant-local");
    expect(config.RATE_LIMIT_PER_MINUTE).toBe(300);
    expect(config.OUTBOX_RETENTION_DAYS).toBe(7);
  });

  it("rejects a missing database url with a field-named error", () => {
    expect(() => loadRuntimeConfig({ ...validEnv, DATABASE_URL: undefined })).toThrow(
      /DATABASE_URL/,
    );
  });

  it("REJECTS SECURITY_ZERO_TRUST_ENFORCEMENT=on — buildSecurityHttpGuard is not mounted in any entrypoint (H-01)", () => {
    expect(() =>
      loadRuntimeConfig({
        ...validEnv,
        SECURITY_ZERO_TRUST_ENFORCEMENT: "on",
        SECURITY_PRINCIPAL_PROVISIONING: "on",
      }),
    ).toThrow(/SECURITY_ZERO_TRUST_ENFORCEMENT=on is not supported yet/);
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

  it("FAILS CLOSED on TENANT_MODE=multi — repositories are pinned to one tenant at construction (C2-6)", () => {
    expect(() =>
      buildRuntimeCore(loadRuntimeConfig({ ...validEnv, TENANT_MODE: "multi" })),
    ).toThrow(/TENANT_MODE=multi/);
  });

  it("composes the production payment-captured consumer graph (worker slice)", () => {
    const core = buildRuntimeCore(loadRuntimeConfig(validEnv));
    const runtime = buildPaymentCapturedRuntime(core);
    expect(runtime.topic).toBe("payments.payment_intent.captured.v1");
    expect(runtime.consumerGroup).toBe("orders.payment-captured");
    expect(runtime.isRunning).toBe(false); // built, not started — start() needs the broker
  });

  it("registers postgres + redis health checks on the core registry", async () => {
    const core = buildRuntimeCore(loadRuntimeConfig(validEnv));
    const report = await core.health.run();
    expect(report.components.map((c) => c.name)).toEqual(
      expect.arrayContaining(["postgres", "redis"]),
    );
    expect(report.status).toBe("unhealthy"); // honest: nothing is running on this machine
  });

  it("resolves InMemoryObjectStorage when no S3 config is present (M2-2) — unchanged prior behavior", () => {
    const core = buildRuntimeCore(loadRuntimeConfig(validEnv));
    expect(core.objectStorage).toBeInstanceOf(InMemoryObjectStorage);
  });

  it("resolves the real StorageServiceObjectStorage once S3 endpoint + credentials are configured (M2-2)", () => {
    const core = buildRuntimeCore(
      loadRuntimeConfig({
        ...validEnv,
        S3_ENDPOINT: "http://localhost:9000",
        S3_ACCESS_KEY_ID: "minioadmin",
        S3_SECRET_ACCESS_KEY: "minioadmin",
      }),
    );
    expect(core.objectStorage).toBeInstanceOf(StorageServiceObjectStorage);
  });

  it("resolves paymentProvider=undefined when no Stripe config is present (C2-2) — unchanged prior behavior", () => {
    const core = buildRuntimeCore(loadRuntimeConfig(validEnv));
    expect(core.paymentProvider).toBeUndefined();
  });

  it("resolves the real StripePaymentProvider once STRIPE_SECRET_KEY + STRIPE_WEBHOOK_SECRET are configured (C2-2)", () => {
    const core = buildRuntimeCore(
      loadRuntimeConfig({
        ...validEnv,
        STRIPE_SECRET_KEY: "sk_test_123",
        STRIPE_WEBHOOK_SECRET: "whsec_test_123",
      }),
    );
    expect(core.paymentProvider).toBeInstanceOf(StripePaymentProvider);
  });
});

describe("api entrypoint", () => {
  it("FAILS CLOSED outside local without a production MFA provider (C2-4) — rejects before touching the network", async () => {
    const core = buildRuntimeCore(loadRuntimeConfig(validEnv)); // local composition, always succeeds
    const prodConfig = loadRuntimeConfig({
      ...validEnv,
      APP_ENV: "production",
      KETO_READ_URL: "https://keto.lumo.local",
    });
    await expect(startApi(prodConfig, core)).rejects.toThrow(/MfaProviderResolver/);
  });

  it("FAILS CLOSED outside local without a production PaymentProvider (V-1) — same shape as the MFA guard, checked independently of it", () => {
    expect(() => assertProductionPaymentProviderConfigured("production", undefined)).toThrow(
      /PaymentProvider/,
    );
    expect(() => assertProductionPaymentProviderConfigured("production", undefined)).toThrow(
      /payments\/webhook/,
    );
  });

  it("stays permissive in local (matches the MFA guard's dev-mode behavior)", () => {
    expect(() => assertProductionPaymentProviderConfigured("local", undefined)).not.toThrow();
  });

  it("stays permissive outside local once a real PaymentProvider is resolved (C2-2)", () => {
    const fakeProvider = { createIntent: vi.fn() } as unknown as Parameters<
      typeof assertProductionPaymentProviderConfigured
    >[1];
    expect(() =>
      assertProductionPaymentProviderConfigured("production", fakeProvider),
    ).not.toThrow();
  });

  it("FAILS CLOSED outside local without a production Licensing billing adapter (M2-3) — same shape as the PaymentProvider guard, checked independently of it", () => {
    expect(() => assertProductionLicensingBillingConfigured("production")).toThrow(/Licensing/);
    expect(() => assertProductionLicensingBillingConfigured("production")).toThrow(
      /payments\/financeLedger/,
    );
  });

  it("stays permissive in local (matches the PaymentProvider guard's dev-mode behavior)", () => {
    expect(() => assertProductionLicensingBillingConfigured("local")).not.toThrow();
  });

  it("FAILS CLOSED outside local while the resolved object-storage adapter is still the in-memory stub (M2-2)", () => {
    expect(() =>
      assertProductionObjectStorageConfigured("production", new InMemoryObjectStorage()),
    ).toThrow(/object-storage/);
    expect(() =>
      assertProductionObjectStorageConfigured("production", new InMemoryObjectStorage()),
    ).toThrow(/S3_ENDPOINT/);
  });

  it("stays permissive in local while still the in-memory stub (matches the other guards' dev-mode behavior)", () => {
    expect(() =>
      assertProductionObjectStorageConfigured("local", new InMemoryObjectStorage()),
    ).not.toThrow();
  });

  it("does NOT throw outside local once a real adapter is resolved — the guard is adapter-identity-based, not appEnv-only", () => {
    const core = buildRuntimeCore(
      loadRuntimeConfig({
        ...validEnv,
        S3_ENDPOINT: "http://localhost:9000",
        S3_ACCESS_KEY_ID: "minioadmin",
        S3_SECRET_ACCESS_KEY: "minioadmin",
      }),
    );
    expect(() =>
      assertProductionObjectStorageConfigured("production", core.objectStorage),
    ).not.toThrow();
  });
});

describe("PrismaPaymentVerificationAdapter (M2-7 — now also wired into the consumer path's MarkOrderPaid, not just the admin path)", () => {
  interface FakeRow {
    readonly id: string;
    readonly orderRef: string;
    readonly tenantId: string;
    readonly status: string;
  }

  function fakePrisma(rows: readonly FakeRow[]): Database {
    return {
      paymentIntent: {
        findFirst: async ({ where }: { where: FakeRow }) => {
          const row = rows.find(
            (r) =>
              r.id === where.id &&
              r.orderRef === where.orderRef &&
              r.tenantId === where.tenantId &&
              r.status === where.status,
          );
          return row ?? null;
        },
      },
      // Deliberately partial fixture (only `paymentIntent.findFirst`) — needs the `unknown` hop
      // since it has no structural overlap with the full `Database` (PrismaClient) type.
    } as unknown as Database;
  }

  it("accepts a captured payment matching both the order and the tenant", async () => {
    const prisma = fakePrisma([
      { id: "pay-1", orderRef: "order-1", tenantId: "tenant-local", status: "captured" },
    ]);
    const adapter = new PrismaPaymentVerificationAdapter(prisma, "tenant-local");

    expect(await adapter.hasCapturedPayment("order-1", "pay-1")).toBe(true);
  });

  it("rejects when no matching captured payment exists — the invalid case", async () => {
    const adapter = new PrismaPaymentVerificationAdapter(fakePrisma([]), "tenant-local");

    expect(await adapter.hasCapturedPayment("order-1", "pay-1")).toBe(false);
  });

  it("rejects a payment id captured for a different order (replayed/mismatched event guard)", async () => {
    const prisma = fakePrisma([
      { id: "pay-1", orderRef: "order-2", tenantId: "tenant-local", status: "captured" },
    ]);
    const adapter = new PrismaPaymentVerificationAdapter(prisma, "tenant-local");

    expect(await adapter.hasCapturedPayment("order-1", "pay-1")).toBe(false);
  });

  it("rejects a payment scoped to a different tenant (tenant-isolation guard)", async () => {
    const prisma = fakePrisma([
      { id: "pay-1", orderRef: "order-1", tenantId: "other-tenant", status: "captured" },
    ]);
    const adapter = new PrismaPaymentVerificationAdapter(prisma, "tenant-local");

    expect(await adapter.hasCapturedPayment("order-1", "pay-1")).toBe(false);
  });

  it("rejects a matching row that is not yet captured (e.g. still requires_payment)", async () => {
    const prisma = fakePrisma([
      { id: "pay-1", orderRef: "order-1", tenantId: "tenant-local", status: "requires_payment" },
    ]);
    const adapter = new PrismaPaymentVerificationAdapter(prisma, "tenant-local");

    expect(await adapter.hasCapturedPayment("order-1", "pay-1")).toBe(false);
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
