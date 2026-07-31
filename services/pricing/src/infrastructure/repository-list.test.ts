import { describe, expect, it } from "vitest";
import type { IdGenerator } from "@platform/contracts";
import { Money, ProductRef, UniqueEntityId } from "@platform/domain";
import { InMemoryEventSerializer } from "@platform/domain-events/testing";
import { InMemoryOutboxStore, OutboxWriter, rootEventContext } from "@platform/messaging";
import { Price } from "../domain/price";
import { PricingRule } from "../domain/pricing-rule";
import { TaxClass } from "../domain/tax-class";
import {
  InMemoryPricingRuleRepository,
  InMemoryTaxClassRepository,
} from "./in-memory-pricing-registry-repositories";
import { InMemoryPriceRepository } from "./in-memory-price-repository";
import { PricingEventTranslator } from "./pricing-event-translator";

function sequentialIds(): IdGenerator {
  let counter = 0;
  return { generate: () => `id-${(counter += 1)}` };
}

function must<T>(r: { ok: boolean; value?: T }): T {
  if (!r.ok || r.value === undefined) throw new Error("invalid fixture");
  return r.value;
}

function outboxWriter() {
  return new OutboxWriter({
    store: new InMemoryOutboxStore(),
    translator: new PricingEventTranslator(),
    serializer: new InMemoryEventSerializer(),
    clock: { now: () => new Date(0) },
    producer: "pricing",
  });
}

describe("PriceRepository.list (cursor pagination contract, Sprint 7.0, first real consumer)", () => {
  it("pages through prices and reports hasNextPage/endCursor", async () => {
    const repo = new InMemoryPriceRepository({
      outbox: outboxWriter(),
      context: rootEventContext(sequentialIds()),
    });

    for (let i = 0; i < 5; i += 1) {
      const price = Price.create(
        UniqueEntityId.from(`price-${i}`),
        "list-1",
        must(ProductRef.create(`product-${i}`)),
        must(Money.create(1000, "USD")),
      );
      await repo.save(price);
    }

    const firstPage = await repo.list({ first: 2 });
    expect(firstPage.items).toHaveLength(2);
    expect(firstPage.pageInfo.hasNextPage).toBe(true);

    const secondPage = await repo.list({
      first: 2,
      after: firstPage.pageInfo.endCursor ?? undefined,
    });
    expect(secondPage.items).toHaveLength(2);

    const thirdPage = await repo.list({
      first: 2,
      after: secondPage.pageInfo.endCursor ?? undefined,
    });
    expect(thirdPage.items).toHaveLength(1);
    expect(thirdPage.pageInfo.hasNextPage).toBe(false);
  });
});

describe("TaxClassRepository.list (cursor pagination contract, Sprint 7.0)", () => {
  it("pages through tax classes and reports hasNextPage/endCursor", async () => {
    const repo = new InMemoryTaxClassRepository({
      outbox: outboxWriter(),
      context: rootEventContext(sequentialIds()),
    });

    for (let i = 0; i < 3; i += 1) {
      const taxClass = TaxClass.create(
        UniqueEntityId.from(`tc-${i}`),
        `CODE-${i}`,
        `Tax class ${i}`,
        `evt-${i}`,
        new Date(0),
      );
      await repo.save(taxClass);
    }

    const firstPage = await repo.list({ first: 2 });
    expect(firstPage.items).toHaveLength(2);
    expect(firstPage.pageInfo.hasNextPage).toBe(true);

    const secondPage = await repo.list({
      first: 2,
      after: firstPage.pageInfo.endCursor ?? undefined,
    });
    expect(secondPage.items).toHaveLength(1);
    expect(secondPage.pageInfo.hasNextPage).toBe(false);
  });
});

describe("PricingRuleRepository.list (cursor pagination contract, Sprint 7.0)", () => {
  it("pages through pricing rules and reports hasNextPage/endCursor", async () => {
    const repo = new InMemoryPricingRuleRepository({
      outbox: outboxWriter(),
      context: rootEventContext(sequentialIds()),
    });

    for (let i = 0; i < 3; i += 1) {
      const rule = must(
        PricingRule.create(
          UniqueEntityId.from(`rule-${i}`),
          "fixed_amount",
          100,
          i,
          `evt-${i}`,
          new Date(0),
        ),
      );
      await repo.save(rule);
    }

    const firstPage = await repo.list({ first: 2 });
    expect(firstPage.items).toHaveLength(2);
    expect(firstPage.pageInfo.hasNextPage).toBe(true);

    const secondPage = await repo.list({
      first: 2,
      after: firstPage.pageInfo.endCursor ?? undefined,
    });
    expect(secondPage.items).toHaveLength(1);
    expect(secondPage.pageInfo.hasNextPage).toBe(false);
  });
});
