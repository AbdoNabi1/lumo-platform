import type { OverrideEffect } from "./merchant-feature-override";

/** The tier of the evaluation that decided a feature's availability (ADR-0018 addendum §D + addendum-2 §E). */
export type EntitlementSource =
  | "platform_emergency_override"
  | "platform_override"
  | "merchant_override"
  | "plan"
  | "feature_unavailable"
  | "flag_gate"
  | "none";

export interface EntitlementContext {
  /** Platform **emergency** override (Lumo-staff kill-switch/force-enable) — highest precedence. */
  readonly emergencyOverride?: OverrideEffect;
  /** Ordinary platform-level override (Sprint-5.5 compatibility tier). */
  readonly platformOverride?: OverrideEffect;
  /** Merchant manual override (Support/Operations — now `MerchantCapabilities`). */
  readonly merchantOverride?: OverrideEffect;
  /** Whether the tenant's pinned plan version entitles the feature. */
  readonly planEntitled: boolean;
  /** Feature Library availability verdict (stable/beta/dependency-met). Defaults to `true` (no library gate). */
  readonly featureAvailable?: boolean;
  /** Developer feature flag gate. Defaults to `true` (feature with no flag is not gated). */
  readonly flagEnabled: boolean;
}

export interface EntitlementVerdict {
  readonly allowed: boolean;
  readonly source: EntitlementSource;
}

/**
 * Pure resolver of feature availability in the fixed order (ADR-0018 addendum-2 §E):
 *
 *   Platform Emergency Override → Merchant Manual Override → Plan Entitlement → Feature Availability → Developer Feature Flag
 *
 * (The Sprint-5.5 ordinary `platformOverride` tier is retained between emergency and merchant for backward
 * compatibility.) A higher tier short-circuits lower ones. Business decisions never depend on the developer flag —
 * it is the last, purely-technical gate on an already-entitled + available feature.
 */
export class EntitlementResolver {
  resolve(ctx: EntitlementContext): EntitlementVerdict {
    if (ctx.emergencyOverride !== undefined) return { allowed: ctx.emergencyOverride === "enabled", source: "platform_emergency_override" };
    if (ctx.platformOverride !== undefined) return { allowed: ctx.platformOverride === "enabled", source: "platform_override" };
    if (ctx.merchantOverride !== undefined) return { allowed: ctx.merchantOverride === "enabled", source: "merchant_override" };
    if (ctx.planEntitled) {
      if (ctx.featureAvailable === false) return { allowed: false, source: "feature_unavailable" };
      return ctx.flagEnabled ? { allowed: true, source: "plan" } : { allowed: false, source: "flag_gate" };
    }
    return { allowed: false, source: "none" };
  }
}
