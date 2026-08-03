import { describe, expect, it } from "vitest";
import { BusinessRuleError, UniqueEntityId } from "@platform/domain";
import { Redirect } from "./redirect";
import { SeoProfile } from "./seo-profile";
import { RobotsDirective } from "./value-objects/seo";

const AT = new Date("2026-07-13T00:00:00.000Z");

describe("RobotsDirective", () => {
  it("renders the robots meta content", () => {
    expect(RobotsDirective.create(true, true).content).toBe("index,follow");
    expect(RobotsDirective.create(false, false).content).toBe("noindex,nofollow");
  });
});

describe("SeoProfile", () => {
  it("defaults to index,follow and needs a title to publish", () => {
    const p = SeoProfile.create(UniqueEntityId.from("p1"), "page:home", "", "desc", "e0", AT);
    p.pullDomainEvents();
    expect(p.robots.content).toBe("index,follow");
    expect(() => p.publish("e1", AT)).toThrow(BusinessRuleError);
    p.setMeta("Home", "desc", "e2", AT);
    p.publish("e3", AT);
    expect(p.status).toBe("published");
  });
});

describe("Redirect", () => {
  it("rejects self-referential redirects and maps kind to status code", () => {
    expect(() => Redirect.create(UniqueEntityId.from("r1"), "/a", "/a", "permanent", "e0", AT)).toThrow(BusinessRuleError);
    const r = Redirect.create(UniqueEntityId.from("r2"), "/old", "/new", "permanent", "e0", AT);
    expect(r.statusCode).toBe(301);
    r.retarget("/newer", "temporary", "e1", AT);
    expect(r.statusCode).toBe(302);
  });
});
