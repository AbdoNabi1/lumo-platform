import { describe, expect, it } from "vitest";
import { BusinessRuleError, UniqueEntityId } from "@platform/domain";
import { Review } from "./review";
import { Rating } from "./value-objects/rating";
import { ReviewResponse } from "./value-objects/review-media";

const AT = new Date("2026-07-13T00:00:00.000Z");

function review(verified = true): Review {
  const rating = Rating.create(5);
  if (!rating.ok) throw new Error("fixture");
  const r = Review.submit(UniqueEntityId.from("r1"), { productRef: "p1", customerRef: "c1", rating: rating.value, body: "Great!", verifiedPurchase: verified }, "e0", AT);
  r.pullDomainEvents();
  return r;
}

describe("Review", () => {
  it("is submitted pending and emits reviews.review.submitted", () => {
    const r = review();
    expect(r.status.value).toBe("pending");
    expect(r.verifiedPurchase).toBe(true);
    const rating = Rating.create(3);
    if (!rating.ok) throw new Error("fixture");
    expect(() => Review.submit(UniqueEntityId.from("x"), { productRef: "p1", customerRef: "c1", rating: rating.value, body: "", verifiedPurchase: false }, "e", AT)).toThrow(BusinessRuleError);
  });

  it("moderates replay-safely (same actionId is a no-op)", () => {
    const r = review();
    expect(r.moderate("approved", "mod-1", "act-1", "e1", AT)).toBe(true);
    expect(r.status.value).toBe("published");
    expect(r.moderate("approved", "mod-1", "act-1", "e2", AT)).toBe(false); // replay
    expect(r.moderations).toHaveLength(1);
  });

  it("votes (one per customer) and responds when published", () => {
    const r = review();
    r.moderate("approved", "mod-1", "act-1", "e1", AT);
    r.vote("c2", true, "e2", AT);
    r.vote("c2", true, "e3", AT); // replace, still one
    expect(r.helpfulCount).toBe(1);
    const resp = ReviewResponse.create("merchant-1", "Thanks!", AT);
    if (!resp.ok) throw new Error("fixture");
    r.respond(resp.value, "e4", AT);
    expect(r.response?.body).toBe("Thanks!");
  });

  it("auto-flags after enough distinct abuse reports", () => {
    const r = review();
    r.moderate("approved", "mod-1", "act-1", "e1", AT);
    r.reportAbuse("c2", "spam", "e2", AT);
    r.reportAbuse("c3", "spam", "e3", AT);
    expect(r.status.value).toBe("published");
    r.reportAbuse("c4", "spam", "e4", AT); // 3rd → flag
    expect(r.status.value).toBe("flagged");
  });

  it("rejects voting on a non-published review", () => {
    const r = review();
    expect(() => r.vote("c2", true, "e1", AT)).toThrow(BusinessRuleError);
  });
});
