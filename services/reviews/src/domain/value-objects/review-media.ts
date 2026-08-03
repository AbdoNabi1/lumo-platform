import { ValidationError, ValueObject } from "@platform/domain";
import { err, ok, type Result } from "@platform/types";

/** The kind of media attached to a review. */
export type ReviewMediaKind = "image" | "video";

interface ReviewMediaProps {
  /** Bare id of the media asset (into the media store — a reference, not the bytes). */
  readonly assetRef: string;
  readonly kind: ReviewMediaKind;
}

/** A media attachment on a review — a reference to a stored asset; Reviews owns no media bytes. */
export class ReviewMedia extends ValueObject<ReviewMediaProps> {
  static create(assetRef: string, kind: ReviewMediaKind): Result<ReviewMedia, ValidationError> {
    if (assetRef.trim().length === 0) return err(new ValidationError("Invalid review media", [{ field: "assetRef", message: "required" }]));
    return ok(new ReviewMedia({ assetRef, kind }));
  }

  static from(props: ReviewMediaProps): ReviewMedia {
    return new ReviewMedia(props);
  }

  get assetRef(): string { return this.props.assetRef; }
  get kind(): ReviewMediaKind { return this.props.kind; }
}

interface ReviewResponseProps {
  /** Bare id of the responder (a merchant/operator ref — no PII). */
  readonly authorRef: string;
  readonly body: string;
  readonly respondedAt: Date;
}

/** A merchant reply to a review. */
export class ReviewResponse extends ValueObject<ReviewResponseProps> {
  static create(authorRef: string, body: string, respondedAt: Date): Result<ReviewResponse, ValidationError> {
    const issues: { readonly field: string; readonly message: string }[] = [];
    if (authorRef.trim().length === 0) issues.push({ field: "authorRef", message: "required" });
    if (body.trim().length === 0) issues.push({ field: "body", message: "required" });
    if (issues.length > 0) return err(new ValidationError("Invalid review response", issues));
    return ok(new ReviewResponse({ authorRef, body, respondedAt }));
  }

  static from(props: ReviewResponseProps): ReviewResponse {
    return new ReviewResponse(props);
  }

  get authorRef(): string { return this.props.authorRef; }
  get body(): string { return this.props.body; }
  get respondedAt(): Date { return this.props.respondedAt; }
}
