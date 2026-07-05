import { describe, expect, it } from "vitest";
import type { Clock, IdGenerator } from "@platform/contracts";
import { createPrismaClient, PrismaOutboxStore, PrismaUnitOfWork } from "@platform/db";
import { Money, UniqueEntityId } from "@platform/domain";
import { InMemoryEventSerializer } from "@platform/domain-events/testing";
import { OutboxWriter, rootEventContext } from "@platform/messaging";
import { ConcurrencyError } from "@platform/utils";
import { Order } from "../domain/order";
import { OrderItem } from "../domain/order-item";
import { AddressSnapshot } from "../domain/value-objects/address-snapshot";
import { OrderNumber } from "../domain/value-objects/order-number";
import { ProductSnapshot } from "../domain/value-objects/product-snapshot";
import { OrderEventTranslator } from "./order-event-translator";
import { PrismaOrderRepository } from "./prisma-order-repository";

/**
 * REFERENCE integration suite for the Sprint-2.2 Prisma adapters (all contexts follow this
 * pattern). Requires a real PostgreSQL with the initial migration applied:
 *
 *   DATABASE_URL_TEST=postgresql://lumo:lumo@localhost:5432/lumo_test pnpm --filter @platform/orders test
 *
 * HONESTLY GATED: without `DATABASE_URL_TEST` the suite is skipped — never faked. This
 * environment has no database host (PROJECT_STATE), so first execution happens on the first
 * Docker-capable session, before anything builds on the adapters.
 */
const databaseUrl = process.env["DATABASE_URL_TEST"];

function unwrap<T>(result: { ok: boolean; value?: T }): T {
  if (!result.ok || result.value === undefined) throw new Error("test setup: invalid VO");
  return result.value;
}

describe.runIf(Boolean(databaseUrl))("PrismaOrderRepository (integration)", () => {
  const clock: Clock = { now: () => new Date("2026-07-05T00:00:00.000Z") };
  const ids: IdGenerator = { generate: () => crypto.randomUUID() };

  function wire() {
    const prisma = createPrismaClient({
      url: databaseUrl,
      logQueries: false,
    } as Parameters<typeof createPrismaClient>[0]);
    const outboxStore = new PrismaOutboxStore(prisma);
    const outbox = new OutboxWriter({
      store: outboxStore,
      translator: new OrderEventTranslator(),
      serializer: new InMemoryEventSerializer(),
      clock,
      producer: "orders",
    });
    const context = rootEventContext(ids, "tenant-itest");
    const repository = new PrismaOrderRepository({
      prisma,
      outbox,
      context,
      tenantId: "tenant-itest",
    });
    return { prisma, repository, unitOfWork: new PrismaUnitOfWork(prisma), outboxStore };
  }

  function placeOrder(): Order {
    const unitPrice = unwrap(Money.create(1999, "USD"));
    const snapshot = unwrap(ProductSnapshot.create(crypto.randomUUID(), "Toy Wagon", unitPrice));
    const item = OrderItem.create(UniqueEntityId.from(ids.generate()), snapshot, 2);
    return Order.place(
      UniqueEntityId.from(ids.generate()),
      unwrap(OrderNumber.create(`ORD-${ids.generate()}`)),
      crypto.randomUUID(),
      "USD",
      [item],
      unwrap(AddressSnapshot.create("1 Main St", "Town", "12345", "US")),
      ids.generate(),
      clock.now(),
    );
  }

  it("round-trips the aggregate exactly: items, address, derived status, version", async () => {
    const { prisma, repository, unitOfWork } = wire();
    const order = placeOrder();

    await unitOfWork.run(async (tx) => repository.save(order, tx));
    const loaded = await repository.findById(order.id.toString());

    expect(loaded).not.toBeNull();
    expect(loaded?.status).toBe("placed"); // derived from history rows, never stored
    expect(loaded?.version).toBe(1);
    expect(loaded?.totalAmount().amountMinor).toBe(3998);
    expect(loaded?.items).toHaveLength(1);
    expect(loaded?.shippingAddress.city).toBe("Town");
    await prisma.$disconnect();
  });

  it("writes the outbox row in the SAME transaction as the aggregate", async () => {
    const { prisma, repository, unitOfWork, outboxStore } = wire();
    const order = placeOrder();

    await unitOfWork.run(async (tx) => repository.save(order, tx));
    const pending = await outboxStore.fetchPending(100);

    expect(pending.some((entry) => entry.key === order.id.toString())).toBe(true);
    await prisma.$disconnect();
  });

  it("rejects a stale write with ConcurrencyError (no retry, no silent overwrite)", async () => {
    const { prisma, repository, unitOfWork } = wire();
    const order = placeOrder();
    await unitOfWork.run(async (tx) => repository.save(order, tx));

    const first = await repository.findById(order.id.toString());
    const second = await repository.findById(order.id.toString());
    if (first === null || second === null) throw new Error("setup failed");
    first.markPaid(crypto.randomUUID(), ids.generate(), clock.now());
    second.markPaid(crypto.randomUUID(), ids.generate(), clock.now());

    await unitOfWork.run(async (tx) => repository.save(first, tx));
    await expect(unitOfWork.run(async (tx) => repository.save(second, tx))).rejects.toBeInstanceOf(
      ConcurrencyError,
    );
    await prisma.$disconnect();
  });
});
