import { ValidationError, ValueObject } from "@platform/domain";
import { err, ok, type Result } from "@platform/types";

interface SynonymProps {
  /** The canonical term. */
  readonly term: string;
  /** Terms that map to the canonical term (query expansion). */
  readonly synonyms: readonly string[];
}

/** A merchant-configured synonym group — the one Search-owned write side (ADR-0020 §5). */
export class Synonym extends ValueObject<SynonymProps> {
  static create(term: string, synonyms: readonly string[]): Result<Synonym, ValidationError> {
    if (term.trim().length === 0) return err(new ValidationError("Invalid synonym", [{ field: "term", message: "required" }]));
    if (synonyms.length === 0) return err(new ValidationError("Invalid synonym", [{ field: "synonyms", message: "at least one is required" }]));
    return ok(new Synonym({ term: term.trim().toLowerCase(), synonyms: synonyms.map((s) => s.trim().toLowerCase()) }));
  }

  static from(props: SynonymProps): Synonym {
    return new Synonym({ term: props.term, synonyms: [...props.synonyms] });
  }

  get term(): string { return this.props.term; }
  get synonyms(): readonly string[] { return this.props.synonyms; }
}

interface SearchSuggestionProps {
  /** The autocomplete term. */
  readonly term: string;
  /** Ranking weight (higher = surfaced first). */
  readonly weight: number;
}

/** An autocomplete suggestion for the index. */
export class SearchSuggestion extends ValueObject<SearchSuggestionProps> {
  static create(term: string, weight: number): Result<SearchSuggestion, ValidationError> {
    const issues: { readonly field: string; readonly message: string }[] = [];
    if (term.trim().length === 0) issues.push({ field: "term", message: "required" });
    if (!Number.isFinite(weight) || weight < 0) issues.push({ field: "weight", message: "must be a non-negative number" });
    if (issues.length > 0) return err(new ValidationError("Invalid suggestion", issues));
    return ok(new SearchSuggestion({ term: term.trim().toLowerCase(), weight }));
  }

  static from(props: SearchSuggestionProps): SearchSuggestion {
    return new SearchSuggestion(props);
  }

  get term(): string { return this.props.term; }
  get weight(): number { return this.props.weight; }
}
