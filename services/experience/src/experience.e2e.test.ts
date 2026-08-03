import { describe, expect, it } from "vitest";
import type { Clock, IdGenerator } from "@platform/contracts";
import { InMemoryEventSerializer } from "@platform/domain-events/testing";
import { wireExperience } from "./composition";
import type { CanvasShape } from "./domain/value-objects/canvas";

function sequentialIds(): IdGenerator {
  let counter = 0;
  return { generate: () => `id-${(counter += 1)}` };
}
const clock: Clock = { now: () => new Date("2026-07-13T00:00:00.000Z") };
function wire() {
  return wireExperience({ serializer: new InMemoryEventSerializer(), idGenerator: sequentialIds(), clock });
}

const canvas: CanvasShape = {
  sections: [{ sectionKey: "hero", visible: true, locked: false, slots: [{ slotKey: "main", instances: [{ instanceId: "i1", componentRef: "hero", props: { headline: "Hi" }, contentRef: "block:welcome", visible: true, locked: false, responsive: {}, children: [] }] }] }],
  breakpoints: {},
};

describe("experience (end to end)", () => {
  it("creates, edits canvas, previews, publishes, rolls back — with canonical events", async () => {
    const app = wire();
    const created = await app.experience.createExperience({ key: "home", name: "Home", experienceType: "landing", themeRef: "theme:storefront", canvas });
    expect(created.status).toBe(201);
    expect((created.body as { instanceCount: number }).instanceCount).toBe(1);

    const edited: CanvasShape = { sections: [...canvas.sections, { sectionKey: "cta", visible: true, locked: false, slots: [] }], breakpoints: {} };
    await app.experience.editCanvas({ key: "home", canvas: edited, note: "add cta" });
    await app.experience.advanceExperience({ key: "home", to: "preview" });
    const published = await app.experience.advanceExperience({ key: "home", to: "published" });
    expect((published.body as { status: string; publishedVersion: number }).publishedVersion).toBe(2);

    const rolledBack = await app.experience.rollbackExperience({ key: "home", versionNumber: 1 });
    expect((rolledBack.body as { status: string }).status).toBe("draft");

    await app.drainOutbox();
    expect(app.deliveredEventTypes).toEqual(
      expect.arrayContaining(["experience.experience.created", "experience.experience.updated", "experience.experience.previewed", "experience.experience.published", "experience.experience.rolled_back"]),
    );
  });

  it("creates idempotently, 404s unknown, 422s a canvas with duplicate section keys", async () => {
    const app = wire();
    const first = await app.experience.createExperience({ key: "p", name: "P", experienceType: "landing" });
    const second = await app.experience.createExperience({ key: "p", name: "P", experienceType: "landing" });
    expect((first.body as { key: string }).key).toBe((second.body as { key: string }).key);
    expect((await app.experience.advanceExperience({ key: "missing", to: "published" })).status).toBe(404);
    const dup: CanvasShape = { sections: [...canvas.sections, ...canvas.sections], breakpoints: {} };
    expect((await app.experience.editCanvas({ key: "p", canvas: dup })).status).toBe(422);
  });
});
