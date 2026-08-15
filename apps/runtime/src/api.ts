import { createAdminHttpApi } from "@platform/admin";
import { PrismaAuditTrail } from "@platform/db";
import { InMemoryObjectStorage, type ObjectStoragePort } from "@platform/media";
import { logger } from "@platform/utils";
import { loadRuntimeConfig, type RuntimeConfig } from "./config";
import {
  buildReturnsPaymentsPortAdapter,
  buildRuntimeCore,
  PrismaPaymentVerificationAdapter,
  PrismaRefundVerificationAdapter,
  type RuntimeCore,
} from "./composition";
import { startRuntimeTelemetry } from "./telemetry";

/**
 * V-1 (closed by C2-2): services/payments previously wired `PaymentProvider` unconditionally to
 * the in-memory stub (`verifyWebhook()` always `true`), so the public `POST /payments/webhook`
 * route would have accepted any payload with no real signature check. `buildRuntimeCore` now
 * resolves a real `StripePaymentProvider` (`@platform/psp-stripe`) whenever `STRIPE_SECRET_KEY`/
 * `STRIPE_WEBHOOK_SECRET` are configured; this guard takes the already-resolved value (mirroring
 * `assertProductionObjectStorageConfigured`'s shape — a real code path now exists, so "configured"
 * vs "not" must be told apart, not just asserted always-missing) and fails closed outside `local`
 * while it is still absent. `local` gets a warning so the gap stays visible during development.
 * Extracted (rather than inlined like the MFA check) only so it can be exercised directly in tests
 * without also needing a satisfied MFA guard.
 */
export function assertProductionPaymentProviderConfigured(
  appEnv: RuntimeConfig["APP_ENV"],
  paymentProvider: RuntimeCore["paymentProvider"],
): void {
  if (paymentProvider !== undefined) return;
  if (appEnv === "local") {
    logger.warn(
      "Payments webhook verification is permissive: no production PaymentProvider configured, " +
        "APP_ENV=local",
    );
  } else {
    throw new Error(
      "api: no production PaymentProvider is configured. The in-memory stub provider " +
        "(verifyWebhook always returns true) must never accept POST /payments/webhook outside " +
        "APP_ENV=local (V-1). Set STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET to configure the " +
        "real StripePaymentProvider (C2-2).",
    );
  }
}

/**
 * M2-3: services/licensing wires PaymentsPort/FinanceLedgerPort unconditionally to
 * InMemoryPaymentsAdapter/InMemoryFinanceLedgerAdapter (services/licensing/src/infrastructure/
 * deferred-billing-adapters.ts) in every environment — collect() always "succeeds" and
 * postSettlement() is a no-op, so a merchant can hold an active paid subscription and consume
 * licensed capability while zero money has ever actually been collected or posted to the Finance
 * ledger. No real PSP-backed adapter is wired anywhere in this codebase yet (building one is out
 * of scope here — same class of work as the still-open C2-2 real-PSP-adapter long pole, see
 * MEDIUM_REMEDIATION_PLAN.md). Fail closed outside `local`, mirroring the MFA (C2-4) and
 * PaymentProvider (V-1) guards above; `local` gets a warning so the gap stays visible during
 * development. Extracted the same way as `assertProductionPaymentProviderConfigured` so it can be
 * exercised directly in tests.
 */
export function assertProductionLicensingBillingConfigured(appEnv: RuntimeConfig["APP_ENV"]): void {
  if (appEnv === "local") {
    logger.warn(
      "Licensing billing is permissive: no production payments/financeLedger adapter configured, " +
        "APP_ENV=local",
    );
  } else {
    throw new Error(
      "api: no production Licensing payments/financeLedger adapter is configured. The in-memory " +
        "stubs (collect() always succeeds, postSettlement() is a no-op) must never back billing " +
        "outside APP_ENV=local (M2-3). Pass payments/financeLedger in createAdminHttpApi's deps " +
        "once real adapters exist.",
    );
  }
}

/**
 * M2-2: services/media wires `ObjectStoragePort` to `InMemoryObjectStorage` whenever no real
 * adapter is injected (services/media/src/infrastructure/object-storage-adapters.ts) — `exists()`
 * always returns `true` and `getDownloadUrl()` returns a URL template that has never pointed at
 * real storage, so every media asset's existence check and download link resolve through a stub
 * once Media's already-durable Postgres asset rows are browsed. `buildRuntimeCore` now resolves a
 * real `StorageServiceObjectStorage` whenever `S3_ENDPOINT`/`S3_ACCESS_KEY_ID`/
 * `S3_SECRET_ACCESS_KEY` are configured; this guard fails closed outside `local` if the resolved
 * adapter is still the in-memory stub, mirroring the MFA (C2-4) / PaymentProvider (V-1) /
 * Licensing (M2-3) guards above. Takes the already-resolved adapter (not just `appEnv`) because,
 * unlike those three, a real code path exists here — the guard must tell "configured" from "not".
 */
export function assertProductionObjectStorageConfigured(
  appEnv: RuntimeConfig["APP_ENV"],
  objectStorage: ObjectStoragePort,
): void {
  if (!(objectStorage instanceof InMemoryObjectStorage)) return;
  if (appEnv === "local") {
    logger.warn("Media object storage is permissive: no production S3 config, APP_ENV=local");
  } else {
    throw new Error(
      "api: no production object-storage adapter is configured for Media (M2-2). The in-memory " +
        "stub (exists() always true, getDownloadUrl() a URL template that never points at real " +
        "storage) must never back Media outside APP_ENV=local. Set S3_ENDPOINT, S3_ACCESS_KEY_ID, " +
        "and S3_SECRET_ACCESS_KEY to configure the real MinIO/S3 adapter.",
    );
  }
}

/**
 * API entrypoint (Sprint 2.9): the admin surface behind the full production pipeline —
 * JwtVerifier authentication, Keto-backed authorization (fail-closed outside local), Redis rate
 * limiting + idempotency, tenant-first resolution, health/ready/metrics/OpenAPI. gRPC binding
 * joins this process when the first internal caller (saga activities via api-clients, G-18)
 * exists — binding a port with zero callers would be decoration, not composition.
 *
 * G-39 (Runtime, partial close): `createAdminHttpApi` now passes `prisma`/`tenantId` through, so
 * every wired context with its own Prisma composition branch (Finance, Feature Registry,
 * Security, Customer 360 — confirmed by direct code read, not assumed) runs Prisma-backed here
 * instead of in-memory. The other 35 wired contexts have no Prisma branch of their own yet and
 * stay in-memory — this does not add one for them, only threads through what already exists.
 *
 * Purchase Saga (Sprint A1 Task 5): also passes a real `paymentVerification` adapter, so the
 * admin backoffice `markOrderPaid` action is gated against an actually-captured payment instead
 * of accepting any non-empty string. The event-driven `PaymentCapturedConsumer` path (in
 * `worker.ts`) is untouched — it builds its own separate `MarkOrderPaid` instance and was already
 * trustworthy by construction.
 */
export async function startApi(config: RuntimeConfig, core?: RuntimeCore): Promise<void> {
  const runtime = core ?? buildRuntimeCore(config);

  // C2-4: Security's default MFA provider (services/security/src/infrastructure/in-memory-auth-
  // adapters.ts) verifies against ONE hardcoded code — a reference/test stub, not proof of
  // possession. No real provider is wired anywhere in this codebase yet (building one is out of
  // scope here — see CRITICAL_4_REPORT.md). Fail closed outside `local` rather than let it answer
  // production MFA challenges; `local` gets a warning so the gap stays visible during development.
  if (config.APP_ENV === "local") {
    logger.warn("MFA is permissive: no production mfaProviders configured, APP_ENV=local");
  } else {
    throw new Error(
      "api: no production MfaProviderResolver is configured. The in-memory reference TOTP " +
        "provider (hardcoded validCode) must never answer MFA challenges outside APP_ENV=local " +
        "(C2-4). Pass mfaProviders in createAdminHttpApi's deps once a real provider exists.",
    );
  }

  assertProductionPaymentProviderConfigured(config.APP_ENV, runtime.paymentProvider);
  assertProductionLicensingBillingConfigured(config.APP_ENV);
  assertProductionObjectStorageConfigured(config.APP_ENV, runtime.objectStorage);

  // H-03: the shipped config enables OTEL_TRACES_ENABLED/OTEL_METRICS_ENABLED, but no entrypoint ever
  // called startRuntimeTelemetry — no trace or metric ever left the process. createTelemetry() is a
  // no-op when both flags are false (local/tests), so this is side-effect-free off the production path.
  // Started after the fail-closed guards above so a boot-time rejection never spins up telemetry.
  const telemetry = startRuntimeTelemetry(config, "api");

  const app = await createAdminHttpApi({
    serializer: runtime.serializer,
    idGenerator: runtime.idGenerator,
    clock: runtime.clock,
    accessControl: runtime.accessControl,
    authenticator: runtime.authenticator,
    rateLimiter: runtime.rateLimiter,
    idempotencyKeys: runtime.idempotencyKeys,
    responseCache: runtime.redis.cache,
    health: runtime.health,
    metrics: runtime.metrics,
    prisma: runtime.prisma,
    tenantId: runtime.config.TENANT_DEFAULT_ID,
    paymentVerification: new PrismaPaymentVerificationAdapter(
      runtime.prisma,
      runtime.config.TENANT_DEFAULT_ID,
    ),
    // Phase A.2 (F-04 closure): gates Returns' DecideResolution refund amount against the
    // refundable ceiling derived from Payments' own charges/refunds ledger — same wiring
    // convention as paymentVerification above (mirrors PrismaPaymentVerificationAdapter).
    refundVerification: new PrismaRefundVerificationAdapter(
      runtime.prisma,
      runtime.config.TENANT_DEFAULT_ID,
    ),
    // Phase A.3 (refund execution closure): the actual write side effect of an approved Returns
    // refund — bridges to Payments' own real `RefundPaymentLifecycle`, same wiring convention as
    // refundVerification above (present ⇒ real adapter; absent ⇒ Returns' own no-op stub, unchanged
    // for tests/local composition that don't pass it).
    paymentsPort: buildReturnsPaymentsPortAdapter(runtime),
    objectStorage: runtime.objectStorage,
    paymentProvider: runtime.paymentProvider,
    // H-02: every authorization decision on every admin action was recorded to a process-local,
    // never-pruned in-memory array (destroyed on restart, unbounded growth against the container
    // memory limit). The durable adapter, the `platform.audit_events` table, and the 7-year-retention
    // `platform.audit.entry_recorded.v1` topic all already existed — only this wiring was missing.
    auditTrail: new PrismaAuditTrail(runtime.prisma, runtime.idGenerator),
  });
  await app.listen({ port: config.PORT, host: "0.0.0.0" });
  logger.info("api listening", { port: config.PORT, env: config.APP_ENV });

  const shutdown = async (): Promise<void> => {
    logger.info("api shutting down");
    await app.close();
    await runtime.redis.disconnect();
    await runtime.prisma.$disconnect();
    await telemetry.shutdown();
  };
  process.once("SIGINT", () => void shutdown());
  process.once("SIGTERM", () => void shutdown());
}

if (process.argv[1]?.endsWith("api.ts") || process.argv[1]?.endsWith("api.js")) {
  startApi(loadRuntimeConfig()).catch((error: unknown) => {
    logger.error("api failed to start", { error: String(error) });
    process.exitCode = 1;
  });
}
