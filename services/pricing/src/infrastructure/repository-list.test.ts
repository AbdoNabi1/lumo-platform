import { describe, expect, it } from "vitest";
import type { IdGenerator } from "@platform/contracts";
import { Money, ProductRef, UniqueEntityId } from "@platform/domain";
import { InMemoryEventSerializer } from "@platform/domain-events/testing";
import { InMemoryOutboxStore, OutboxWriter, rootEventContext } from "@platform/messaging";
import { Price } from "../domain/price";
import { PricingEventTranslator } from "./pricing-event-translator";
import { InMemoryPriceRepository } from "./in-memory-price-repository";

function sequentialIds(): IdGenerator {
  let counter = 0;
  return { generate: () => `id-${(counter += 1)}` };
}

function must<T>(r: { ok: boolean; value?: T }): T {
  if (!r.ok || r.value === undefined) throw new Error("invalid fixture");
  return r.value;
}

describe("PriceRepository.list (Sprint 7.0 gap-only enrichment, first real consumer)", () => {
  it("paginates via cursor, ordered by id, honoring hasNextPage", async () => {
    const idGenerator = sequentialIds();
    const outbox = new OutboxWriter({
      store: new InMemoryOutboxStore(),
      translator: new PricingEventTranslator(),
      serializer: new InMemoryEventSerializer(),
      clock: { now: () => new Date("2026-07-22T00:00:00.000Z") },
      producer: "pricing",
    });
    const context = rootEventContext(idGenerator);
    const prices = new InMemoryPriceRepository({ outbox, context });

    for (let i = 0; i < 3; i += 1) {
      const price = must(
        Price.create(
          UniqueEntityId.from(`price-${i}`),
          "price-list-1",
          must(ProductRef.create(`product-${i}`)),
          {
            amount: must(Money.create(1000 + i, "USD")),
          },
        ),
      );
      await prices.save(price);
    }

    const page1 = await prices.list({ first: 2 });
    expect(page1.items).toHaveLength(2);
    expect(page1.pageInfo.hasNextPage).toBe(true);
    expect(page1.pageInfo.endCursor).not.toBeNull();

    const page2 = await prices.list({ first: 2, after: page1.pageInfo.endCursor ?? undefined });
    expect(page2.items).toHaveLength(1);
    expect(page2.pageInfo.hasNextPage).toBe(false);
  });
});
