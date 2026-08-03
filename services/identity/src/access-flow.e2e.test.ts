import { describe, expect, it } from "vitest";
import type { Clock, IdGenerator } from "@platform/contracts";
import { InMemoryEventSerializer } from "@platform/domain-events/testing";
import { wireIdentity } from "./composition";

function sequentialIds(): IdGenerator {
  let counter = 0;
  return { generate: () => `id-${(counter += 1)}` };
}

const clock: Clock = { now: () => new Date("2026-07-12T00:00:00.000Z") };

function wire() {
  return wireIdentity({
    serializer: new InMemoryEventSerializer(),
    idGenerator: sequentialIds(),
    clock,
  });
}

async function newUser(app: ReturnType<typeof wire>, email = "ada@example.com"): Promise<string> {
  const res = await app.access.createUser({ email, name: "Ada" });
  expect(res.status).toBe(201);
  return (res.body as { userId: string }).userId;
}

async function newOrg(app: ReturnType<typeof wire>, slug = "acme"): Promise<string> {
  const res = await app.access.createOrganization({ name: "Acme", slug });
  expect(res.status).toBe(201);
  return (res.body as { organizationId: string }).organizationId;
}

describe("identity access (end to end)", () => {
  it("creates a user + org, adds a membership, changes its role, and publishes the events", async () => {
    const app = wire();
    const userId = await newUser(app);
    const organizationId = await newOrg(app);

    const membership = await app.access.addMembership({ userId, organizationId, role: "member" });
    expect(membership.status).toBe(201);
    const membershipId = (membership.body as { membershipId: string }).membershipId;

    expect((await app.access.changeMembershipRole({ membershipId, role: "admin" })).status).toBe(200);
    expect((await app.access.renameUser({ userId, name: "Ada L." })).status).toBe(200);
    expect((await app.access.deactivateUser({ userId, reason: "offboarded" })).status).toBe(200);

    expect(await app.drainOutbox()).toBe(6);
    expect(app.deliveredEventTypes).toEqual([
      "identity.user.created",
      "identity.organization.created",
      "identity.membership.created",
      "identity.membership.role_changed",
      "identity.user.updated",
      "identity.user.deactivated",
    ]);
  });

  it("rejects duplicate email, slug, and membership (409)", async () => {
    const app = wire();
    const userId = await newUser(app, "dupe@example.com");
    const organizationId = await newOrg(app, "dupe-co");

    expect((await app.access.createUser({ email: "dupe@example.com", name: "X" })).status).toBe(409);
    expect((await app.access.createOrganization({ name: "Y", slug: "dupe-co" })).status).toBe(409);

    expect((await app.access.addMembership({ userId, organizationId, role: "member" })).status).toBe(
      201,
    );
    expect((await app.access.addMembership({ userId, organizationId, role: "admin" })).status).toBe(
      409,
    );
  });

  it("validates input (422) and reports missing aggregates (404)", async () => {
    const app = wire();
    expect((await app.access.createUser({ email: "bad", name: "A" })).status).toBe(422);
    expect((await app.access.createOrganization({ name: "A", slug: "-bad" })).status).toBe(422);
    expect((await app.access.renameUser({ userId: "missing", name: "A" })).status).toBe(404);

    const userId = await newUser(app);
    expect(
      (await app.access.addMembership({ userId, organizationId: "missing", role: "member" })).status,
    ).toBe(404);
    expect(
      (await app.access.addMembership({ userId: "missing", organizationId: userId, role: "member" }))
        .status,
    ).toBe(404);
  });

  it("rejects a no-op role reassignment (409) and an invalid role (422)", async () => {
    const app = wire();
    const userId = await newUser(app);
    const organizationId = await newOrg(app);
    const created = await app.access.addMembership({ userId, organizationId, role: "member" });
    const membershipId = (created.body as { membershipId: string }).membershipId;

    expect((await app.access.changeMembershipRole({ membershipId, role: "member" })).status).toBe(
      409,
    );
    expect((await app.access.changeMembershipRole({ membershipId, role: "Bad Role" })).status).toBe(
      422,
    );
  });
});
