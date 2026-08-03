import { describe, expect, it } from "vitest";
import { BusinessRuleError, UniqueEntityId } from "@platform/domain";
import { ContentBlock } from "./content-block";
import { BlockBody } from "./value-objects/block-body";

const AT = new Date("2026-07-13T00:00:00.000Z");

function body(kind: Parameters<typeof BlockBody.create>[0], value: string): BlockBody {
  const b = BlockBody.create(kind, { value });
  if (!b.ok) throw new Error("fixture");
  return b.value;
}

function block(): ContentBlock {
  const b = ContentBlock.create(UniqueEntityId.from("b1"), { key: "hero-copy", title: "Hero", body: body("richtext", "v1") }, "e0", AT);
  b.pullDomainEvents();
  return b;
}

describe("BlockBody", () => {
  it("rejects an unknown kind", () => {
    expect(BlockBody.create("nope" as never).ok).toBe(false);
  });
});

describe("ContentBlock", () => {
  it("is created draft at version 1 with a source extension point", () => {
    const b = block();
    expect(b.status.value).toBe("draft");
    expect(b.currentVersionNumber).toBe(1);
    expect(b.publishedVersion).toBeNull();
    expect(b.source).toBe("manual");
  });

  it("edits append a new version snapshot", () => {
    const b = block();
    b.edit("Hero 2", body("richtext", "v2"), "author", "e1", AT);
    expect(b.currentVersionNumber).toBe(2);
    expect(b.versions[1]?.title).toBe("Hero 2");
  });

  it("publishes idempotently — re-publishing the same version is a replay-safe no-op", () => {
    const b = block();
    b.publish("e1", AT);
    expect(b.status.value).toBe("published");
    expect(b.publishedVersion).toBe(1);
    b.pullDomainEvents();
    b.publish("e2", AT);
    expect(b.pullDomainEvents()).toHaveLength(0);
  });

  it("localizes by reference (never duplicates translations)", () => {
    const b = block();
    b.localize("en-US", "e1", AT);
    expect(b.localeRef).toBe("en-US");
  });

  it("rolls back to an earlier version, restoring its content as a new version", () => {
    const b = block();
    b.edit("Hero 2", body("richtext", "v2"), "author", "e1", AT);
    b.rollback(1, "author", "e2", AT);
    expect(b.title).toBe("Hero");
    expect(b.status.value).toBe("draft");
    expect(b.currentVersionNumber).toBe(3);
    expect(() => b.rollback(99, "author", "e3", AT)).toThrow(BusinessRuleError);
  });

  it("schedules a future publish", () => {
    const b = block();
    b.schedule(new Date("2026-08-01T00:00:00.000Z"), "e1", AT);
    expect(b.scheduledAt?.toISOString()).toBe("2026-08-01T00:00:00.000Z");
  });
});
