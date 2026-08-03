import { ValidationError, ValueObject } from "@platform/domain";
import { err, ok, type Result } from "@platform/types";

/** The recommendation strategy a model implements. */
export type StrategyKind =
  | "related"
  | "frequently_bought_together"
  | "recently_viewed"
  | "personalized"
  | "trending"
  | "popular"
  | "similar";

const KINDS: ReadonlySet<string> = new Set<StrategyKind>(["related", "frequently_bought_together", "recently_viewed", "personalized", "trending", "popular", "similar"]);

interface RecommendationStrategyProps {
  readonly kind: StrategyKind;
}

/** The strategy that produces a model's recommendations — a ranking approach over the shared index (ADR-0020). */
export class RecommendationStrategy extends ValueObject<RecommendationStrategyProps> {
  static create(kind: string): Result<RecommendationStrategy, ValidationError> {
    if (!KINDS.has(kind)) {
      return err(new ValidationError("Invalid strategy", [{ field: "strategy", message: `must be one of ${[...KINDS].join(", ")}` }]));
    }
    return ok(new RecommendationStrategy({ kind: kind as StrategyKind }));
  }

  static from(kind: StrategyKind): RecommendationStrategy {
    return new RecommendationStrategy({ kind });
  }

  get kind(): StrategyKind {
    return this.props.kind;
  }
}
