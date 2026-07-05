import { z } from "zod";

/**
 * Typed runtime configuration (Sprint 2.9). The ONLY place `process.env` is read — every
 * entrypoint calls `loadRuntimeConfig()` once and injects values downward. Extends the
 * infrastructure groups already validated by `@platform/config` with the runtime-only groups
 * (Kafka/Temporal/Ory/tenancy). Secrets support `*_FILE` variants upstream (doc 14).
 */
const schema = z.object({
  APP_ENV: z.enum(["local", "development", "staging", "production"]).default("local"),
  PORT: z.coerce.number().int().positive().default(3080),

  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().min(1),
  REDIS_KEY_PREFIX: z.string().default("lumo:"),

  KAFKA_BROKERS: z.string().min(1).default("localhost:19092"),
  KAFKA_CLIENT_ID: z.string().default("lumo-runtime"),

  TEMPORAL_ADDRESS: z.string().default("localhost:7233"),

  AUTH_ISSUER_URL: z.string().url().optional(),
  AUTH_JWKS_URL: z.string().url().optional(),
  AUTH_AUDIENCE: z.string().default("lumo-admin"),
  KETO_READ_URL: z.string().url().optional(),

  TENANT_MODE: z.enum(["single", "multi"]).default("single"),
  TENANT_DEFAULT_ID: z.string().default("tenant-local"),

  RATE_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(300),
  OUTBOX_RETENTION_DAYS: z.coerce.number().int().positive().default(7),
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
