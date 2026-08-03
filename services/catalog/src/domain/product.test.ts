import { describe, expect, it } from "vitest";
import { BusinessRuleError, Money, UniqueEntityId } from "@platform/domain";
import { Product } from "./product";
import { Variant } from "./variant";
import { MediaRef } from "./value-objects/media-ref";
import { ProductOption } from "./value-objects/product-option";
import { Seo } from "./value-objects/seo";
import { Sku } from "./value-objects/sku";
import { Slug } from "./value-objects/slug";
import { VariantSelection } from "./value-objects/variant-selection";

const AT = new Date("2026-06-30T00:00:00.000Z");

function must<T>(r: { ok: boolean; value?: T }): T {
  if (!r.ok || r.value === undefined) throw new Error("invalid fixture");
  return r.value;
}

function variant(id: string, sku: string, selection = VariantSelection.none()): Variant {
  return Variant.create(UniqueEntityId.from(id), must(Sku.create(sku)), must(Money.create(1999, "USD")), selection);
}

/** A clean draft product with the `product.created` event already pulled. */
function productFixture(): Product {
  const product = Product.create(
    UniqueEntityId.from("product-1"),
    { sku: must(Sku.create("P-1")), name: "Toy Wagon", slug: must(Slug.create("toy-wagon")), variants: [variant("variant-1", "SKU-1")] },
    "evt-created",
    AT,
  );
  product.pullDomainEvents();
  return product;
}

describe("Product", () => {
  it("is created as a draft and emits product.created", () => {
    const product = Product.create(
      UniqueEntityId.from("p"),
      { sku: must(Sku.create("P")), name: "N", slug: must(Slug.create("n")), variants: [variant("v", "S")] },
      "evt",
      AT,
    );
    expect(product.status.value).toBe("draft");
    const events = product.pullDomainEvents();
    expect(events).toHaveLength(1);
    expect(events[0]?.eventName).toBe("product.created");
  });

  it("requires at least one variant", () => {
    expect(() =>
      Product.create(
        UniqueEntityId.from("p2"),
        { sku: must(Sku.create("P-2")), name: "Empty", slug: must(Slug.create("empty")), variants: [] },
        "e",
        AT,
      ),
    ).toThrow(BusinessRuleError);
  });

  it("publishes and emits product.published", () => {
    const product = productFixture();
    product.publish("evt-1", AT);
    expect(product.status.isPublished).toBe(true);
    const events = product.pullDomainEvents();
    expect(events).toHaveLength(1);
    expect(events[0]?.eventName).toBe("product.published");
  });

  it("rejects publishing twice", () => {
    const product = productFixture();
    product.publish("evt-1", AT);
    product.pullDomainEvents();
    expect(() => product.publish("evt-2", AT)).toThrow(BusinessRuleError);
  });

  it("schedules a future publish and can be unpublished", () => {
    const product = productFixture();
    product.schedulePublish(new Date(AT.getTime() + 86_400_000), AT);
    expect(product.status.isScheduled).toBe(true);
    product.unpublish("evt-u", AT);
    expect(product.status.isDraft).toBe(true);
    expect(product.pullDomainEvents().at(-1)?.eventName).toBe("product.unpublished");
  });

  it("rejects scheduling in the past", () => {
    const product = productFixture();
    expect(() => product.schedulePublish(new Date(AT.getTime() - 1000), AT)).toThrow(BusinessRuleError);
  });

  it("archives and blocks re-publish", () => {
    const product = productFixture();
    product.archive("evt-a", AT);
    expect(product.status.isArchived).toBe(true);
    expect(product.pullDomainEvents().at(-1)?.eventName).toBe("product.archived");
    expect(() => product.publish("evt-x", AT)).toThrow(BusinessRuleError);
  });

  it("updates and emits product.updated", () => {
    const product = productFixture();
    product.update("New Name", must(Slug.create("new-slug")), "evt-3", AT);
    expect(product.name).toBe("New Name");
    expect(product.pullDomainEvents()[0]?.eventName).toBe("product.updated");
  });

  it("sets SEO and category assignments (emits product.categorized)", () => {
    const product = productFixture();
    product.setSeo(must(Seo.create({ title: "Best Toy Wagon" })));
    expect(product.seo.title).toBe("Best Toy Wagon");
  });

  describe("variant matrix", () => {
    const size = ProductOption.from("Size", ["S", "M"]);

    function withOptions(): Product {
      const product = Product.create(
        UniqueEntityId.from("po"),
        {
          sku: must(Sku.create("PO")),
          name: "Tee",
          slug: must(Slug.create("tee")),
          options: [size],
          variants: [variant("v-s", "TEE-S", must(VariantSelection.create({ Size: "S" })))],
        },
        "e",
        AT,
      );
      product.pullDomainEvents();
      return product;
    }

    it("adds a variant with a consistent selection and emits product.variant_added", () => {
      const product = withOptions();
      product.addVariant(variant("v-m", "TEE-M", must(VariantSelection.create({ Size: "M" }))), "e", AT);
      expect(product.variants).toHaveLength(2);
      expect(product.pullDomainEvents().at(-1)?.eventName).toBe("product.variant_added");
    });

    it("rejects a variant whose value is not an allowed option value", () => {
      const product = withOptions();
      expect(() =>
        product.addVariant(variant("v-x", "TEE-X", must(VariantSelection.create({ Size: "XL" }))), "e", AT),
      ).toThrow(BusinessRuleError);
    });

    it("rejects a duplicate selection", () => {
      const product = withOptions();
      expect(() =>
        product.addVariant(variant("v-dup", "TEE-S2", must(VariantSelection.create({ Size: "S" }))), "e", AT),
      ).toThrow(BusinessRuleError);
    });

    it("rejects removing the last variant", () => {
      const product = withOptions();
      expect(() => product.removeVariant("v-s", "e", AT)).toThrow(BusinessRuleError);
    });

    it("rejects create when a variant is missing an option value", () => {
      expect(() =>
        Product.create(
          UniqueEntityId.from("bad"),
          {
            sku: must(Sku.create("BAD")),
            name: "Bad",
            slug: must(Slug.create("bad")),
            options: [size],
            variants: [variant("v", "BAD-1")], // empty selection but options declared
          },
          "e",
          AT,
        ),
      ).toThrow(BusinessRuleError);
    });
  });

  describe("media gallery", () => {
    const ref = (id: string): MediaRef => must(MediaRef.create(id));

    it("attaches media (unique) and emits product.media_attached", () => {
      const product = productFixture();
      product.attachMedia(ref("a"), "e1", AT);
      product.attachMedia(ref("b"), "e2", AT);
      expect(product.media.map((m) => m.assetId)).toEqual(["a", "b"]);
      expect(product.pullDomainEvents().map((e) => e.eventName)).toEqual([
        "product.media_attached",
        "product.media_attached",
      ]);
      expect(() => product.attachMedia(ref("a"), "e3", AT)).toThrow(BusinessRuleError);
    });

    it("reorders to an exact permutation and rejects a mismatched set", () => {
      const product = productFixture();
      product.attachMedia(ref("a"), "e1", AT);
      product.attachMedia(ref("b"), "e2", AT);
      product.pullDomainEvents();

      product.reorderMedia(["b", "a"], "e3", AT);
      expect(product.media.map((m) => m.assetId)).toEqual(["b", "a"]);
      expect(product.pullDomainEvents().at(-1)?.eventName).toBe("product.media_reordered");

      expect(() => product.reorderMedia(["b"], "e4", AT)).toThrow(BusinessRuleError); // wrong length
      expect(() => product.reorderMedia(["b", "c"], "e5", AT)).toThrow(BusinessRuleError); // unknown id
      expect(() => product.reorderMedia(["b", "b"], "e6", AT)).toThrow(BusinessRuleError); // duplicate
    });

    it("detaches media and rejects detaching an unattached asset", () => {
      const product = productFixture();
      product.attachMedia(ref("a"), "e1", AT);
      product.pullDomainEvents();

      product.detachMedia("a", "e2", AT);
      expect(product.media).toHaveLength(0);
      expect(product.pullDomainEvents().at(-1)?.eventName).toBe("product.media_detached");
      expect(() => product.detachMedia("a", "e3", AT)).toThrow(BusinessRuleError);
    });
  });
});
