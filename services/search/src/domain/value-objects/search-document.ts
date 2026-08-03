import { ValidationError, ValueObject } from "@platform/domain";
import { err, ok, type Result } from "@platform/types";

interface SearchDocumentProps {
  /** Bare id of the source product (into Catalog — Catalog is the source of truth; this is a snapshot). */
  readonly productRef: string;
  readonly title: string;
  /** Search tokens / keywords for lexical matching. */
  readonly tokens: readonly string[];
  /** Facet values keyed by facet field (e.g. brand, category, color). */
  readonly facets: Readonly<Record<string, string>>;
}

/**
 * A search-index document — a **snapshot** of a Catalog product projected for indexing. Search owns the index,
 * never the product (Catalog is the source of truth); the document is rebuildable from source.
 */
export class SearchDocument extends ValueObject<SearchDocumentProps> {
  static create(productRef: string, title: string, extras: { readonly tokens?: readonly string[]; readonly facets?: Readonly<Record<string, string>> } = {}): Result<SearchDocument, ValidationError> {
    const issues: { readonly field: string; readonly message: string }[] = [];
    if (productRef.trim().length === 0) issues.push({ field: "productRef", message: "required" });
    if (title.trim().length === 0) issues.push({ field: "title", message: "required" });
    if (issues.length > 0) return err(new ValidationError("Invalid search document", issues));
    return ok(new SearchDocument({ productRef, title, tokens: [...(extras.tokens ?? [])], facets: { ...(extras.facets ?? {}) } }));
  }

  get productRef(): string { return this.props.productRef; }
  get title(): string { return this.props.title; }
  get tokens(): readonly string[] { return this.props.tokens; }
  get facets(): Readonly<Record<string, string>> { return this.props.facets; }
}
