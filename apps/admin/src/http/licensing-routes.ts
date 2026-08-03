import { z } from "zod";
import { defineRoute, type RouteDefinition } from "@platform/http";
import type { WiredAdmin } from "../composition";

const pricing = z.object({ basePriceMinor: z.number().int().nonnegative(), currency: z.string().length(3), billingCycle: z.enum(["monthly", "annual"]).optional(), trialDays: z.number().int().nonnegative().optional(), credits: z.record(z.string(), z.number()).optional() });
const spec = z.object({ limits: z.record(z.string(), z.number()).optional(), featureEntitlements: z.array(z.string()).optional(), pricing });
const createPlanBody = z.object({ key: z.string().min(1), name: z.string().min(1), tier: z.enum(["free", "starter", "growth", "professional", "enterprise", "custom"]), spec });
const editDraftBody = z.object({ key: z.string().min(1), spec: z.object({ limits: z.record(z.string(), z.number()).optional(), featureEntitlements: z.array(z.string()).optional(), pricing: pricing.optional() }) });
const advancePlanBody = z.object({ key: z.string().min(1), to: z.enum(["publish", "schedule", "clone", "rollback", "archive"]), at: z.string().optional(), versionNumber: z.number().int().positive().optional() });
const compareBody = z.object({ key: z.string().min(1), a: z.number().int().positive(), b: z.number().int().positive() });
const startSubBody = z.object({ tenantRef: z.string().min(1), planKey: z.string().min(1), trial: z.boolean().optional() });
const advanceSubBody = z.object({ tenantRef: z.string().min(1), to: z.enum(["activate", "grace", "expire", "suspend", "resume", "cancel", "pause"]), reason: z.string().optional(), resumeAt: z.string().optional() });
const subPolicyBody = z.object({ tenantRef: z.string().min(1), renewalSchedule: z.string().nullable().optional(), gracePeriodDays: z.number().int().nonnegative().nullable().optional(), retryPolicy: z.string().nullable().optional() });
const renewalPreviewBody = z.object({ tenantRef: z.string().min(1) });
const capabilitySource = z.enum(["manual", "temporary", "trial", "beta", "enterprise", "sales", "support"]);
const setCapabilityBody = z.object({ tenantRef: z.string().min(1), featureKey: z.string().min(1), effect: z.enum(["enabled", "disabled"]), source: capabilitySource, expiresAt: z.string().optional(), reason: z.string().optional(), notes: z.string().optional() });
const revokeCapabilityBody = z.object({ tenantRef: z.string().min(1), featureKey: z.string().min(1), reason: z.string().optional() });
const changePlanBody = z.object({ tenantRef: z.string().min(1), toPlanKey: z.string().min(1), kind: z.enum(["upgrade", "downgrade"]) });
const setOverrideBody = z.object({ tenantRef: z.string().min(1), featureKey: z.string().min(1), level: z.enum(["platform", "merchant"]), effect: z.enum(["enabled", "disabled"]), expiresAt: z.string().optional(), note: z.string().optional() });
const clearOverrideBody = z.object({ tenantRef: z.string().min(1), featureKey: z.string().min(1), level: z.enum(["platform", "merchant"]) });
const checkBody = z.object({ tenantRef: z.string().min(1), featureKey: z.string().min(1), flagEnabled: z.boolean().optional() });
const counterBody = z.object({ key: z.string().min(1), action: z.enum(["reset", "set_limit"]), limit: z.number().nullable().optional() });
const invoiceBody = z.object({ number: z.string().min(1), tenantRef: z.string().min(1), subscriptionRef: z.string().min(1), currency: z.string().length(3), lines: z.array(z.object({ description: z.string(), amountMinor: z.number().int().nonnegative() })).min(1), dueAt: z.string().optional() });
const grantCreditBody = z.object({ key: z.string().min(1), tenantRef: z.string().min(1), resource: z.string().min(1), amount: z.number().positive(), reason: z.string().optional(), expiresAt: z.string().optional() });
const creditActionBody = z.object({ key: z.string().min(1), action: z.enum(["consume", "expire"]), amount: z.number().positive().optional() });

/** The v1 admin HTTP surface for Licensing & Plans (Sprint 5.5): versioned plans, subscriptions, entitlements, billing. */
export function licensingRoutes(admin: WiredAdmin): readonly RouteDefinition[] {
  return [
    defineRoute({ method: "POST", path: "/plans", version: 1, permission: "plans:manage", idempotent: true, summary: "Create a plan (draft v1)", schema: { body: createPlanBody }, handle: ({ body, context }) => admin.licensing.createPlan(context.principal, body) }),
    defineRoute({ method: "POST", path: "/plans/draft", version: 1, permission: "plans:manage", summary: "Edit a plan's draft", schema: { body: editDraftBody }, handle: ({ body, context }) => admin.licensing.editPlanDraft(context.principal, body) }),
    defineRoute({ method: "POST", path: "/plans/versions", version: 1, permission: "plans:manage", summary: "Advance a plan version (publish/schedule/clone/rollback/archive)", schema: { body: advancePlanBody }, handle: ({ body, context }) => admin.licensing.advancePlan(context.principal, body) }),
    defineRoute({ method: "POST", path: "/plans/compare", version: 1, permission: "plans:read", summary: "Compare two plan versions section-by-section", schema: { body: compareBody }, handle: ({ body, context }) => admin.licensing.comparePlanVersions(context.principal, body) }),
    defineRoute({ method: "POST", path: "/subscriptions", version: 1, permission: "billing:manage", idempotent: true, summary: "Start a subscription (pins the plan's published version)", schema: { body: startSubBody }, handle: ({ body, context }) => admin.licensing.startSubscription(context.principal, body) }),
    defineRoute({ method: "POST", path: "/subscriptions/transitions", version: 1, permission: "billing:manage", summary: "Advance a subscription", schema: { body: advanceSubBody }, handle: ({ body, context }) => admin.licensing.advanceSubscription(context.principal, body) }),
    defineRoute({ method: "POST", path: "/subscriptions/change-plan", version: 1, permission: "billing:manage", summary: "Upgrade/downgrade a subscription", schema: { body: changePlanBody }, handle: ({ body, context }) => admin.licensing.changePlan(context.principal, body) }),
    defineRoute({ method: "POST", path: "/feature-overrides", version: 1, permission: "features:override", summary: "Set a manual merchant/platform feature override", schema: { body: setOverrideBody }, handle: ({ body, context }) => admin.licensing.setFeatureOverride(context.principal, body) }),
    defineRoute({ method: "POST", path: "/feature-overrides/clear", version: 1, permission: "features:override", summary: "Clear a feature override", schema: { body: clearOverrideBody }, handle: ({ body, context }) => admin.licensing.clearFeatureOverride(context.principal, body) }),
    defineRoute({ method: "POST", path: "/merchant-capabilities", version: 1, permission: "features:override", summary: "Grant/update a merchant capability (operational override)", schema: { body: setCapabilityBody }, handle: ({ body, context }) => admin.licensing.setMerchantCapability(context.principal, body) }),
    defineRoute({ method: "POST", path: "/merchant-capabilities/revoke", version: 1, permission: "features:override", summary: "Revoke a merchant capability", schema: { body: revokeCapabilityBody }, handle: ({ body, context }) => admin.licensing.revokeMerchantCapability(context.principal, body) }),
    defineRoute({ method: "POST", path: "/subscriptions/policy", version: 1, permission: "billing:manage", summary: "Set a subscription's renewal/grace/retry policy", schema: { body: subPolicyBody }, handle: ({ body, context }) => admin.licensing.setSubscriptionPolicy(context.principal, body) }),
    defineRoute({ method: "POST", path: "/subscriptions/renewal-preview", version: 1, permission: "billing:read", summary: "Preview a subscription's next renewal", schema: { body: renewalPreviewBody }, handle: ({ body, context }) => admin.licensing.previewRenewal(context.principal, body) }),
    defineRoute({ method: "POST", path: "/entitlements/check", version: 1, permission: "features:read", summary: "Resolve a feature's availability (Platform>Merchant>Plan>Flag)", schema: { body: checkBody }, handle: ({ body, context }) => admin.licensing.checkEntitlement(context.principal, body) }),
    defineRoute({ method: "POST", path: "/usage-counters", version: 1, permission: "usage:manage", summary: "Reset a usage counter or set its limit", schema: { body: counterBody }, handle: ({ body, context }) => admin.licensing.updateUsageCounter(context.principal, body) }),
    defineRoute({ method: "POST", path: "/invoices", version: 1, permission: "billing:manage", idempotent: true, summary: "Issue + collect an invoice", schema: { body: invoiceBody }, handle: ({ body, context }) => admin.licensing.issueInvoice(context.principal, body) }),
    defineRoute({ method: "POST", path: "/credits", version: 1, permission: "billing:credits", idempotent: true, summary: "Grant a credit", schema: { body: grantCreditBody }, handle: ({ body, context }) => admin.licensing.grantCredit(context.principal, body) }),
    defineRoute({ method: "POST", path: "/credits/actions", version: 1, permission: "billing:credits", summary: "Consume/expire a credit", schema: { body: creditActionBody }, handle: ({ body, context }) => admin.licensing.updateCredit(context.principal, body) }),
  ] as readonly RouteDefinition[];
}
