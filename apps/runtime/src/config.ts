import { z } from "zod";

/**
 * Typed runtime configuration — the ONLY place `process.env` is read (D-050b). Every entrypoint
 * (api/worker/scheduler) calls `loadRuntimeConfig()` once at startup and injects the values
 * downward; no other code touches `process.env`. Validation is fail-closed and field-named: a
 * missing or malformed required value aborts startup here, before any client is constructed.
 * Every field below is consumed by the runtime — there is no dead, unused, or hidden config.
 */
const schema = z
  .object({
    /** Deployment environment; gates the `local`-only permissive-authz escape hatch (D-048). */
    APP_ENV: z.enum(["local", "development", "staging", "production"]).default("local"),
    /** HTTP port — the API's server, and the Worker/Scheduler health+metrics server (F3/F5). */
    PORT: z.coerce.number().int().positive().default(3080),

    /** PostgreSQL connection string (Prisma). Required. */
    DATABASE_URL: z.string().min(1),
    /** Redis connection string — rate limiting, idempotency, response cache, distributed lock. Required. */
    REDIS_URL: z.string().min(1),
    /** Namespace prefix applied to every Redis key. */
    REDIS_KEY_PREFIX: z.string().default("lumo:"),

    /** Comma-separated Kafka/Redpanda bootstrap brokers (consumer fleet + producer). */
    KAFKA_BROKERS: z.string().min(1).default("localhost:19092"),
    /** Kafka client id reported to the broker. */
    KAFKA_CLIENT_ID: z.string().default("lumo-runtime"),

    /** OIDC issuer pinned by the JWT verifier (`iss`); required — there is no fake identity (D-048). */
    AUTH_ISSUER_URL: z.string().url(),
    /** JWKS endpoint the JWT verifier resolves keys from; also an API readiness probe (F3). Required. */
    AUTH_JWKS_URL: z.string().url(),
    /** Expected JWT audience (`aud`). */
    AUTH_AUDIENCE: z.string().default("lumo-admin"),
    /** Ory Keto read-API base for authorization + readiness (F3); required outside `local` (superRefine). */
    KETO_READ_URL: z.string().url().optional(),
    /** Ory Keto write-API base (relation-tuple sync); required outside `local` (H-2, superRefine). */
    KETO_WRITE_URL: z.string().url().optional(),
    /** Ory Kratos public-API base (session whoami); required outside `local` (H-2, superRefine). */
    KRATOS_PUBLIC_URL: z.string().url().optional(),
    /** Ory Kratos admin-API base (identity lookup + session revocation); required outside `local` (H-2). */
    KRATOS_ADMIN_URL: z.string().url().optional(),

    // ── H-3 (G-SEC-2) cloud KMS / HSM / Vault + threat-intel provider selection ──
    /** Which KMS/crypto provider backs Security's key operations (default `local` = node:crypto). */
    SECURITY_KMS_PROVIDER: z.enum(["local", "vault", "aws", "gcp", "azure"]).default("local"),

    // ── P2.0.2 runtime security completion — provisioning + zero-trust enforcement activation ──
    /**
     * Activates the Security runtime provisioning fleet (P2.0.2/A,D,E): the principal-provisioning
     * consumer (Identity events → `RegisterPrincipal`/`AssignRole`) and the startup policy/role/tenant
     * bootstrap (B). Default `off` ⇒ zero behaviour change. Enable this FIRST so the Security store is
     * populated before enforcement (below) is switched on — enforcement fails closed against an empty store.
     */
    SECURITY_PRINCIPAL_PROVISIONING: z
      .string()
      .default("off")
      .transform((v) => v.toLowerCase() === "on" || v.toLowerCase() === "true"),
    /**
     * Mounts `SecurityPermissionGuard` as the HTTP authorization point (P2.0.2/C): every protected
     * request runs `EvaluateAccess` (authn → threat → risk → device → policy → RBAC/ABAC → step-up →
     * WORM audit). Default `off` ⇒ the existing `AdminGuard` + Keto path stays the enforcement point, so
     * production is never bricked. When `on`, the runtime REQUIRES the Prisma-backed Security context to
     * build (fail-closed at boot; never falls open). Enable only after provisioning has seeded the store.
     */
    SECURITY_ZERO_TRUST_ENFORCEMENT: z
      .string()
      .default("off")
      .transform((v) => v.toLowerCase() === "on" || v.toLowerCase() === "true"),
    /**
     * Lifetime (seconds) of a **federated session mirror** — the Security session established on first
     * sight of an upstream IdP session id (ADR-0031, P2.0.3). Keep it at or below the Kratos session
     * lifetime: the mirror expiring only forces a re-federation on the next request, whereas a mirror
     * outliving its upstream session would keep honouring a login the IdP has already ended.
     */
    SECURITY_SESSION_MIRROR_TTL_SECONDS: z.coerce.number().int().positive().default(3600),
    /** Comma-separated threat-intel feeds to fan out (empty ⇒ the offline reference feed only). */
    SECURITY_THREAT_PROVIDERS: z.string().default(""),
    /** Optional HSM provider for hardware-backed signing (`none` disables it). */
    SECURITY_HSM_PROVIDER: z.enum(["none", "pkcs11", "cloudhsm", "yubihsm"]).default("none"),

    /** HashiCorp Vault Transit. */
    VAULT_ADDR: z.string().url().optional(),
    VAULT_TOKEN: z.string().optional(),
    VAULT_TRANSIT_MOUNT: z.string().default("transit"),
    VAULT_NAMESPACE: z.string().optional(),

    /** AWS KMS (SigV4). */
    AWS_REGION: z.string().optional(),
    AWS_KMS_KEY_ID: z.string().optional(),
    AWS_ACCESS_KEY_ID: z.string().optional(),
    AWS_SECRET_ACCESS_KEY: z.string().optional(),
    AWS_SESSION_TOKEN: z.string().optional(),

    /** Google Cloud KMS (bearer token via workload identity). */
    GCP_KMS_KEY_RESOURCE: z.string().optional(),
    GCP_KMS_ACCESS_TOKEN: z.string().optional(),

    /** Azure Key Vault (OAuth2 client-credentials). */
    AZURE_KEYVAULT_URL: z.string().url().optional(),
    AZURE_KEYVAULT_KEY_NAME: z.string().optional(),
    AZURE_OAUTH_TOKEN_URL: z.string().url().optional(),
    AZURE_OAUTH_CLIENT_ID: z.string().optional(),
    AZURE_OAUTH_CLIENT_SECRET: z.string().optional(),
    AZURE_OAUTH_SCOPE: z.string().default("https://vault.azure.net/.default"),

    /** Threat-intel feed credentials (each consumed only when the feed is selected). */
    THREAT_ABUSEIPDB_API_KEY: z.string().optional(),
    THREAT_VIRUSTOTAL_API_KEY: z.string().optional(),
    THREAT_OTX_API_KEY: z.string().optional(),
    THREAT_CLOUDFLARE_ACCOUNT_ID: z.string().optional(),
    THREAT_CLOUDFLARE_API_TOKEN: z.string().optional(),
    THREAT_CROWDSTRIKE_TOKEN_URL: z.string().url().optional(),
    THREAT_CROWDSTRIKE_CLIENT_ID: z.string().optional(),
    THREAT_CROWDSTRIKE_CLIENT_SECRET: z.string().optional(),
    THREAT_CROWDSTRIKE_API_BASE: z.string().url().default("https://api.crowdstrike.com"),
    THREAT_DEFENDER_TOKEN_URL: z.string().url().optional(),
    THREAT_DEFENDER_CLIENT_ID: z.string().optional(),
    THREAT_DEFENDER_CLIENT_SECRET: z.string().optional(),
    THREAT_DEFENDER_SCOPE: z.string().optional(),
    THREAT_DEFENDER_API_BASE: z.string().url().optional(),

    /** HSM (PKCS#11 module path + per-target config; the native module lives in the deployment image). */
    HSM_PKCS11_MODULE: z.string().optional(),
    HSM_CLOUDHSM_CLUSTER_ID: z.string().optional(),
    HSM_YUBIHSM_CONNECTOR_URL: z.string().url().optional(),

    /** Tenant pinned by single-tenant deployments (ADR-0008); every repository scopes to it. */
    TENANT_DEFAULT_ID: z.string().default("tenant-local"),

    /**
     * Temporal server address for the Purchase Saga worker (ADR-0012). Optional: when unset, the
     * worker entrypoint skips saga hosting entirely rather than failing — the saga is fully coded
     * and unit-verified in-process (`purchase-saga-activities.e2e.test.ts`), but actually connecting
     * to a Temporal server has never been possible in this environment (no Docker/Temporal host
     * available here, the same standing constraint every prior sprint has recorded for Postgres/
     * Redis/Kafka). Set this to enable it once a real Temporal deployment exists.
     */
    TEMPORAL_ADDRESS: z.string().optional(),

    /** Retention window for published outbox rows; the scheduler prunes rows older than this. */
    OUTBOX_RETENTION_DAYS: z.coerce.number().int().positive().default(7),

    // ── OpenTelemetry (P2.0.1 runtime activation of the existing @platform/observability SDK) ──
    /** Base OTel service name; each entrypoint suffixes its role (`-api`/`-worker`/`-scheduler`). */
    OTEL_SERVICE_NAME: z.string().default("lumo-runtime"),
    /** OTLP collector endpoint; when set, traces/metrics export there (else the SDK's own default). */
    OTEL_EXPORTER_OTLP_ENDPOINT: z.string().url().optional(),
    /** Enable trace export. Off by default so local/tests never attempt to reach a collector. */
    OTEL_TRACES_ENABLED: z
      .string()
      .default("false")
      .transform((v) => v.toLowerCase() === "true"),
    /** Enable metric export (feeds the OTel-sourced security dashboards). Off by default. */
    OTEL_METRICS_ENABLED: z
      .string()
      .default("false")
      .transform((v) => v.toLowerCase() === "true"),
  })
  .superRefine((cfg, ctx) => {
    // Keto authorization is mandatory outside `local` (fail-closed, D-048); `local` keeps the
    // permissive escape hatch, so KETO_READ_URL is optional only there. Mirrors the runtime
    // composition's requirement so the schema is the single source of truth.
    if (cfg.APP_ENV !== "local" && cfg.KETO_READ_URL === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["KETO_READ_URL"],
        message: "KETO_READ_URL is required unless APP_ENV=local (authorization fails closed).",
      });
    }
    // H-2 (G-SEC-4): live identity binding (Keto relation-tuple sync + Kratos identity/session) is
    // mandatory outside `local` — the security enforcement sync must not silently no-op in production.
    for (const key of ["KETO_WRITE_URL", "KRATOS_PUBLIC_URL", "KRATOS_ADMIN_URL"] as const) {
      if (cfg.APP_ENV !== "local" && cfg[key] === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [key],
          message: `${key} is required unless APP_ENV=local (Ory identity binding, H-2).`,
        });
      }
    }
    // P2.0.2 (C): zero-trust HTTP enforcement fails closed against an unpopulated Security store, so it
    // must not be enabled without the provisioning fleet that seeds principals/roles/policies (A,B,D,E).
    if (cfg.SECURITY_ZERO_TRUST_ENFORCEMENT && !cfg.SECURITY_PRINCIPAL_PROVISIONING) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["SECURITY_ZERO_TRUST_ENFORCEMENT"],
        message:
          "SECURITY_ZERO_TRUST_ENFORCEMENT requires SECURITY_PRINCIPAL_PROVISIONING=on (enforcement fails closed against an unprovisioned store).",
      });
    }
    // H-3 (G-SEC-2): the selected cloud KMS / HSM / threat providers must be fully configured — a
    // half-configured provider fails closed at startup rather than silently degrading cryptography.
    const requireKeys = (keys: readonly (keyof typeof cfg)[], why: string): void => {
      for (const key of keys) {
        if (cfg[key] === undefined || cfg[key] === "") {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [key],
            message: `${String(key)} is required when ${why}.`,
          });
        }
      }
    };
    const kmsRequired: Record<string, readonly (keyof typeof cfg)[]> = {
      vault: ["VAULT_ADDR", "VAULT_TOKEN"],
      aws: ["AWS_REGION", "AWS_KMS_KEY_ID", "AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY"],
      gcp: ["GCP_KMS_KEY_RESOURCE", "GCP_KMS_ACCESS_TOKEN"],
      azure: [
        "AZURE_KEYVAULT_URL",
        "AZURE_KEYVAULT_KEY_NAME",
        "AZURE_OAUTH_TOKEN_URL",
        "AZURE_OAUTH_CLIENT_ID",
        "AZURE_OAUTH_CLIENT_SECRET",
      ],
    };
    if (cfg.SECURITY_KMS_PROVIDER !== "local")
      requireKeys(
        kmsRequired[cfg.SECURITY_KMS_PROVIDER] ?? [],
        `SECURITY_KMS_PROVIDER=${cfg.SECURITY_KMS_PROVIDER}`,
      );

    const threatRequired: Record<string, readonly (keyof typeof cfg)[]> = {
      abuseipdb: ["THREAT_ABUSEIPDB_API_KEY"],
      virustotal: ["THREAT_VIRUSTOTAL_API_KEY"],
      "alienvault-otx": ["THREAT_OTX_API_KEY"],
      cloudflare: ["THREAT_CLOUDFLARE_ACCOUNT_ID", "THREAT_CLOUDFLARE_API_TOKEN"],
      crowdstrike: [
        "THREAT_CROWDSTRIKE_TOKEN_URL",
        "THREAT_CROWDSTRIKE_CLIENT_ID",
        "THREAT_CROWDSTRIKE_CLIENT_SECRET",
      ],
      "microsoft-defender": [
        "THREAT_DEFENDER_TOKEN_URL",
        "THREAT_DEFENDER_CLIENT_ID",
        "THREAT_DEFENDER_CLIENT_SECRET",
        "THREAT_DEFENDER_API_BASE",
      ],
    };
    for (const feed of cfg.SECURITY_THREAT_PROVIDERS.split(",")
      .map((f) => f.trim())
      .filter((f) => f.length > 0)) {
      if (!(feed in threatRequired)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["SECURITY_THREAT_PROVIDERS"],
          message: `unknown threat provider '${feed}'.`,
        });
        continue;
      }
      requireKeys(threatRequired[feed] ?? [], `SECURITY_THREAT_PROVIDERS includes '${feed}'`);
    }

    if (cfg.SECURITY_HSM_PROVIDER !== "none") {
      requireKeys(["HSM_PKCS11_MODULE"], `SECURITY_HSM_PROVIDER=${cfg.SECURITY_HSM_PROVIDER}`);
      if (cfg.SECURITY_HSM_PROVIDER === "cloudhsm")
        requireKeys(["HSM_CLOUDHSM_CLUSTER_ID"], "SECURITY_HSM_PROVIDER=cloudhsm");
      if (cfg.SECURITY_HSM_PROVIDER === "yubihsm")
        requireKeys(["HSM_YUBIHSM_CONNECTOR_URL"], "SECURITY_HSM_PROVIDER=yubihsm");
    }
  });

export type RuntimeConfig = z.infer<typeof schema>;

export function loadRuntimeConfig(env: NodeJS.ProcessEnv = process.env): RuntimeConfig {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid runtime configuration: ${issues}`);
  }
  return parsed.data;
}
