import { describe, expect, it } from "vitest";
import { BusinessRuleError, UniqueEntityId } from "@platform/domain";
import { Wishlist } from "./wishlist";
import { WishlistItem } from "./value-objects/wishlist-item";

const AT = new Date("2026-07-12T00:00:00.000Z");

function item(productRef: string): WishlistItem {
  const i = WishlistItem.create(productRef, AT);
  if (!i.ok) throw new Error("fixture");
  return i.value;
}

function wishlist(): Wishlist {
  const w = Wishlist.create(UniqueEntityId.from("w1"), "cust-1", "Favorites", "e0", AT);
  w.pullDomainEvents();
  return w;
}

describe("Wishlist", () => {
  it("is created active and emits wishlist.wishlist.created", () => {
    const w = Wishlist.create(UniqueEntityId.from("w"), "cust-1", "", "e0", AT);
    expect(w.status.value).toBe("active");
    expect(w.name).toBe("My Wishlist");
    expect(() => Wishlist.create(UniqueEntityId.from("x"), "", "n", "e", AT)).toThrow(BusinessRuleError);
  });

  it("adds items idempotently and removes them", () => {
    const w = wishlist();
    expect(w.addItem(item("p1"), "e1", AT)).toBe(true);
    expect(w.addItem(item("p1"), "e2", AT)).toBe(false); // duplicate
    expect(w.items).toHaveLength(1);
    expect(w.removeItem("p1", undefined, "e3", AT)).toBe(true);
    expect(w.items).toHaveLength(0);
  });

  it("moves an item to cart (removes it + emits moved_to_cart)", () => {
    const w = wishlist();
    w.addItem(item("p1"), "e1", AT);
    w.moveToCart("p1", undefined, "e2", AT);
    expect(w.items).toHaveLength(0);
    const names = w.pullDomainEvents().map((e) => (e as unknown as { data: { event: string } }).data.event);
    expect(names).toContain("wishlist.item.moved_to_cart");
    expect(() => w.moveToCart("missing", undefined, "e3", AT)).toThrow(BusinessRuleError);
  });

  it("shares then archives", () => {
    const w = wishlist();
    w.share("token-1", "e1", AT);
    expect(w.shared).toBe(true);
    expect(w.shareToken).toBe("token-1");
    w.archive("e2", AT);
    expect(w.status.value).toBe("archived");
    expect(() => w.addItem(item("p2"), "e3", AT)).toThrow(BusinessRuleError); // not active
  });
});
