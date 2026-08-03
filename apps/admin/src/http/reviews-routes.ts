import { z } from "zod";
import { defineRoute, type RouteDefinition } from "@platform/http";
import type { WiredAdmin } from "../composition";

const reviewIdParams = z.object({ reviewId: z.string().min(1) });
const submitBody = z.object({
  productRef: z.string().min(1),
  customerRef: z.string().min(1),
  rating: z.number().int().min(1).max(5),
  body: z.string().min(1),
  title: z.string().optional(),
  media: z.array(z.object({ assetRef: z.string().min(1), kind: z.enum(["image", "video"]) })).optional(),
});
const moderateBody = z.object({ decision: z.enum(["approved", "rejected", "removed", "restored"]), moderatorRef: z.string().min(1), actionId: z.string().min(1), reason: z.string().optional() });
const voteBody = z.object({ customerRef: z.string().min(1), helpful: z.boolean() });
const reportBody = z.object({ customerRef: z.string().min(1), reason: z.string().min(1) });
const respondBody = z.object({ authorRef: z.string().min(1), body: z.string().min(1) });

const rid = "/reviews/:reviewId";

/**
 * The v1 admin HTTP surface for Reviews (Sprint 5.2): submit a review (verified via Orders), moderate
 * (replay-safe), vote, report abuse, and respond. Reviews never modifies products (refs only).
 */
export function reviewsRoutes(admin: WiredAdmin): readonly RouteDefinition[] {
  return [
    defineRoute({ method: "POST", path: "/reviews", version: 1, permission: "reviews:submit", idempotent: true, summary: "Submit a product review (verified-purchase decided by Orders)", schema: { body: submitBody }, handle: ({ body, context }) => admin.reviews.submit(context.principal, body) }),
    defineRoute({ method: "POST", path: `${rid}/moderation`, version: 1, permission: "reviews:moderate", summary: "Moderate a review (replay-safe by actionId)", schema: { params: reviewIdParams, body: moderateBody }, handle: ({ params, body, context }) => admin.reviews.moderate(context.principal, { reviewId: params.reviewId, ...body }) }),
    defineRoute({ method: "POST", path: `${rid}/votes`, version: 1, permission: "reviews:vote", summary: "Cast a helpful/unhelpful vote", schema: { params: reviewIdParams, body: voteBody }, handle: ({ params, body, context }) => admin.reviews.vote(context.principal, { reviewId: params.reviewId, ...body }) }),
    defineRoute({ method: "POST", path: `${rid}/reports`, version: 1, permission: "reviews:report", summary: "Report a review for abuse", schema: { params: reviewIdParams, body: reportBody }, handle: ({ params, body, context }) => admin.reviews.report(context.principal, { reviewId: params.reviewId, ...body }) }),
    defineRoute({ method: "POST", path: `${rid}/response`, version: 1, permission: "reviews:respond", summary: "Add the merchant response to a review", schema: { params: reviewIdParams, body: respondBody }, handle: ({ params, body, context }) => admin.reviews.respond(context.principal, { reviewId: params.reviewId, ...body }) }),
  ] as readonly RouteDefinition[];
}
