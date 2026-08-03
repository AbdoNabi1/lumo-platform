import { SECURITY_PUBLISHED_EVENTS } from "@platform/security";
import type { ModuleContext, RuntimeModule } from "../module";
import { wireSecurityProviders } from "../security/wire-security-providers";
import { wireSecurityEdge } from "../security/wire-security-edge";

const EVENT_TYPE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){2}$/;

/**
 * Security bounded context as a runtime module (Enterprise Security Platform, Sprint P2.0, ADR-0023).
 * Boot verification only. Owns the unified Principal model (non-human identity + human references),
 * credentials/sessions, the RBAC/ABAC role registry, versioned zero-trust policy, delegation, tenant
 * security profiles, the WORM audit ledger and the zero-trust decision — it OWNS NO enforcement
 * (Entitlement/Keto enforce; Identity owns human identity/consent). Fails the boot on a missing Postgres
 * URL or a non-conforming published event type (FF-ARCH-07). Now Postgres-backed (Phase-2 hardening
 * G-SEC-1): the `security` schema + Prisma repositories are the durable slice.
 */
export function securityModule(): RuntimeModule {
  return {
    name: "security",
    version: "1.0.0",
    validate({ core }: ModuleContext) {
      if (core.config.DATABASE_URL.trim().length === 0) {
        throw new Error("security requires DATABASE_URL (principals/credentials/sessions/roles/policies/audit are Postgres-backed)");
      }
      const invalid = SECURITY_PUBLISHED_EVENTS.filter((type) => !EVENT_TYPE.test(type));
      if (invalid.length > 0) throw new Error(`security publishes invalid event type(s): ${invalid.join(", ")}`);
    },
    async start({ core }: ModuleContext) {
      // H-3 (G-SEC-2): construct the selected cloud KMS/HSM/threat providers (fail-closed, lazy clients —
      // no network until used) and log the selection. They bind to the security context's ports via the
      // composition overrides when the security HTTP service is mounted (same seam as the H-2 identity
      // binding). `local` selects nothing and the context's offline providers stand in.
      const providers = wireSecurityProviders({ config: core.config, logger: core.logger });
      core.logger.info("security providers selected", {
        providers: providers.summary.length > 0 ? providers.summary.join(" ") : "local (node:crypto + reference feed)",
      });
      // H-4 (G-SEC-3): build the OTel telemetry sink, instrumentation, and edge cache at boot. The
      // zero-trust guard/evaluator + middleware bind to these via the composition seam when the security
      // HTTP service is mounted (same deferred-binding pattern as the H-3 providers / H-2 identity).
      wireSecurityEdge({ logger: core.logger });
      core.logger.info("security observability + edge zero-trust wired", { telemetry: "otel", cache: "edge" });
      return {};
    },
  };
}
