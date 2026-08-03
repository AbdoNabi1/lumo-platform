import { describe, expect, it } from "vitest";
import type { IdGenerator } from "@platform/contracts";
import { ProductRef, UniqueEntityId } from "@platform/domain";
import { InMemoryEventSerializer } from "@platform/domain-events/testing";
import { InMemoryOutboxStore, OutboxWriter, rootEventContext } from "@platform/messaging";
import { InventoryItem } from "../domain/inventory-item";
import { WarehouseId } from "../domain/value-objects/warehouse-id";
import { InventoryEventTranslator } from "./inventory-event-translator";
import { InMemoryInventoryItemRepository } from "./in-memory-inventory-item-repository";

function sequentialIds(): IdGenerator {
  let counter = 0;
  return { generate: () => `id-${(counter += 1)}` };
}

function must<T>(r: { ok: boolean; value?: T }): T {
  if (!r.ok || r.value === undefined) throw new Error("invalid fixture");
  return r.value;
}

describe("InventoryItemRepository.list (Sprint 7.0 gap-only enrichment)", () => {
  it("paginates via cursor, ordered by id, honoring hasNextPage", async () => {
    const idGenerator = sequentialIds();
    const outbox = new OutboxWriter({
      store: new InMemoryOutboxStore(),
      translator: new InventoryEventTranslator(),
      serializer: new InMemoryEventSerializer(),
      clock: { now: () => new Date("2026-07-22T00:00:00.000Z") },
      producer: "inventory",
    });
    const context = rootEventContext(idGenerator);
    const items = new InMemoryInventoryItemRepository({ outbox, context });

    for (let i = 0; i < 3; i += 1) {
      const item = InventoryItem.create(
        UniqueEntityId.from(`item-${i}`),
        must(ProductRef.create(`product-${i}`)),
        must(WarehouseId.create("wh-1")),
      );
      await items.save(item);
    }

    const page1 = await items.list({ first: 2 });
    expect(page1.items).toHaveLength(2);
    expect(page1.pageInfo.hasNextPage).toBe(true);

    const page2 = await items.list({ first: 2, after: page1.pageInfo.endCursor ?? undefined });
    expect(page2.items).toHaveLength(1);
    expect(page2.pageInfo.hasNextPage).toBe(false);
  });
});
