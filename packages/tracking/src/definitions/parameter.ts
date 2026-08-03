/**
 * Parameter Registry (P5.5) — every tracking parameter as a first-class, versioned object.
 *
 * `email`, `phone`, `currency`, `value`, `content_ids`, `fbclid`, `order_id` — today each of these
 * is described implicitly, in several places: a mapping profile knows its wire name, the hashing
 * stage knows it is PII, the click-ID module knows its TTL, and a validator knows its shape. Nothing
 * can answer *"where is `currency` used?"* or *"which destinations receive `fbclid`?"* without a
 * repository-wide grep, and nothing prevents two events from describing the same parameter
 * differently.
 *
 * A Parameter is therefore declared **once**, here, and referenced by id everywhere else.
 *
 * ## These are registry entries, not a new registry
 *
 * Parameters are stored as `TrackingRegistryEntry` rows with `kind: "parameter"`, alongside
 * destinations, mapping profiles and rule sets. The Registry Engine already owns definition
 * storage, versioning and lifecycle (ADR-0027); Tracking is the execution layer. Adding a second
 * registry would be the duplication Art. 2 forbids, and the `kind` column is a free-text
 * discriminator, so new kinds need **no migration**.
 *
 * ## Why `hashingPolicy` lives here and hashing does NOT
 *
 * This is the load-bearing distinction in the file. A parameter *declares* whether it must be
 * hashed; the **PII hashing pipeline stage** is the only thing that ever *performs* a hash, exactly
 * once, after normalize → stitch → consent.
 *
 * `mapping.ts` deliberately has no hashing transform (see its `TransformFn` note) precisely so a
 * mapper cannot double-hash. Expressing hashing as a *policy on the parameter* rather than as a
 * *transform in the mapper* keeps that guarantee intact while making the intent declarative and
 * queryable: an operator can ask "which parameters are hashed for Meta?" without any mapper being
 * able to answer "this one, twice".
 *
 * Hashing before normalization destroys every match, and hashing twice is unrecoverable — the
 * second hash is indistinguishable from a legitimate first hash of a different value.
 */

import type { Expression } from "@platform/expression";

import type { DestinationKey } from "../delivery/destination";
import type { TransformName } from "../delivery/mapping";

/** The shape a parameter's value must take on the wire. */
export type ParameterType =
  | "string"
  | "number"
  | "integer"
  | "boolean"
  | "timestamp"
  | "enum"
  | "array"
  | "object";

/**
 * How sensitive the value is. Drives hashing, retention and destination eligibility.
 *
 * `identifier` is deliberately separate from `pii`: a `clientId` or `fbclid` identifies a *browser*,
 * not a person, and platforms expect it **opaque and unhashed**. Collapsing the two categories is
 * how `externalId` ends up hashed and every match silently fails.
 */
export type PiiClassification = "none" | "identifier" | "pii" | "sensitive_pii";

/**
 * Whether the PII hashing stage must hash this parameter.
 *
 * - `never` — send as-is. Correct for identifiers platforms treat as opaque.
 * - `required` — the hashing stage hashes it; forwarding it raw is a defect.
 * - `destination_dependent` — hashed only for destinations whose capability matrix says they expect
 *   a hashed value. Some APIs take a raw email over TLS and hash server-side; sending a hash to
 *   those yields a guaranteed non-match.
 */
export type HashingPolicy = "never" | "required" | "destination_dependent";

/** Where a parameter may be sent. `all` is explicit rather than implied by an empty list. */
export type DestinationAllowance = "all" | readonly DestinationKey[];

export interface ParameterDefinition {
  /** Stable registry id, e.g. `param.email`. Never reused, never renamed — references break. */
  readonly id: string;
  /** Canonical wire name, e.g. `email`. Mapping profiles rename it per destination. */
  readonly name: string;
  readonly type: ParameterType;
  /** Permitted values when `type` is `enum`. */
  readonly enumValues?: readonly string[];

  /**
   * Validation as a serializable expression (ADR-0053), never a function.
   *
   * Data rather than code so a parameter survives a JSONB round-trip, can be diffed between
   * versions, and can be evaluated identically in the Collector, the pipeline and a simulator.
   */
  readonly validator?: Expression;

  /**
   * Normalization applied before hashing, by name from the shared transform table.
   *
   * Referenced rather than redefined so the Parameter Registry and the mapping engine cannot drift
   * into two different ideas of what `lowercase` means.
   */
  readonly formatter?: TransformName;

  readonly hashingPolicy: HashingPolicy;
  readonly piiClassification: PiiClassification;

  /**
   * Destinations permitted to receive this parameter.
   *
   * A real control, not documentation: a `sensitive_pii` parameter restricted to two destinations
   * cannot be added to a third by editing a mapping profile, because routing checks the allowance.
   */
  readonly allowedDestinations: DestinationAllowance;

  readonly description: string;
  readonly examples?: readonly string[];
  /** Bumped when the parameter's meaning or shape changes. Independent of the registry version. */
  readonly schemaVersion: number;
  readonly deprecated?: { readonly since: string; readonly replacedBy?: string };
}

/** Read port over the Parameter Registry. Synchronous — resolution is on the hot path. */
export interface ParameterRegistryPort {
  resolve(id: string): ParameterDefinition | null;
  resolveVersion(id: string, version: number): ParameterDefinition | null;
  list(): readonly ParameterDefinition[];
}

/**
 * Why a parameter may not be sent to a destination.
 *
 * Returned rather than thrown so a simulator can show every problem at once instead of the first.
 */
export type ParameterRefusal =
  | { readonly code: "destination_not_allowed"; readonly parameterId: string; readonly destination: DestinationKey }
  | { readonly code: "unhashed_pii"; readonly parameterId: string; readonly destination: DestinationKey }
  | { readonly code: "parameter_unknown"; readonly parameterId: string }
  | { readonly code: "parameter_deprecated"; readonly parameterId: string; readonly replacedBy?: string };

/** Whether a destination is inside a parameter's allowance. */
export function isDestinationAllowed(
  parameter: ParameterDefinition,
  destination: DestinationKey,
): boolean {
  return parameter.allowedDestinations === "all" || parameter.allowedDestinations.includes(destination);
}

/**
 * Checks one parameter against one destination.
 *
 * `hashSupported` comes from the destination's capability matrix. A `required`-hash parameter bound
 * for a destination that cannot accept a hash is refused rather than downgraded to raw: silently
 * forwarding an unhashed email because the vendor "doesn't support hashing" is a privacy incident
 * wearing a compatibility excuse.
 */
export function checkParameterForDestination(
  parameter: ParameterDefinition,
  destination: DestinationKey,
  capabilities: { readonly supportsHashing: boolean },
): ParameterRefusal | null {
  if (parameter.deprecated !== undefined) {
    return {
      code: "parameter_deprecated",
      parameterId: parameter.id,
      ...(parameter.deprecated.replacedBy === undefined ? {} : { replacedBy: parameter.deprecated.replacedBy }),
    };
  }

  if (!isDestinationAllowed(parameter, destination)) {
    return { code: "destination_not_allowed", parameterId: parameter.id, destination };
  }

  const mustHash = parameter.hashingPolicy === "required";
  if (mustHash && !capabilities.supportsHashing) {
    return { code: "unhashed_pii", parameterId: parameter.id, destination };
  }

  return null;
}

/**
 * Parameters the PII hashing stage must hash for a given destination.
 *
 * The stage calls this instead of carrying its own list of field names, so adding a hashed parameter
 * is a registry row rather than a code change — which is the whole point of the registry.
 */
export function parametersToHash(
  parameters: readonly ParameterDefinition[],
  destination: DestinationKey,
  capabilities: { readonly expectsHashedUserData: boolean },
): readonly ParameterDefinition[] {
  return parameters.filter((parameter) => {
    if (!isDestinationAllowed(parameter, destination)) return false;
    if (parameter.hashingPolicy === "required") return true;
    if (parameter.hashingPolicy === "destination_dependent") return capabilities.expectsHashedUserData;
    return false;
  });
}
