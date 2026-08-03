import { ValidationError, ValueObject } from "@platform/domain";
import { err, ok, type Result } from "@platform/types";

/**
 * The kind of a modular content block. Content is decoupled from Catalog/Media — media/product payloads hold
 * REFS only (Media owns assets, Catalog owns products). `custom` is the open extension point for future
 * AI-generated / marketplace / plugin block kinds (no redesign needed).
 */
export type ContentBlockKind =
  | "richtext"
  | "heading"
  | "button"
  | "image"
  | "video"
  | "html"
  | "markdown"
  | "json"
  | "embed"
  | "code"
  | "custom";

export const CONTENT_BLOCK_KINDS: readonly ContentBlockKind[] = ["richtext", "heading", "button", "image", "video", "html", "markdown", "json", "embed", "code", "custom"];

interface BlockBodyProps {
  readonly kind: ContentBlockKind;
  /** Kind-specific payload (JSON-serialisable). Media/product entries are REFS, never embedded assets. */
  readonly data: Readonly<Record<string, string>>;
}

/** The body of a content block — a kind + a flat, serialisable payload map. */
export class BlockBody extends ValueObject<BlockBodyProps> {
  static create(kind: ContentBlockKind, data: Readonly<Record<string, string>> = {}): Result<BlockBody, ValidationError> {
    if (!CONTENT_BLOCK_KINDS.includes(kind)) return err(new ValidationError("Invalid block", [{ field: "kind", message: `unknown kind "${kind}"` }]));
    return ok(new BlockBody({ kind, data: { ...data } }));
  }

  static from(props: BlockBodyProps): BlockBody {
    return new BlockBody({ kind: props.kind, data: { ...props.data } });
  }

  get kind(): ContentBlockKind { return this.props.kind; }
  get data(): Readonly<Record<string, string>> { return this.props.data; }
}
