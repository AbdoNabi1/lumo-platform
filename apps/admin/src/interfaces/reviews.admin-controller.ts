import type { Principal } from "@platform/contracts";
import type { ReviewsController } from "@platform/reviews";
import type { AdminGuard } from "./admin-guard";
import type { AdminResponse } from "./admin-response";

export interface ReviewsAdminControllerDeps {
  readonly reviews: ReviewsController;
  readonly guard: AdminGuard;
}

type Param<M extends keyof ReviewsController> = Parameters<ReviewsController[M]>[0];

/**
 * Exposes the Reviews context through the admin HTTP transport. Pure delegation — every action authorizes the
 * acting principal first (RBAC seam, ADR-0007). Reviews never modifies products (refs only).
 */
export class ReviewsAdminController {
  private readonly reviews: ReviewsController;
  private readonly guard: AdminGuard;

  constructor(deps: ReviewsAdminControllerDeps) {
    this.reviews = deps.reviews;
    this.guard = deps.guard;
  }

  private async guarded<M extends keyof ReviewsController>(principal: Principal, permission: string, method: M, input: Param<M>): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, permission);
    if (denied) return denied;
    return (this.reviews[method] as (i: Param<M>) => Promise<AdminResponse>)(input);
  }

  submit(p: Principal, i: Param<"submit">): Promise<AdminResponse> {
    return this.guarded(p, "reviews:submit", "submit", i);
  }
  moderate(p: Principal, i: Param<"moderate">): Promise<AdminResponse> {
    return this.guarded(p, "reviews:moderate", "moderate", i);
  }
  vote(p: Principal, i: Param<"vote">): Promise<AdminResponse> {
    return this.guarded(p, "reviews:vote", "vote", i);
  }
  report(p: Principal, i: Param<"report">): Promise<AdminResponse> {
    return this.guarded(p, "reviews:report", "report", i);
  }
  respond(p: Principal, i: Param<"respond">): Promise<AdminResponse> {
    return this.guarded(p, "reviews:respond", "respond", i);
  }
}
