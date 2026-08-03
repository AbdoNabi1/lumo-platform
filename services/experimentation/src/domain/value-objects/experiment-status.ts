import { ValueObject } from "@platform/domain";

/** The experiment lifecycle. Status is a closed set of internal states — never input. */
export type ExperimentStatusValue = "draft" | "running" | "paused" | "completed" | "archived";

/** Allowed lifecycle transitions (explicit + validated). Terminal: `archived`. */
const TRANSITIONS: Readonly<Record<ExperimentStatusValue, readonly ExperimentStatusValue[]>> = {
  draft: ["running", "archived"],
  running: ["paused", "completed", "archived"],
  paused: ["running", "completed", "archived"],
  completed: ["archived"],
  archived: [],
};

export function canTransitionExperiment(from: ExperimentStatusValue, to: ExperimentStatusValue): boolean {
  return TRANSITIONS[from].includes(to);
}

interface ExperimentStatusProps {
  readonly value: ExperimentStatusValue;
}

/** The lifecycle state of an experiment. */
export class ExperimentStatus extends ValueObject<ExperimentStatusProps> {
  static draft(): ExperimentStatus {
    return new ExperimentStatus({ value: "draft" });
  }

  /** Rehydrates a persisted status value (infrastructure trusts stored data; G-12). */
  static from(value: ExperimentStatusValue): ExperimentStatus {
    return new ExperimentStatus({ value });
  }

  get value(): ExperimentStatusValue {
    return this.props.value;
  }
}
