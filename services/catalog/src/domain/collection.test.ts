import { describe, expect, it } from "vitest";
import { BusinessRuleError, ProductRef, UniqueEntityId } from "@platform/domain";
import { Collection } from "./collection";
import { PublishState } from "./value-objects/publish-state";
import { Slug } from "./value-objects/slug";

const AT = new Date("2026-07-22T00:00:00.000Z");

function must<T>(r: { ok: boolean; value?: T }): T {
  if (!r.ok || r.value === undefined) throw new Error("invalid fixture");
  return r.value;
}

function ref(id: string) {
  return must(ProductRef.create(id));
}

describe("Collection", () => {
  it("is created as a draft, empty collection and emits collection.created", () => {
    const collection = Collection.create(
      UniqueEntityId.from("col-1"),
      { name: "Summer Sale", slug: must(Slug.create("summer-sale")) },
      "evt",
      AT,
    );
    expect(collection.status.isDraft).toBe(true);
    expect(collection.products).toHaveLength(0);
    const events = collection.pullDomainEvents();
    expect(events).toHaveLength(1);
    expect(events[0]?.eventName).toBe("collection.created");
  });

  it("adds a product, rejects a duplicate add, then removes it", () => {
    const collection = Collection.create(
      UniqueEntityId.from("col-2"),
      { name: "Featured", slug: must(Slug.create("featured")) },
      "evt",
      AT,
    );
    collection.pullDomainEvents();

    collection.addProduct(ref("prod-1"), "evt-2", AT);
    expect(collection.products.map((p) => p.value)).toEqual(["prod-1"]);
    expect(() => collection.addProduct(ref("prod-1"), "evt-3", AT)).toThrow(BusinessRuleError);

    collection.removeProduct("prod-1", "evt-4", AT);
    expect(collection.products).toHaveLength(0);
    expect(() => collection.removeProduct("prod-1", "evt-5", AT)).toThrow(BusinessRuleError);
  });

  it("reorders products only when given an exact permutation", () => {
    const collection = Collection.create(
      UniqueEntityId.from("col-3"),
      { name: "Curated", slug: must(Slug.create("curated")) },
      "evt",
      AT,
    );
    collection.pullDomainEvents();
    collection.addProduct(ref("a"), "e1", AT);
    collection.addProduct(ref("b"), "e2", AT);
    collection.addProduct(ref("c"), "e3", AT);
    collection.pullDomainEvents();

    collection.reorderProducts(["c", "a", "b"], "e4", AT);
    expect(collection.products.map((p) => p.value)).toEqual(["c", "a", "b"]);

    expect(() => collection.reorderProducts(["a", "b"], "e5", AT)).toThrow(BusinessRuleError);
    expect(() => collection.reorderProducts(["a", "b", "z"], "e6", AT)).toThrow(BusinessRuleError);
  });

  it("publishes and unpublishes, rejecting redundant transitions", () => {
    const collection = Collection.create(
      UniqueEntityId.from("col-4"),
      { name: "Launch", slug: must(Slug.create("launch")) },
      "evt",
      AT,
    );
    collection.pullDomainEvents();

    collection.publish("e1", AT);
    expect(collection.status.isPublished).toBe(true);
    expect(() => collection.publish("e2", AT)).toThrow(BusinessRuleError);

    collection.unpublish("e3", AT);
    expect(collection.status.isDraft).toBe(true);
    expect(() => collection.unpublish("e4", AT)).toThrow(BusinessRuleError);
  });

  it("rebuilds via reconstitute with product order preserved", () => {
    const collection = Collection.reconstitute(
      UniqueEntityId.from("col-5"),
      "Rebuilt",
      must(Slug.create("rebuilt")),
      PublishState.published(),
      [ref("x"), ref("y")],
      3,
    );
    expect(collection.version).toBe(3);
    expect(collection.status.isPublished).toBe(true);
    expect(collection.products.map((p) => p.value)).toEqual(["x", "y"]);
  });
});
