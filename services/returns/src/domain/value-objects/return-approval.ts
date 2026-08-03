import { ValueObject } from "@platform/domain";

/** The outcome of the approval decision on a return request. */
export type ReturnApprovalDecision = "approved" | "rejected";

interface ReturnApprovalProps {
  readonly decision: ReturnApprovalDecision;
  /** Optional operator/reference that made the decision (a bare id — no PII). */
  readonly actorRef?: string;
  readonly note?: string;
  readonly decidedAt: Date;
}

/** The recorded approve/reject decision on a return request (who/when/why-code). */
export class ReturnApproval extends ValueObject<ReturnApprovalProps> {
  static create(decision: ReturnApprovalDecision, decidedAt: Date, extras: { readonly actorRef?: string; readonly note?: string } = {}): ReturnApproval {
    return new ReturnApproval({
      decision,
      decidedAt,
      ...(extras.actorRef !== undefined ? { actorRef: extras.actorRef } : {}),
      ...(extras.note !== undefined ? { note: extras.note } : {}),
    });
  }

  static from(props: ReturnApprovalProps): ReturnApproval {
    return new ReturnApproval(props);
  }

  get decision(): ReturnApprovalDecision {
    return this.props.decision;
  }
  get actorRef(): string | undefined {
    return this.props.actorRef;
  }
  get note(): string | undefined {
    return this.props.note;
  }
  get decidedAt(): Date {
    return this.props.decidedAt;
  }
}
