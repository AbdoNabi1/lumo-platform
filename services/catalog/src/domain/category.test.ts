import { describe, expect, it } from "vitest";
import { BusinessRuleError, UniqueEntityId } from "@platform/domain";
import { Category } from "./category";
import { CategoryRef } from "./value-objects/category-ref";
import { Slug } from "./value-objects/slug";

const AT = new Date("2026-06-30T00:00:00.000Z");

function must<T>(r: { ok: boolean; value?: T }): T {
  if (!r.ok || r.value === undefined) throw new Error("invalid fixture");
  return r.value;
}

describe("Category", () => {
  it("is created as a root and emits category.created with null parent", () => {
    const category = Category.create(
      UniqueEntityId.from("cat-1"),
      { name: "Toys", slug: must(Slug.create("toys")) },
      "evt",
      AT,
    );
    expect(category.parent).toBeUndefined();
    const events = category.pullDomainEvents();
    expect(events).toHaveLength(1);
    expect(events[0]?.eventName).toBe("category.created");
  });

  it("is created under a parent", () => {
    const category = Category.create(
      UniqueEntityId.from("cat-2"),
      { name: "Wagons", slug: must(Slug.create("wagons")), parent: must(CategoryRef.create("cat-1")) },
      "evt",
      AT,
    );
    expect(category.parent?.value).toBe("cat-1");
  });

  it("moves to a new parent and emits category.moved", () => {
    const category = Category.create(
      UniqueEntityId.from("cat-3"),
      { name: "Blocks", slug: must(Slug.create("blocks")) },
      "evt",
      AT,
    );
    category.pullDomainEvents();
    category.moveTo(must(CategoryRef.create("cat-1")), "evt-2", AT);
    expect(category.parent?.value).toBe("cat-1");
    const events = category.pullDomainEvents();
    expect(events).toHaveLength(1);
    expect(events[0]?.eventName).toBe("category.moved");
  });

  it("rejects being created as its own parent", () => {
    expect(() =>
      Category.create(
        UniqueEntityId.from("cat-4"),
        { name: "Self", slug: must(Slug.create("self")), parent: must(CategoryRef.create("cat-4")) },
        "evt",
        AT,
      ),
    ).toThrow(BusinessRuleError);
  });

  it("rejects moving under itself", () => {
    const category = Category.create(
      UniqueEntityId.from("cat-5"),
      { name: "Loop", slug: must(Slug.create("loop")) },
      "evt",
      AT,
    );
    category.pullDomainEvents();
    expect(() => category.moveTo(must(CategoryRef.create("cat-5")), "evt-2", AT)).toThrow(BusinessRuleError);
  });
});
