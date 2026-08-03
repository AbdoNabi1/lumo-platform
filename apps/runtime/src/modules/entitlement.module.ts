import { POLICY_PIPELINE } from "@platform/entitlement";
import { ENTITLEMENT_PUBLISHED_EVENTS } from "../entitlement/entitlement-events";
import type { ModuleContext, RuntimeModule } from "../module";

const EVENT_TYPE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){2}$/;

/**
 * Entitlement Control Plane production wiring as a runtime module (P1.3, ADR-0029/0030). Boot verification only:
 * confirms the canonical entitlement events conform to `<context>.<aggregate>.<event>` and that the frozen policy
 * pipeline is intact. The guard/middleware/adapters are wired from the composition root; enforcement delegates to
 * Licensing (PDP) + Feature Registry (frozen) + Usage — no ownership is taken here. Depends on `licensing` and
 * `feature-registry` starting first.
 */
export function entitlementModule(): RuntimeModule {
  return {
    name: "entitlement",
    version: "1.0.0",
    dependsOn: ["licensing", "feature-registry"],
    validate(_ctx: ModuleContext) {
      const invalid = ENTITLEMENT_PUBLISHED_EVENTS.filter((type) => !EVENT_TYPE.test(type));
      if (invalid.length > 0) throw new Error(`entitlement publishes invalid event type(s): ${invalid.join(", ")}`);
      if (POLICY_PIPELINE.length !== 5) throw new Error("entitlement policy pipeline must have exactly 5 stages (frozen, ADR-0029)");
    },
  };
}
