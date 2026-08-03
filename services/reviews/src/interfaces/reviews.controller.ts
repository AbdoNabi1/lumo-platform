import type {
  ModerateReview,
  ModerateReviewInput,
  ReportAbuse,
  ReportAbuseInput,
  RespondReview,
  RespondReviewInput,
  SubmitReview,
  SubmitReviewInput,
  VoteReview,
  VoteReviewInput,
} from "../application/review.use-cases";
import { type ControllerResponse, present } from "./presenter";

export interface ReviewsControllerDeps {
  readonly submitReview: SubmitReview;
  readonly moderateReview: ModerateReview;
  readonly voteReview: VoteReview;
  readonly reportAbuse: ReportAbuse;
  readonly respondReview: RespondReview;
}

/** Framework-agnostic interface boundary for reviews use-cases (no HTTP server). */
export class ReviewsController {
  private readonly deps: ReviewsControllerDeps;

  constructor(deps: ReviewsControllerDeps) {
    this.deps = deps;
  }

  async submit(input: SubmitReviewInput): Promise<ControllerResponse> {
    return present(await this.deps.submitReview.execute(input), 201);
  }
  async moderate(input: ModerateReviewInput): Promise<ControllerResponse> {
    return present(await this.deps.moderateReview.execute(input), 200);
  }
  async vote(input: VoteReviewInput): Promise<ControllerResponse> {
    return present(await this.deps.voteReview.execute(input), 200);
  }
  async report(input: ReportAbuseInput): Promise<ControllerResponse> {
    return present(await this.deps.reportAbuse.execute(input), 200);
  }
  async respond(input: RespondReviewInput): Promise<ControllerResponse> {
    return present(await this.deps.respondReview.execute(input), 200);
  }
}
