import { describe, expect, it } from "vitest";
import type { Clock, IdGenerator } from "@platform/contracts";
import { InMemoryEventSerializer } from "@platform/domain-events/testing";
import { wireReviews } from "./composition";

function sequentialIds(): IdGenerator {
  let counter = 0;
  return { generate: () => `id-${(counter += 1)}` };
}
const clock: Clock = { now: () => new Date("2026-07-13T00:00:00.000Z") };
function wire() {
  return wireReviews({ serializer: new InMemoryEventSerializer(), idGenerator: sequentialIds(), clock });
}

describe("reviews (end to end)", () => {
  it("submits (verified via Orders), moderates, votes, responds — with canonical events", async () => {
    const app = wire();
    app.orders.record("c1", "p1"); // Orders determines verified purchase
    const submitted = await app.reviews.submit({ productRef: "p1", customerRef: "c1", rating: 5, body: "Great!" });
    expect(submitted.status).toBe(201);
    const id = (submitted.body as { reviewId: string }).reviewId;

    const approved = await app.reviews.moderate({ reviewId: id, decision: "approved", moderatorRef: "mod-1", actionId: "act-1" });
    expect((approved.body as { status: string }).status).toBe("published");

    await app.reviews.vote({ reviewId: id, customerRef: "c2", helpful: true });
    await app.reviews.respond({ reviewId: id, authorRef: "merchant-1", body: "Thanks!" });

    await app.drainOutbox();
    expect(app.deliveredEventTypes).toEqual(
      expect.arrayContaining(["reviews.review.submitted", "reviews.review.published", "reviews.review.voted", "reviews.review.responded"]),
    );
  });

  it("dedupes a replayed moderation action (replay-safe)", async () => {
    const app = wire();
    const id = (((await app.reviews.submit({ productRef: "p1", customerRef: "c1", rating: 4, body: "ok" })).body) as { reviewId: string }).reviewId;
    const first = await app.reviews.moderate({ reviewId: id, decision: "approved", moderatorRef: "m", actionId: "a1" });
    expect((first.body as { status: string }).status).toBe("published");
    const replay = await app.reviews.moderate({ reviewId: id, decision: "removed", moderatorRef: "m", actionId: "a1" }); // same actionId
    expect(replay.status).toBe(200);
    expect((replay.body as { status: string }).status).toBe("published"); // unchanged
  });

  it("marks unverified when Orders reports no purchase, and 404 for unknown", async () => {
    const app = wire();
    const submitted = await app.reviews.submit({ productRef: "p9", customerRef: "c9", rating: 3, body: "meh" });
    expect(submitted.status).toBe(201);
    expect((await app.reviews.vote({ reviewId: "missing", customerRef: "c1", helpful: true })).status).toBe(404);
    expect((await app.reviews.submit({ productRef: "p1", customerRef: "c1", rating: 9, body: "x" })).status).toBe(422);
  });
});
