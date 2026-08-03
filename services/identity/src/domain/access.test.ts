import { UniqueEntityId } from "@platform/domain";
import { describe, expect, it } from "vitest";
import { Membership } from "./membership";
import { Organization } from "./organization";
import { User } from "./user";
import { Email } from "./value-objects/email";
import { OrganizationSlug } from "./value-objects/organization-slug";
import { RoleName } from "./value-objects/role-name";

const id = (v: string): UniqueEntityId => UniqueEntityId.from(v);
const NOW = new Date("2026-07-12T00:00:00.000Z");

function email(v = "Ada@Example.com"): Email {
  const r = Email.create(v);
  if (!r.ok) throw new Error("email fixture invalid");
  return r.value;
}

function slug(v = "acme-inc"): OrganizationSlug {
  const r = OrganizationSlug.create(v);
  if (!r.ok) throw new Error("slug fixture invalid");
  return r.value;
}

function role(v = "admin"): RoleName {
  const r = RoleName.create(v);
  if (!r.ok) throw new Error("role fixture invalid");
  return r.value;
}

describe("RoleName", () => {
  it("normalizes case and rejects malformed names", () => {
    const ok = RoleName.create("  Owner ");
    expect(ok.ok && ok.value.value).toBe("owner");
    expect(RoleName.create("1bad").ok).toBe(false);
    expect(RoleName.create("has space").ok).toBe(false);
  });
});

describe("OrganizationSlug", () => {
  it("accepts kebab and rejects invalid slugs", () => {
    expect(OrganizationSlug.create("acme-inc").ok).toBe(true);
    expect(OrganizationSlug.create("-lead").ok).toBe(false);
    expect(OrganizationSlug.create("UPPER").ok && OrganizationSlug.create("UPPER")).toBeTruthy();
    expect(OrganizationSlug.create("bad_slug").ok).toBe(false);
    expect(OrganizationSlug.create("a".repeat(64)).ok).toBe(false);
  });
});

describe("User", () => {
  it("creates active and raises identity.user.created with a tenant reference", () => {
    const r = User.create(id("u1"), email(), "Ada Lovelace", "tenant-1", "e1", NOW);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const user = r.value;
    expect(user.isActive).toBe(true);
    expect(user.tenantId).toBe("tenant-1");
    const events = user.pullDomainEvents();
    expect(events.map((e) => e.eventName)).toEqual(["identity.user.created"]);
  });

  it("rejects an empty name or tenant", () => {
    expect(User.create(id("u1"), email(), "   ", "tenant-1", "e1", NOW).ok).toBe(false);
    expect(User.create(id("u1"), email(), "Ada", "  ", "e1", NOW).ok).toBe(false);
  });

  it("renames and deactivates, and refuses to deactivate twice", () => {
    const r = User.create(id("u1"), email(), "Ada", "tenant-1", "e1", NOW);
    if (!r.ok) throw new Error("unreachable");
    const user = r.value;
    user.pullDomainEvents();

    expect(user.rename("Ada L.", "e2", NOW).ok).toBe(true);
    expect(user.name).toBe("Ada L.");
    expect(user.rename("   ", "e3", NOW).ok).toBe(false);

    expect(user.deactivate("offboarded", "e4", NOW).ok).toBe(true);
    expect(user.isActive).toBe(false);
    const second = user.deactivate("again", "e5", NOW);
    expect(second.ok).toBe(false);

    expect(user.pullDomainEvents().map((e) => e.eventName)).toEqual([
      "identity.user.updated",
      "identity.user.deactivated",
    ]);
  });

  it("reconstitutes without raising events and carries the version", () => {
    const user = User.reconstitute(id("u1"), email(), "Ada", "deactivated", "tenant-1", 7);
    expect(user.version).toBe(7);
    expect(user.isActive).toBe(false);
    expect(user.pullDomainEvents()).toHaveLength(0);
  });
});

describe("Organization", () => {
  it("creates active and raises identity.organization.created", () => {
    const r = Organization.create(id("o1"), "Acme Inc", slug(), "tenant-1", "e1", NOW);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.pullDomainEvents().map((e) => e.eventName)).toEqual([
      "identity.organization.created",
    ]);
  });

  it("archives once and refuses a second archive", () => {
    const r = Organization.create(id("o1"), "Acme", slug(), "tenant-1", "e1", NOW);
    if (!r.ok) throw new Error("unreachable");
    expect(r.value.archive().ok).toBe(true);
    expect(r.value.status).toBe("archived");
    expect(r.value.archive().ok).toBe(false);
  });
});

describe("Membership", () => {
  it("creates and raises identity.membership.created with a role reference", () => {
    const r = Membership.create(id("m1"), "u1", "o1", role("member"), "tenant-1", "e1", NOW);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const events = r.value.pullDomainEvents();
    expect(events.map((e) => e.eventName)).toEqual(["identity.membership.created"]);
  });

  it("rejects missing references", () => {
    expect(Membership.create(id("m1"), "", "o1", role(), "tenant-1", "e1", NOW).ok).toBe(false);
  });

  it("changes role and refuses a no-op reassignment", () => {
    const r = Membership.create(id("m1"), "u1", "o1", role("member"), "tenant-1", "e1", NOW);
    if (!r.ok) throw new Error("unreachable");
    const membership = r.value;
    membership.pullDomainEvents();

    expect(membership.changeRole(role("member"), "e2", NOW).ok).toBe(false);
    expect(membership.changeRole(role("admin"), "e3", NOW).ok).toBe(true);
    expect(membership.role.value).toBe("admin");
    expect(membership.pullDomainEvents().map((e) => e.eventName)).toEqual([
      "identity.membership.role_changed",
    ]);
  });
});
