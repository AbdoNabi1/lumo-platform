import { describe, expect, it } from "vitest";
import type { Clock, IdGenerator } from "@platform/contracts";
import { InMemoryEventSerializer } from "@platform/domain-events/testing";
import { wireTenancy } from "./composition";

function sequentialIds(): IdGenerator {
  let counter = 0;
  return { generate: () => `id-${(counter += 1)}` };
}
const clock: Clock = { now: () => new Date("2026-07-13T00:00:00.000Z") };
function wire() {
  return wireTenancy({ serializer: new InMemoryEventSerializer(), idGenerator: sequentialIds(), clock });
}

describe("tenancy (end to end)", () => {
  it("registers a tenant, workspace, suspend/activate, rebrand, link subscription — with canonical events", async () => {
    const app = wire();
    const registered = await app.tenancy.registerTenant({ slug: "acme-store", name: "Acme" });
    expect(registered.status).toBe(201);
    const tenantId = (registered.body as { id: string }).id;

    const ws = await app.tenancy.createWorkspace({ key: "acme-prod", tenantRef: tenantId, name: "Production", env: "production" });
    expect(ws.status).toBe(201);

    await app.tenancy.advanceTenant({ slug: "acme-store", to: "suspended" });
    await app.tenancy.advanceTenant({ slug: "acme-store", to: "active" });
    await app.tenancy.rebrandTenant({ slug: "acme-store", branding: { primaryColor: "#5b53e0" } });
    await app.tenancy.linkSubscription({ slug: "acme-store", subscriptionRef: "sub-1" });

    await app.drainOutbox();
    expect(app.deliveredEventTypes).toEqual(
      expect.arrayContaining(["tenancy.tenant.created", "tenancy.workspace.created", "tenancy.tenant.suspended", "tenancy.tenant.activated", "tenancy.tenant.rebranded", "tenancy.tenant.subscription_linked"]),
    );
  });

  it("registers idempotently, 404s unknown, 422s a bad slug, 404s workspace on unknown tenant", async () => {
    const app = wire();
    const first = await app.tenancy.registerTenant({ slug: "shop", name: "Shop" });
    const second = await app.tenancy.registerTenant({ slug: "shop", name: "Shop" });
    expect((first.body as { slug: string }).slug).toBe((second.body as { slug: string }).slug);
    expect((await app.tenancy.registerTenant({ slug: "X", name: "X" })).status).toBe(422);
    expect((await app.tenancy.advanceTenant({ slug: "missing", to: "suspended" })).status).toBe(404);
    expect((await app.tenancy.createWorkspace({ key: "w", tenantRef: "nope", name: "W" })).status).toBe(404);
  });
});
