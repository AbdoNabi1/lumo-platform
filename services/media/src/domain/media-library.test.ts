import { describe, expect, it } from "vitest";
import { BusinessRuleError, UniqueEntityId } from "@platform/domain";
import { Folder } from "./folder";
import { MediaAsset } from "./media-asset";
import { AssetVariant, UsageReference } from "./value-objects/library";

const AT = new Date("2026-07-13T00:00:00.000Z");

function asset(): MediaAsset {
  const a = MediaAsset.register(UniqueEntityId.from("a1"), { key: "hero.jpg", storageKey: "media/hero.jpg", assetType: "image", contentType: "image/jpeg" }, "e0", AT);
  a.pullDomainEvents();
  return a;
}

describe("Folder", () => {
  it("rejects being its own parent", () => {
    const f = Folder.create(UniqueEntityId.from("f1"), "banners", "Banners", null, "e0", AT);
    f.pullDomainEvents();
    expect(() => f.moveTo("banners", "e1", AT)).toThrow(BusinessRuleError);
  });
});

describe("MediaAsset", () => {
  it("registers, organizes, and adds a responsive variant", () => {
    const a = asset();
    a.moveToFolder("banners", "e1", AT);
    a.tag("homepage", "e2", AT);
    const v = AssetVariant.create("thumb", "media/hero@thumb.webp", "webp", 200, 200);
    if (!v.ok) throw new Error("fixture");
    a.addVariant(v.value, "e3", AT);
    expect(a.folderRef).toBe("banners");
    expect(a.tags).toContain("homepage");
    expect(a.variants).toHaveLength(1);
  });

  it("records usage idempotently and blocks archive while used", () => {
    const a = asset();
    const u = UsageReference.create("page", "home");
    if (!u.ok) throw new Error("fixture");
    a.recordUsage(u.value, "e1", AT);
    a.recordUsage(u.value, "e2", AT); // idempotent
    expect(a.usages).toHaveLength(1);
    expect(() => a.archive("e3", AT)).toThrow(BusinessRuleError);
    a.removeUsage(u.value, "e4", AT);
    a.archive("e5", AT);
    expect(a.status).toBe("archived");
  });
});
