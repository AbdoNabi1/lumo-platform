import { ValidationError, ValueObject } from "@platform/domain";
import { err, ok, type Result } from "@platform/types";

interface RecommendedItemProps {
  /** Bare id of the recommended product (into Catalog — a relationship reference, never product data). */
  readonly productRef: string;
  /** Ranking score (higher = stronger recommendation). */
  readonly score: number;
}

/** A single recommended product with its score — a relationship reference only (Catalog owns the product). */
export class RecommendedItem extends ValueObject<RecommendedItemProps> {
  static create(productRef: string, score: number): Result<RecommendedItem, ValidationError> {
    const issues: { readonly field: string; readonly message: string }[] = [];
    if (productRef.trim().length === 0) issues.push({ field: "productRef", message: "required" });
    if (!Number.isFinite(score)) issues.push({ field: "score", message: "must be a number" });
    if (issues.length > 0) return err(new ValidationError("Invalid recommended item", issues));
    return ok(new RecommendedItem({ productRef, score }));
  }

  static from(props: RecommendedItemProps): RecommendedItem {
    return new RecommendedItem(props);
  }

  get productRef(): string { return this.props.productRef; }
  get score(): number { return this.props.score; }
}

interface RecommendationSetProps {
  /** The anchor the recommendations are FOR (a product ref, a customer ref for personalized, or a global key). */
  readonly anchorRef: string;
  readonly items: readonly RecommendedItem[];
  readonly generatedAt: Date;
}

/**
 * A generated set of recommendations for an anchor — the ONLY thing Recommendations stores: relationships, not
 * products (Catalog owns products). Regenerating replaces the set for an anchor (idempotent by anchor).
 */
export class RecommendationSet extends ValueObject<RecommendationSetProps> {
  static create(anchorRef: string, items: readonly RecommendedItem[], generatedAt: Date): Result<RecommendationSet, ValidationError> {
    if (anchorRef.trim().length === 0) return err(new ValidationError("Invalid recommendation set", [{ field: "anchorRef", message: "required" }]));
    return ok(new RecommendationSet({ anchorRef, items: [...items], generatedAt }));
  }

  static from(props: { readonly anchorRef: string; readonly items: readonly RecommendedItem[]; readonly generatedAt: Date }): RecommendationSet {
    return new RecommendationSet({ anchorRef: props.anchorRef, items: [...props.items], generatedAt: props.generatedAt });
  }

  get anchorRef(): string { return this.props.anchorRef; }
  get items(): readonly RecommendedItem[] { return this.props.items; }
  get generatedAt(): Date { return this.props.generatedAt; }
}
