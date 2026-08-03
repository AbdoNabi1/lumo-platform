import { describe, expect, it } from "vitest";
import { BusinessRuleError, UniqueEntityId } from "@platform/domain";
import { Tenant } from "./tenant";
import { TenantSlug } from "./value-objects/tenant-slug";
import { Workspace } from "./workspace";

const AT = new Date("2026-07-13T00:00:00.000Z");

function slug(v: string): TenantSlug {
  const s = TenantSlug.create(v);
  if (!s.ok) throw new Error("fixture");
  return s.value;
}

function tenant(): Tenant {
  const t = Tenant.register(UniqueEntityId.from("t1"), slug("acme-store"), "Acme", "pooled", "e0", AT);
  t.pullDomainEvents();
  return t;
}

describe("TenantSlug", () => {
  it("validates handle format", () => {
    expect(TenantSlug.create("acme-store").ok).toBe(true);
    expect(TenantSlug.create("A").ok).toBe(false);
    expect(TenantSlug.create("bad slug").ok).toBe(false);
  });
});

describe("Tenant", () => {
  it("registers active and follows the lifecycle transition table", () => {
    const t = tenant();
    expect(t.status).toBe("active");
    t.suspend("e1", AT);
    expect(t.status).toBe("suspended");
    t.activate("e2", AT);
    expect(t.status).toBe("active");
    t.cancel("e3", AT);
    expect(() => t.activate("e4", AT)).toThrow(BusinessRuleError); // terminal
  });

  it("rebrands and links a subscription", () => {
    const t = tenant();
    t.rebrand({ primaryColor: "#5b53e0", logoRef: "media:logo" }, "e1", AT);
    expect(t.branding.primaryColor).toBe("#5b53e0");
    t.linkSubscription("sub-123", "e2", AT);
    expect(t.subscriptionRef).toBe("sub-123");
  });
});

describe("Workspace", () => {
  it("creates active and archives", () => {
    const w = Workspace.create(UniqueEntityId.from("w1"), { key: "acme-prod", tenantRef: "t1", name: "Production", env: "production" }, "e0", AT);
    w.pullDomainEvents();
    expect(w.status).toBe("active");
    w.archive("e1", AT);
    expect(() => w.archive("e2", AT)).toThrow(BusinessRuleError);
  });

  it("configures white-label settings with patch semantics", () => {
    const w = Workspace.create(UniqueEntityId.from("w2"), { key: "acme-prod", tenantRef: "t1", name: "Production", env: "production" }, "e0", AT);
    w.pullDomainEvents();
    w.configure({ themeRef: "theme:storefront", currency: "USD", markets: ["US", "CA"] }, "e1", AT);
    w.configure({ domain: "shop.acme.com" }, "e2", AT); // patch keeps prior fields
    expect(w.config.themeRef).toBe("theme:storefront");
    expect(w.config.currency).toBe("USD");
    expect(w.config.domain).toBe("shop.acme.com");
    expect(w.config.markets).toEqual(["US", "CA"]);
  });
});
