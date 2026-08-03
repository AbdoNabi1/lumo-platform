import { ValueObject } from "@platform/domain";
import type { PlanVersion } from "./plan-version";

/** The explicit sections a plan version is composed of (ADR-0018 addendum-2 §G). */
export type PlanSectionName = "pricing" | "features" | "limits" | "usage" | "storage" | "automation" | "marketplace" | "ai" | "branding" | "support" | "sla";

export const PLAN_SECTION_NAMES: readonly PlanSectionName[] = ["pricing", "features", "limits", "usage", "storage", "automation", "marketplace", "ai", "branding", "support", "sla"];

/** A single plan section — a named, comparable bag of key→value settings. */
export interface PlanSection {
  readonly name: PlanSectionName;
  readonly values: Readonly<Record<string, string>>;
}

/** The diff of one section between two plan versions. */
export interface SectionDiff {
  readonly name: PlanSectionName;
  readonly changed: boolean;
  readonly added: readonly string[];
  readonly removed: readonly string[];
  readonly modified: readonly string[];
}

interface PlanSectionsProps {
  readonly sections: Readonly<Record<PlanSectionName, Readonly<Record<string, string>>>>;
}

function creditsFor(prefix: string, credits: Readonly<Record<string, number>>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(credits)) if (k.startsWith(prefix)) out[k] = String(v);
  return out;
}

/**
 * A plan version projected into **explicit, comparable domain sections** (a plan is not a JSON blob). Derived from
 * the version's limits/entitlements/pricing so nothing about persistence changes — the section model is additive.
 * Section-level comparison supports the plan builder's diff/preview; independent per-section version pointers are a
 * later refinement (ADR-0018 addendum-2 §G).
 */
export class PlanSections extends ValueObject<PlanSectionsProps> {
  static fromVersion(version: PlanVersion): PlanSections {
    const pricing = version.pricing;
    const credits = pricing.credits;
    const sections: Record<PlanSectionName, Record<string, string>> = {
      pricing: { basePriceMinor: String(pricing.basePriceMinor), currency: pricing.currency, billingCycle: pricing.billingCycle, trialDays: String(pricing.trialDays) },
      features: Object.fromEntries(version.featureEntitlements.map((f) => [f, "included"])),
      limits: Object.fromEntries(Object.entries(version.limits.values).map(([k, v]) => [k, String(v)])),
      usage: creditsFor("", credits),
      storage: creditsFor("storage", credits),
      automation: creditsFor("automation", credits),
      marketplace: creditsFor("marketplace", credits),
      ai: creditsFor("ai", credits),
      branding: {},
      support: {},
      sla: {},
    };
    return new PlanSections({ sections });
  }

  section(name: PlanSectionName): PlanSection {
    return { name, values: this.props.sections[name] };
  }

  get sections(): readonly PlanSection[] {
    return PLAN_SECTION_NAMES.map((name) => this.section(name));
  }

  /** Section-by-section diff against another projection. */
  diff(other: PlanSections): readonly SectionDiff[] {
    return PLAN_SECTION_NAMES.map((name) => {
      const a = this.props.sections[name];
      const b = other.props.sections[name];
      const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
      const added: string[] = [];
      const removed: string[] = [];
      const modified: string[] = [];
      for (const key of keys) {
        const inA = Object.prototype.hasOwnProperty.call(a, key);
        const inB = Object.prototype.hasOwnProperty.call(b, key);
        if (inA && !inB) removed.push(key);
        else if (!inA && inB) added.push(key);
        else if (a[key] !== b[key]) modified.push(key);
      }
      return { name, changed: added.length + removed.length + modified.length > 0, added, removed, modified };
    });
  }
}
