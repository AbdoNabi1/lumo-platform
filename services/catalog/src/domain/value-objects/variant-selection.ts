import { ValidationError, ValueObject } from "@platform/domain";
import { err, ok, type Result } from "@platform/types";

/** One option pick, e.g. `{ option: "Size", value: "M" }`. */
export interface SelectionPair {
  readonly option: string;
  readonly value: string;
}

interface VariantSelectionProps {
  // Normalised: trimmed + sorted by lower-cased option name, so equality/key are canonical.
  readonly pairs: readonly SelectionPair[];
}

/**
 * A variant's chosen value for each product option, e.g. `Size=M, Color=Red` (Sprint 1). Two
 * variants of the same product may not share a selection; consistency with the product's declared
 * options is enforced by the aggregate (`Product.addVariant`). Empty selection = a product with no
 * options (a single default variant).
 */
export class VariantSelection extends ValueObject<VariantSelectionProps> {
  static none(): VariantSelection {
    return new VariantSelection({ pairs: [] });
  }

  static create(selections: Readonly<Record<string, string>>): Result<VariantSelection, ValidationError> {
    const pairs: SelectionPair[] = [];
    for (const [rawOption, rawValue] of Object.entries(selections)) {
      const option = rawOption.trim();
      const value = rawValue.trim();
      if (option.length === 0 || value.length === 0) {
        return err(
          new ValidationError("Invalid variant selection", [
            { field: "selection", message: "option names and values must not be empty" },
          ]),
        );
      }
      pairs.push({ option, value });
    }
    return ok(new VariantSelection({ pairs: normalise(pairs) }));
  }

  /** Rehydrates a persisted selection (infrastructure trusts stored data; G-12). */
  static from(pairs: readonly SelectionPair[]): VariantSelection {
    return new VariantSelection({ pairs: normalise([...pairs]) });
  }

  get pairs(): readonly SelectionPair[] {
    return this.props.pairs;
  }

  get isEmpty(): boolean {
    return this.props.pairs.length === 0;
  }

  valueFor(option: string): string | undefined {
    const needle = option.trim().toLowerCase();
    return this.props.pairs.find((p) => p.option.toLowerCase() === needle)?.value;
  }

  /** Canonical string key for uniqueness comparison within a product. */
  key(): string {
    return this.props.pairs.map((p) => `${p.option.toLowerCase()}=${p.value.toLowerCase()}`).join("|");
  }
}

function normalise(pairs: SelectionPair[]): SelectionPair[] {
  return [...pairs].sort((a, b) => a.option.toLowerCase().localeCompare(b.option.toLowerCase()));
}
