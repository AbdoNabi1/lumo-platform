import { describe, expect, it } from "vitest";
import type { Clock, IdGenerator } from "@platform/contracts";
import { InMemoryEventSerializer } from "@platform/domain-events/testing";
import { wireSearch } from "./composition";

function sequentialIds(): IdGenerator {
  let counter = 0;
  return { generate: () => `id-${(counter += 1)}` };
}
const clock: Clock = { now: () => new Date("2026-07-13T00:00:00.000Z") };
function wire() {
  return wireSearch({ serializer: new InMemoryEventSerializer(), idGenerator: sequentialIds(), clock });
}

describe("search (end to end)", () => {
  it("creates an index, indexes snapshots, adds synonyms/suggestions, logs queries — with canonical events", async () => {
    const app = wire();
    const created = await app.search.create({ indexKey: "products", facetFields: ["brand"] });
    expect(created.status).toBe(201);

    await app.search.indexDocument({ indexKey: "products", productRef: "p1", title: "Red Shoes", tokens: ["red", "shoes"], facets: { brand: "acme" } });
    const reindex = await app.search.indexDocument({ indexKey: "products", productRef: "p1", title: "Red Shoes v2" });
    expect((reindex.body as { documentCount: number }).documentCount).toBe(1); // idempotent upsert, no double count

    await app.search.synonym({ indexKey: "products", term: "sneakers", synonyms: ["shoes", "trainers"] });
    await app.search.suggestion({ indexKey: "products", term: "shoes", weight: 5 });
    await app.search.query({ indexKey: "products", query: "red shoes", resultCount: 1 });

    await app.drainOutbox();
    expect(app.deliveredEventTypes).toEqual(
      expect.arrayContaining(["search.index.created", "search.document.indexed", "search.synonyms.updated", "search.suggestion.upserted", "search.query.logged"]),
    );
  });

  it("removes a document and decrements the count", async () => {
    const app = wire();
    await app.search.create({ indexKey: "products" });
    await app.search.indexDocument({ indexKey: "products", productRef: "p1", title: "Thing" });
    const removed = await app.search.removeDocument({ indexKey: "products", productRef: "p1" });
    expect((removed.body as { documentCount: number }).documentCount).toBe(0);
  });

  it("creates idempotently and 404s an unknown index", async () => {
    const app = wire();
    const first = await app.search.create({ indexKey: "products" });
    const second = await app.search.create({ indexKey: "products" });
    expect((first.body as { indexId: string }).indexId).toBe((second.body as { indexId: string }).indexId);
    expect((await app.search.indexDocument({ indexKey: "missing", productRef: "p1", title: "x" })).status).toBe(404);
  });
});
