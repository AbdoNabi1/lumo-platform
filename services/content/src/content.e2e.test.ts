import { describe, expect, it } from "vitest";
import type { Clock, IdGenerator } from "@platform/contracts";
import { InMemoryEventSerializer } from "@platform/domain-events/testing";
import { wireContent } from "./composition";

function sequentialIds(): IdGenerator {
  let counter = 0;
  return { generate: () => `id-${(counter += 1)}` };
}
const clock: Clock = { now: () => new Date("2026-07-13T00:00:00.000Z") };
function wire() {
  return wireContent({ serializer: new InMemoryEventSerializer(), idGenerator: sequentialIds(), clock });
}

describe("content (end to end)", () => {
  it("creates + edits + publishes + localizes + rolls back a block — with canonical events", async () => {
    const app = wire();
    const created = await app.content.createContentBlock({ key: "hero", kind: "richtext", title: "Hero", data: { html: "v1" } });
    expect(created.status).toBe(201);
    expect((created.body as { version: number }).version).toBe(1);

    await app.content.editContentBlock({ key: "hero", kind: "richtext", title: "Hero 2", data: { html: "v2" } });
    await app.content.localizeContentBlock({ key: "hero", localeRef: "en-US" });
    const published = await app.content.advanceContentBlock({ key: "hero", to: "published" });
    expect((published.body as { status: string; publishedVersion: number }).publishedVersion).toBe(2);

    const rolledBack = await app.content.rollbackContentBlock({ key: "hero", versionNumber: 1 });
    expect((rolledBack.body as { status: string }).status).toBe("draft");

    await app.drainOutbox();
    expect(app.deliveredEventTypes).toEqual(
      expect.arrayContaining(["content.content_block.created", "content.content_block.localized", "content.content_block.published", "content.content_block.rolled_back"]),
    );
  });

  it("creates idempotently, 404s unknown, 422s unknown kind", async () => {
    const app = wire();
    const first = await app.content.createContentBlock({ key: "b", kind: "heading", title: "B" });
    const second = await app.content.createContentBlock({ key: "b", kind: "heading", title: "B" });
    expect((first.body as { key: string }).key).toBe((second.body as { key: string }).key);
    expect((await app.content.advanceContentBlock({ key: "missing", to: "published" })).status).toBe(404);
    expect((await app.content.createContentBlock({ key: "x", kind: "nope" as never, title: "X" })).status).toBe(422);
  });
});
