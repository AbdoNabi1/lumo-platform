import { ValueObject } from "@platform/domain";

/** The automation-workflow lifecycle. Status is a closed set of internal states — never input. */
export type WorkflowStatusValue = "draft" | "active" | "paused" | "archived";

/** Allowed lifecycle transitions (explicit + validated). Terminal: `archived`. */
const TRANSITIONS: Readonly<Record<WorkflowStatusValue, readonly WorkflowStatusValue[]>> = {
  draft: ["active", "archived"],
  active: ["paused", "archived"],
  paused: ["active", "archived"],
  archived: [],
};

export function canTransitionWorkflow(from: WorkflowStatusValue, to: WorkflowStatusValue): boolean {
  return TRANSITIONS[from].includes(to);
}

interface WorkflowStatusProps {
  readonly value: WorkflowStatusValue;
}

/** The lifecycle state of an automation workflow. */
export class WorkflowStatus extends ValueObject<WorkflowStatusProps> {
  static draft(): WorkflowStatus {
    return new WorkflowStatus({ value: "draft" });
  }

  /** Rehydrates a persisted status value (infrastructure trusts stored data; G-12). */
  static from(value: WorkflowStatusValue): WorkflowStatus {
    return new WorkflowStatus({ value });
  }

  get value(): WorkflowStatusValue {
    return this.props.value;
  }
}
