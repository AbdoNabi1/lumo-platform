import { describe, expect, it } from "vitest";
import type { Clock, IdGenerator } from "@platform/contracts";
import { InMemoryEventSerializer } from "@platform/domain-events/testing";
import { wireReturns } from "./composition";

function sequentialIds(): IdGenerator {
  let counter = 0;
  return { generate: () => `id-${(counter += 1)}` };
}

const clock: Clock = { now: () => new Date("2026-07-12T00:00:00.000Z") };

function wire() {
  return wireReturns({ serializer: new InMemoryEventSerializer(), idGenerator: sequentialIds(), clock });
}

async function newReturnId(app: ReturnType<typeof wire>): Promise<string> {
  const created = await app.returns.create({
    orderRef: "o1",
    customerRef: "c1",
    items: [{ orderItemRef: "oi-1", productRef: "p1", quantity: 1, reason: "defective", disposition: "restock" }],
  });
  expect(created.status).toBe(201);
  return (created.body as { returnId: string }).returnId;
}

describe("returns (end to end)", () => {
  it("runs the RMA flow to a refund — with canonical events; rejects invalid transitions", async () => {
    const app = wire();
    const id = await newReturnId(app);

    // Illegal jump (requested → items_accepted) is rejected (409 / not a generic advance target).
    expect((await app.returns.advance({ returnId: id, to: "items_accepted" })).status).toBe(409);

    expect((await app.returns.decide({ returnId: id, approved: true })).status).toBe(200);
    await app.returns.generateRma({ returnId: id });
    const received = await app.returns.receivePackage({ returnId: id });
    expect((received.body as { status: string }).status).toBe("package_received");
    await app.returns.inspect({ returnId: id, results: [{ itemRef: "oi-1", outcome: "accepted" }] });
    await app.returns.accept({ returnId: id });
    const resolved = await app.returns.resolve({ returnId: id, outcome: "refund", amountMinor: 500, currency: "USD" });
    expect((resolved.body as { status: string }).status).toBe("refund_requested");

    await app.drainOutbox();
    expect(app.deliveredEventTypes).toEqual(
      expect.arrayContaining([
        "returns.request.created",
        "returns.request.approved",
        "returns.request.rma_generated",
        "returns.package.received",
        "returns.inspection.completed",
        "returns.items.accepted",
        "returns.refund.requested",
      ]),
    );
  });

  it("inspection updates are idempotent (re-running does not re-transition)", async () => {
    const app = wire();
    const id = await newReturnId(app);
    await app.returns.decide({ returnId: id, approved: true });
    await app.returns.receivePackage({ returnId: id });
    const first = await app.returns.inspect({ returnId: id, results: [{ itemRef: "oi-1", outcome: "accepted" }] });
    expect((first.body as { status: string }).status).toBe("inspection_completed");
    const again = await app.returns.inspect({ returnId: id, results: [{ itemRef: "oi-1", outcome: "accepted" }] });
    expect((again.body as { status: string }).status).toBe("inspection_completed");
    await app.drainOutbox();
    // exactly one inspection.completed despite the re-run (idempotent)
    expect(app.deliveredEventTypes.filter((t) => t === "returns.inspection.completed")).toHaveLength(1);
  });

  it("receive-package is replay-safe for a duplicate warehouse callback", async () => {
    const app = wire();
    const id = await newReturnId(app);
    await app.returns.decide({ returnId: id, approved: true });
    const first = await app.returns.receivePackage({ returnId: id, callbackId: "cb_1", source: "wms" });
    expect((first.body as { status: string }).status).toBe("package_received");
    // A replayed callback with the same id is a no-op that does not attempt an (illegal) re-transition.
    const replay = await app.returns.receivePackage({ returnId: id, callbackId: "cb_1", source: "wms" });
    expect(replay.status).toBe(200);
    expect((replay.body as { status: string }).status).toBe("package_received");
  });

  it("returns 404 for an unknown return and 422 for empty items", async () => {
    const app = wire();
    expect((await app.returns.advance({ returnId: "missing", to: "closed" })).status).toBe(404);
    expect((await app.returns.create({ orderRef: "o1", customerRef: "c1", items: [] })).status).toBe(422);
  });
});
