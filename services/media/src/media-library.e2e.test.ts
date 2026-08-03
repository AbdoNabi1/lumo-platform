import { describe, expect, it } from "vitest";
import type { Clock, IdGenerator } from "@platform/contracts";
import { InMemoryEventSerializer } from "@platform/domain-events/testing";
import { wireMediaLibrary } from "./media-library.composition";
import { InMemoryObjectStorage } from "./infrastructure/object-storage-adapters";

function sequentialIds(): IdGenerator {
  let counter = 0;
  return { generate: () => `id-${(counter += 1)}` };
}
const clock: Clock = { now: () => new Date("2026-07-13T00:00:00.000Z") };

describe("media library (end to end)", () => {
  it("creates a folder, registers a stored asset, organizes + variants + usage — with canonical events", async () => {
    const storage = new InMemoryObjectStorage(["media/hero.jpg", "media/hero@thumb.webp"]);
    const app = wireMediaLibrary({ serializer: new InMemoryEventSerializer(), idGenerator: sequentialIds(), clock, storage });

    expect((await app.library.createFolder({ key: "banners", name: "Banners" })).status).toBe(201);
    const registered = await app.library.registerMediaAsset({ key: "hero", storageKey: "media/hero.jpg", assetType: "image", contentType: "image/jpeg" });
    expect(registered.status).toBe(201);

    await app.library.organizeAsset({ key: "hero", moveToFolder: "banners", addTags: ["homepage"], markReady: true });
    await app.library.addVariant({ key: "hero", name: "thumb", storageKey: "media/hero@thumb.webp", format: "webp", width: 200, height: 200, preset: { name: "thumb", format: "webp", width: 200, height: 200, quality: 80 } });
    await app.library.recordUsage({ key: "hero", refType: "page", ref: "home" });

    await app.drainOutbox();
    expect(app.deliveredEventTypes).toEqual(
      expect.arrayContaining(["media.folder.created", "media.media_asset.registered", "media.media_asset.moved", "media.media_asset.updated", "media.media_asset.usage_recorded"]),
    );
  });

  it("refuses to register an asset that is not in storage (never stores files)", async () => {
    const app = wireMediaLibrary({ serializer: new InMemoryEventSerializer(), idGenerator: sequentialIds(), clock, storage: new InMemoryObjectStorage() });
    expect((await app.library.registerMediaAsset({ key: "ghost", storageKey: "media/ghost.jpg", assetType: "image", contentType: "image/jpeg" })).status).toBe(409);
  });
});
