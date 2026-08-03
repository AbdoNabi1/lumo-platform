/**
 * Layered resolution with provenance (P5.5) — one kernel for every inheritance chain.
 *
 * Three requirements ask for the same mechanism in three costumes:
 *
 * - **Parameters** are the single source of truth; an event inherits `currency` wholesale and
 *   overrides only `required` (constraint 2).
 * - **Validation profiles** inherit: `Simulation extends Production extends Strict` (constraint 5).
 * - **Templates compose**: `Purchase Template → Purchase → Purchase Mobile → Purchase Offline`,
 *   each layer adding or overriding only what changed (constraint 6).
 *
 * Implementing "merge" three times would produce three subtly different answers to *"does an
 * omitted field inherit or clear?"* — and the disagreement would surface as a validation rule that
 * silently vanishes in one chain and survives in another. So there is one kernel.
 *
 * ## Provenance is the point, not a by-product
 *
 * Resolution records, per field, **which layer supplied the value and which layers it overrode**.
 * That record is not diagnostics decoration: it is precisely what constraints 9 and 10 require —
 * `inherited_rules`, `overridden_rules`, *"which override?"*, *"which inherited definition?"* — and
 * it is only free if it is captured during resolution. Reconstructing it afterwards by re-walking
 * the chain is both slower and able to disagree with what actually happened.
 *
 * ## The rule that matters most
 *
 * **An absent field inherits. Only an explicitly present field overrides.** The distinction is
 * `"key" in layer.values`, not `layer.values[key] !== undefined`, because those differ exactly when
 * someone means "clear this" — and treating an omitted key as an override would silently blank
 * every field a narrow layer did not restate. A `Purchase Mobile` layer that sets only `trigger`
 * must not erase the parameter list it inherited.
 */

/** One layer in a chain, least specific first. */
export interface Layer<T> {
  /** Stable identifier used in provenance, e.g. `template:purchase` or `profile:strict`. */
  readonly source: string;
  readonly values: Partial<T>;
}

/**
 * How a field combines across layers.
 *
 * - `replace` (default) — the most specific layer wins outright. Correct for scalars.
 * - `append` — later layers add to earlier ones, order preserved, duplicates kept. Correct for
 *   validation rules, where `Production extends Strict` must mean *Strict's rules **and** its own*.
 * - `union` — like `append`, but de-duplicated by identity. Correct for parameter id lists, where
 *   restating an inherited id is a redundancy rather than a request for two of them.
 */
export type MergeStrategy = "replace" | "append" | "union";

export type MergeStrategies<T> = Partial<Record<keyof T, MergeStrategy>>;

/** Where one resolved field came from. */
export interface FieldProvenance {
  /** The layer that supplied the final value. */
  readonly source: string;
  /** False when the winning layer is the most specific one — i.e. it was set, not inherited. */
  readonly inherited: boolean;
  /** Layers whose value for this field was superseded, least specific first. */
  readonly overrode: readonly string[];
  readonly strategy: MergeStrategy;
  /** For `append`/`union`, every layer that contributed. */
  readonly contributors?: readonly string[];
}

export interface Resolved<T> {
  readonly value: T;
  readonly provenance: Readonly<Record<string, FieldProvenance>>;
  /** The chain that produced it, least specific first. */
  readonly chain: readonly string[];
}

/** Guards a malformed `extends` chain — see {@link resolveChain}. */
export const MAX_INHERITANCE_DEPTH = 16;

export class InheritanceCycleError extends Error {
  constructor(readonly cycle: readonly string[]) {
    super(`inheritance cycle: ${cycle.join(" -> ")}`);
    this.name = "InheritanceCycleError";
  }
}

export class InheritanceDepthError extends Error {
  constructor(readonly chain: readonly string[]) {
    super(
      `inheritance chain exceeds ${String(MAX_INHERITANCE_DEPTH)} layers: ${chain.join(" -> ")} — ` +
        `this is almost always an authoring mistake rather than a deep hierarchy`,
    );
    this.name = "InheritanceDepthError";
  }
}

/**
 * Merges layers least-specific-first, recording provenance.
 *
 * Pure and total: it never throws on data, only on a malformed chain (handled by
 * {@link resolveChain} before this is reached).
 */
export function resolveLayers<T extends object>(
  layers: readonly Layer<T>[],
  strategies: MergeStrategies<T> = {},
): Resolved<T> {
  const value: Record<string, unknown> = {};
  const provenance: Record<string, FieldProvenance> = {};

  for (const layer of layers) {
    for (const key of Object.keys(layer.values)) {
      // `in` rather than an undefined check: those differ exactly when a layer means "clear this",
      // and treating an omitted key as an override would blank every field a narrow layer did not
      // restate.
      if (!(key in layer.values)) continue;

      const incoming = (layer.values as Record<string, unknown>)[key];
      const strategy = (strategies as Record<string, MergeStrategy | undefined>)[key] ?? "replace";
      const existing = provenance[key];

      if (strategy === "replace" || existing === undefined) {
        if (strategy !== "replace" && Array.isArray(incoming)) {
          value[key] = [...incoming];
        } else {
          value[key] = incoming;
        }
        provenance[key] = {
          source: layer.source,
          inherited: false,
          overrode: existing === undefined ? [] : [...existing.overrode, existing.source],
          strategy,
          ...(strategy === "replace" ? {} : { contributors: [layer.source] }),
        };
        continue;
      }

      // append / union — accumulate rather than supersede.
      const current = Array.isArray(value[key]) ? (value[key] as unknown[]) : [];
      const additions = Array.isArray(incoming) ? incoming : [incoming];
      const combined = strategy === "union" ? unionBy(current, additions) : [...current, ...additions];

      value[key] = combined;
      provenance[key] = {
        source: layer.source,
        inherited: false,
        overrode: existing.overrode,
        strategy,
        contributors: [...(existing.contributors ?? []), layer.source],
      };
    }
  }

  // A field whose winning layer is not the most specific one was inherited. Computed at the end so
  // "inherited" means "not set by the leaf", which is the question an operator is actually asking.
  const leaf = layers[layers.length - 1]?.source;
  for (const key of Object.keys(provenance)) {
    const entry = provenance[key];
    if (entry === undefined) continue;
    provenance[key] = { ...entry, inherited: entry.source !== leaf };
  }

  return {
    value: value as T,
    provenance,
    chain: layers.map((layer) => layer.source),
  };
}

/**
 * Walks an `extends` chain into an ordered layer list, least specific first.
 *
 * Refuses a cycle rather than recursing into one: `Simulation extends Production extends Simulation`
 * is an authoring error that would otherwise hang the process at boot, and a hang is far harder to
 * diagnose than a named cycle.
 */
export function resolveChain<T extends object>(
  leafId: string,
  lookup: (id: string) => { readonly extends?: string; readonly values: Partial<T> } | null,
): readonly Layer<T>[] {
  const chain: Layer<T>[] = [];
  const visited: string[] = [];

  let currentId: string | undefined = leafId;
  while (currentId !== undefined) {
    if (visited.includes(currentId)) {
      throw new InheritanceCycleError([...visited.slice(visited.indexOf(currentId)), currentId]);
    }
    visited.push(currentId);

    if (visited.length > MAX_INHERITANCE_DEPTH) throw new InheritanceDepthError(visited);

    const node = lookup(currentId);
    if (node === null) break;

    // Unshifted: `lookup` walks leaf → base, but merging must apply base → leaf.
    chain.unshift({ source: currentId, values: node.values });
    currentId = node.extends;
  }

  return chain;
}

/**
 * Explains one field: where its value came from and what it displaced.
 *
 * The deterministic answer to *"which override?"* and *"which inherited definition?"* (constraint
 * 10). Returns `null` for a field nothing supplied, which is itself the answer to *"why is this
 * empty?"*.
 */
export function explainField<T extends object>(
  resolved: Resolved<T>,
  field: keyof T & string,
): FieldProvenance | null {
  return resolved.provenance[field] ?? null;
}

/** Fields the leaf layer set itself — `overridden_rules` in the execution trace. */
export function overriddenFields<T extends object>(resolved: Resolved<T>): readonly string[] {
  return Object.keys(resolved.provenance)
    .filter((key) => resolved.provenance[key]?.inherited === false)
    .sort();
}

/** Fields taken from an ancestor — `inherited_rules` in the execution trace. */
export function inheritedFields<T extends object>(resolved: Resolved<T>): readonly string[] {
  return Object.keys(resolved.provenance)
    .filter((key) => resolved.provenance[key]?.inherited === true)
    .sort();
}

/**
 * De-duplicates by identity for primitives and by `id`/`key`/`name` for objects.
 *
 * Structural equality is deliberately not used: two validation rules with the same `id` are the
 * same rule restated, but two with identical bodies and different ids are two rules, and collapsing
 * those would silently drop one an author meant to add.
 */
function unionBy(current: readonly unknown[], additions: readonly unknown[]): unknown[] {
  const result = [...current];
  const identityOf = (item: unknown): unknown => {
    if (item === null || typeof item !== "object") return item;
    const record = item as Record<string, unknown>;
    return record["id"] ?? record["key"] ?? record["name"] ?? item;
  };

  const seen = new Set(result.map(identityOf));
  for (const addition of additions) {
    const identity = identityOf(addition);
    if (seen.has(identity)) {
      // Replace in place: a later layer restating an inherited entry means "use mine".
      const index = result.findIndex((item) => identityOf(item) === identity);
      if (index >= 0) result[index] = addition;
      continue;
    }
    seen.add(identity);
    result.push(addition);
  }

  return result;
}
