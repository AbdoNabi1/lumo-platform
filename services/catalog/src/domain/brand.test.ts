import { describe, expect, it } from "vitest";
import { UniqueEntityId } from "@platform/domain";
import { Brand } from "./brand";
import { Slug } from "./value-objects/slug";

const AT = new Date("2026-06-30T00:00:00.000Z");

function must<T>(r: { ok: boolean; value?: T }): T {
  if (!r.ok || r.value === undefined) throw new Error("invalid fixture");
  return r.value;
}

describe("Brand", () => {
  it("is created and emits brand.created", () => {
    const brand = Brand.create(
      UniqueEntityId.from("brand-1"),
      { name: "Acme", slug: must(Slug.create("acme")) },
      "evt",
      AT,
    );
    expect(brand.name).toBe("Acme");
    const events = brand.pullDomainEvents();
    expect(events).toHaveLength(1);
    expect(events[0]?.eventName).toBe("brand.created");
  });

  it("updates and emits brand.updated", () => {
    const brand = Brand.create(
      UniqueEntityId.from("brand-2"),
      { name: "Acme", slug: must(Slug.create("acme")) },
      "evt",
      AT,
    );
    brand.pullDomainEvents();
    brand.update("Acme Toys", must(Slug.create("acme-toys")), undefined, "evt-2", AT);
    expect(brand.name).toBe("Acme Toys");
    expect(brand.slug.value).toBe("acme-toys");
    const events = brand.pullDomainEvents();
    expect(events).toHaveLength(1);
    expect(events[0]?.eventName).toBe("brand.updated");
  });
});
