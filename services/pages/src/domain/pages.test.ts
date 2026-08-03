import { describe, expect, it } from "vitest";
import { BusinessRuleError, UniqueEntityId } from "@platform/domain";
import { Page } from "./page";
import { Template } from "./template";
import { RoutePath } from "./value-objects/route-path";

const AT = new Date("2026-07-13T00:00:00.000Z");

function path(v: string): RoutePath {
  const p = RoutePath.create(v);
  if (!p.ok) throw new Error("fixture");
  return p.value;
}

describe("RoutePath", () => {
  it("requires a leading slash and detects dynamic segments", () => {
    expect(RoutePath.create("no-slash").ok).toBe(false);
    expect(path("/blog/:slug").isDynamic).toBe(true);
    expect(path("/about").isDynamic).toBe(false);
  });
});

describe("Page", () => {
  it("requires an experience before publishing; publish is idempotent", () => {
    const p = Page.create(UniqueEntityId.from("p1"), { key: "home", path: path("/"), kind: "landing" }, "e0", AT);
    p.pullDomainEvents();
    expect(() => p.publish("e1", AT)).toThrow(BusinessRuleError);
    p.configure({ experienceRef: "exp:home" }, "e2", AT);
    p.publish("e3", AT);
    expect(p.status).toBe("published");
    p.pullDomainEvents();
    p.publish("e4", AT); // idempotent
    expect(p.pullDomainEvents()).toHaveLength(0);
  });

  it("configuring a published page unpublishes it", () => {
    const p = Page.create(UniqueEntityId.from("p2"), { key: "x", path: path("/x"), kind: "static", experienceRef: "exp:x" }, "e0", AT);
    p.pullDomainEvents();
    p.publish("e1", AT);
    p.configure({ seoRef: "seo:x" }, "e2", AT);
    expect(p.status).toBe("draft");
    expect(p.seoRef).toBe("seo:x");
  });
});

describe("Template", () => {
  it("needs a base experience before publishing", () => {
    const t = Template.create(UniqueEntityId.from("t1"), { key: "blog", name: "Blog", kind: "blog" }, "e0", AT);
    t.pullDomainEvents();
    expect(() => t.publish("e1", AT)).toThrow(BusinessRuleError);
  });
});
