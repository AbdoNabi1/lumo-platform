import { ValueObject } from "@platform/domain";

/** The recommendation-model lifecycle. Status is a closed set of internal states — never input. */
export type ModelStatusValue = "draft" | "training" | "active" | "retired";

/** Allowed lifecycle transitions (explicit + validated). Terminal: `retired`. */
const TRANSITIONS: Readonly<Record<ModelStatusValue, readonly ModelStatusValue[]>> = {
  draft: ["training", "active", "retired"],
  training: ["active", "draft", "retired"],
  active: ["training", "retired"],
  retired: [],
};

export function canTransitionModel(from: ModelStatusValue, to: ModelStatusValue): boolean {
  return TRANSITIONS[from].includes(to);
}

interface ModelStatusProps {
  readonly value: ModelStatusValue;
}

/** The lifecycle state of a recommendation model. */
export class ModelStatus extends ValueObject<ModelStatusProps> {
  static draft(): ModelStatus {
    return new ModelStatus({ value: "draft" });
  }

  /** Rehydrates a persisted status value (infrastructure trusts stored data; G-12). */
  static from(value: ModelStatusValue): ModelStatus {
    return new ModelStatus({ value });
  }

  get value(): ModelStatusValue {
    return this.props.value;
  }
}
