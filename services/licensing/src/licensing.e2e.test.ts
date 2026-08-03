import { describe, expect, it } from "vitest";
import type { Clock, IdGenerator } from "@platform/contracts";
import { InMemoryEventSerializer } from "@platform/domain-events/testing";
import type { UsageRecord } from "@platform/usage";
import { wireLicensing } from "./composition";

function sequentialIds(): IdGenerator {
  let counter = 0;
  return { generate: () => `id-${(counter += 1)}` };
}
const clock: Clock = { now: () => new Date("2026-07-13T00:00:00.000Z") };
function wire() {
  return wireLicensing({ serializer: new InMemoryEventSerializer(), idGenerator: sequentialIds(), clock });
}

const starterSpec = { limits: { max_products: 100 }, featureEntitlements: ["ai"], pricing: { basePriceMinor: 2900, currency: "USD" } };

describe("licensing (end to end)", () => {
  it("versioned plans + immutable-pinned subscription + entitlement order + billing + usage", async () => {
    const app = wire();

    // plan v1 published, tenant subscribes (pins v1)
    await app.licensing.createPlan({ key: "starter", name: "Starter", tier: "starter", spec: starterSpec });
    await app.licensing.advancePlan({ key: "starter", to: "publish" });
    const sub = await app.licensing.startSubscription({ tenantRef: "t-1", planKey: "starter", trial: true });
    expect((sub.body as { planVersion: number }).planVersion).toBe(1);

    // clone → edit → publish v2 (adds crm). Existing subscriber stays on v1.
    await app.licensing.advancePlan({ key: "starter", to: "clone" });
    await app.licensing.editPlanDraft({ key: "starter", spec: { featureEntitlements: ["ai", "crm"] } });
    await app.licensing.advancePlan({ key: "starter", to: "publish" });
    const crmForV1 = await app.licensing.checkEntitlement({ tenantRef: "t-1", featureKey: "crm" });
    expect((crmForV1.body as { allowed: boolean }).allowed).toBe(false); // pinned to v1

    // merchant override enables crm anyway (Support action)
    await app.licensing.setFeatureOverride({ tenantRef: "t-1", featureKey: "crm", level: "merchant", effect: "enabled" });
    const crmOverridden = await app.licensing.checkEntitlement({ tenantRef: "t-1", featureKey: "crm" });
    expect(crmOverridden.body).toMatchObject({ allowed: true, source: "merchant_override" });

    // generic usage consumed → counter
    const usage: UsageRecord = { tenant: "t-1", resource: "ai_credits", amount: 5, unit: "credit", occurredAt: "2026-07-13T00:00:00.000Z", metadata: {} };
    const metered = await app.licensing.meterUsage(usage);
    expect((metered.body as { current: number }).current).toBe(5);

    // billing: issue invoice (collect via Payments stub, post to Finance stub) + grant/consume credit
    const invoice = await app.licensing.issueInvoice({ number: "INV-1", tenantRef: "t-1", subscriptionRef: "t-1", currency: "USD", lines: [{ description: "Starter monthly", amountMinor: 2900 }] });
    expect((invoice.body as { status: string; paymentRef?: string }).status).toBe("paid");
    await app.licensing.grantCredit({ key: "cr-1", tenantRef: "t-1", resource: "ai_credits", amount: 100, reason: "goodwill" });
    const consumed = await app.licensing.updateCredit({ key: "cr-1", action: "consume", amount: 40 });
    expect((consumed.body as { remaining: number }).remaining).toBe(60);

    await app.drainOutbox();
    expect(app.deliveredEventTypes).toEqual(
      expect.arrayContaining(["licensing.plan.created", "licensing.plan.version_published", "licensing.subscription.started", "licensing.feature_override.set", "licensing.usage_counter.recorded", "licensing.invoice.paid", "licensing.credit.granted"]),
    );
  });

  it("blocks subscribing to an unpublished plan, 404s unknown subscription, 422s a bad plan spec", async () => {
    const app = wire();
    await app.licensing.createPlan({ key: "draftplan", name: "Draft", tier: "starter", spec: starterSpec });
    expect((await app.licensing.startSubscription({ tenantRef: "t-9", planKey: "draftplan" })).status).toBe(409); // no published version
    expect((await app.licensing.advanceSubscription({ tenantRef: "missing", to: "activate" })).status).toBe(404);
    expect((await app.licensing.createPlan({ key: "bad", name: "Bad", tier: "starter", spec: { ...starterSpec, pricing: { basePriceMinor: -1, currency: "USD" } } })).status).toBe(422);
  });
});
