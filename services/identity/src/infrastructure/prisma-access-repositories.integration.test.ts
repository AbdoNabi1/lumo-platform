import { describe, expect, it } from "vitest";
import type { Clock, IdGenerator } from "@platform/contracts";
import { createPrismaClient, PrismaOutboxStore, PrismaUnitOfWork } from "@platform/db";
import { UniqueEntityId } from "@platform/domain";
import { InMemoryEventSerializer } from "@platform/domain-events/testing";
import { OutboxWriter, rootEventContext } from "@platform/messaging";
import { ConcurrencyError } from "@platform/utils";
import { Membership } from "../domain/membership";
import { Organization } from "../domain/organization";
import { User } from "../domain/user";
import { Email } from "../domain/value-objects/email";
import { OrganizationSlug } from "../domain/value-objects/organization-slug";
import { RoleName } from "../domain/value-objects/role-name";
import { IdentityEventTranslator } from "./identity-event-translator";
import {
  PrismaMembershipRepository,
  PrismaOrganizationRepository,
  PrismaUserRepository,
} from "./prisma-access-repositories";

/**
 * Integration suite for the Identity access Prisma adapters (Sprint 4.1). Requires a real PostgreSQL
 * with the `20260712000000_identity_access_sprint41` migration applied:
 *
 *   DATABASE_URL_TEST=postgresql://lumo:lumo@localhost:5432/lumo_test pnpm --filter @platform/identity test
 *
 * HONESTLY GATED: without `DATABASE_URL_TEST` the suite is skipped — never faked. This host has no
 * database (PROJECT_STATE); first execution is the first Docker-capable session after the migration is
 * deployed. Client creation is lazy (inside `wire`, called within each `it`) so gating never connects.
 */
const databaseUrl = process.env["DATABASE_URL_TEST"];

function must<T>(r: { ok: boolean; value?: T }): T {
  if (!r.ok || r.value === undefined) throw new Error("test setup: invalid VO");
  return r.value;
}

describe.runIf(Boolean(databaseUrl))("Prisma identity access repositories (integration)", () => {
  const clock: Clock = { now: () => new Date("2026-07-12T00:00:00.000Z") };
  const ids: IdGenerator = { generate: () => crypto.randomUUID() };
  const tenantId = "tenant-itest";

  function wire() {
    const prisma = createPrismaClient({ url: databaseUrl, logQueries: false } as Parameters<
      typeof createPrismaClient
    >[0]);
    const outbox = new OutboxWriter({
      store: new PrismaOutboxStore(prisma),
      translator: new IdentityEventTranslator(),
      serializer: new InMemoryEventSerializer(),
      clock,
      producer: "identity",
    });
    const context = rootEventContext(ids, tenantId);
    const deps = { prisma, outbox, context, tenantId };
    return {
      prisma,
      users: new PrismaUserRepository(deps),
      organizations: new PrismaOrganizationRepository(deps),
      memberships: new PrismaMembershipRepository(deps),
      unitOfWork: new PrismaUnitOfWork(prisma),
    };
  }

  it("persists a user and reads it back by id and email", async () => {
    const h = wire();
    const email = must(Email.create(`ada-${crypto.randomUUID().slice(0, 8)}@example.com`));
    const user = must(
      User.create(UniqueEntityId.from(crypto.randomUUID()), email, "Ada", tenantId, ids.generate(), clock.now()),
    );
    await h.unitOfWork.run(async (tx) => h.users.save(user, tx));

    const byId = await h.users.findById(user.id.toString());
    expect(byId?.email.value).toBe(email.value);
    const byEmail = await h.users.findByEmail(email.value);
    expect(byEmail?.id.toString()).toBe(user.id.toString());
  });

  it("enforces optimistic locking on a stale user update", async () => {
    const h = wire();
    const email = must(Email.create(`lock-${crypto.randomUUID().slice(0, 8)}@example.com`));
    const user = must(
      User.create(UniqueEntityId.from(crypto.randomUUID()), email, "Ada", tenantId, ids.generate(), clock.now()),
    );
    await h.unitOfWork.run(async (tx) => h.users.save(user, tx));

    const loaded = await h.users.findById(user.id.toString());
    if (loaded === null) throw new Error("expected user");
    expect(loaded.rename("Ada L.", ids.generate(), clock.now()).ok).toBe(true);
    await h.unitOfWork.run(async (tx) => h.users.save(loaded, tx));

    // `user` still carries the create-time version → the concurrent update must be rejected.
    expect(user.rename("Stale", ids.generate(), clock.now()).ok).toBe(true);
    await expect(h.unitOfWork.run(async (tx) => h.users.save(user, tx))).rejects.toBeInstanceOf(
      ConcurrencyError,
    );
  });

  it("persists an organization + a membership and reads the edge back", async () => {
    const h = wire();
    const slug = must(OrganizationSlug.create(`acme-${crypto.randomUUID().slice(0, 8)}`));
    const org = must(
      Organization.create(UniqueEntityId.from(crypto.randomUUID()), "Acme", slug, tenantId, ids.generate(), clock.now()),
    );
    await h.unitOfWork.run(async (tx) => h.organizations.save(org, tx));
    expect((await h.organizations.findBySlug(slug.value))?.id.toString()).toBe(org.id.toString());

    const userId = crypto.randomUUID();
    const membership = must(
      Membership.create(
        UniqueEntityId.from(crypto.randomUUID()),
        userId,
        org.id.toString(),
        must(RoleName.create("member")),
        tenantId,
        ids.generate(),
        clock.now(),
      ),
    );
    await h.unitOfWork.run(async (tx) => h.memberships.save(membership, tx));

    const edge = await h.memberships.findByUserAndOrganization(userId, org.id.toString());
    expect(edge?.role.value).toBe("member");
  });
});
