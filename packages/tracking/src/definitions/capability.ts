/**
 * Destination Capability Matrix (P5.5, constraint 3) — queryable, not a lookup table.
 *
 * A static struct of booleans answers *"does Meta support hashing?"* and nothing else. The questions
 * the platform actually needs answered are compound and contextual:
 *
 * - *"Can this destination accept **this parameter**, given its hashing policy and PII class?"*
 * - *"Can it accept **this event**, given every parameter the definition requires?"*
 * - *"Which capability prevented this delivery?"* ← constraint 10
 *
 * So capabilities are exposed as {@link CapabilityQuery} → {@link CapabilityAnswer}, and **every
 * negative answer carries a reason**. That is the load-bearing decision in this file: a boolean
 * cannot explain itself, so a boolean matrix makes constraint 10 unimplementable no matter what is
 * built on top of it. Returning a reason at the point of decision is the only place the information
 * still exists.
 *
 * ## Why this lets plugins participate automatically
 *
 * A destination declares {@link DestinationCapabilities} as **data**, and queries are answered by
 * pure functions over that data. A plugin that registers a new destination gets every existing
 * query for free — including queries added later — because nothing dispatches on a known set of
 * destination keys. There is no `switch (destination)` anywhere in this module, and adding one
 * would defeat the whole design.
 */

import type { DestinationKey } from "../delivery/destination";
import type { EventDefinition } from "./event-definition";
import type { HashingPolicy, ParameterDefinition } from "./parameter";

/**
 * What a destination can do, declared as data.
 *
 * Open-ended by construction: `customMetadata` carries vendor-specific flags a plugin needs without
 * requiring this interface to grow a field for every integration — which is what would force a
 * core change on every plugin addition.
 */
export interface DestinationCapabilities {
  readonly destination: DestinationKey;

  readonly supportsHashing: boolean;
  /** True when the vendor expects user data pre-hashed; false when it hashes server-side. */
  readonly expectsHashedUserData: boolean;
  readonly supportsArrays: boolean;
  readonly supportsCustomParameters: boolean;
  readonly supportsOfflineEvents: boolean;
  readonly supportsUserData: boolean;
  readonly supportsItemData: boolean;
  readonly supportsRetry: boolean;
  readonly supportsDeduplication: boolean;
  readonly supportsConsent: boolean;
  readonly supportsBatch: boolean;
  readonly supportsReplay: boolean;

  /** Transform names the destination can accept, or `all`. */
  readonly supportedTransformations: "all" | readonly string[];
  /** PII classes the destination may receive at all. */
  readonly acceptedPiiClasses: readonly ParameterDefinition["piiClassification"][];
  readonly maxBatchSize?: number;
  readonly customMetadata?: Readonly<Record<string, unknown>>;
}

/** Every question the matrix can answer. Extend by adding a variant, never by adding a switch. */
export type CapabilityQuery =
  | { readonly kind: "parameter"; readonly parameter: ParameterDefinition }
  | { readonly kind: "event"; readonly definition: EventDefinition; readonly parameters: readonly ParameterDefinition[] }
  | { readonly kind: "hashing_policy"; readonly policy: HashingPolicy }
  | { readonly kind: "transformation"; readonly transform: string }
  | { readonly kind: "validation" }
  | { readonly kind: "replay" }
  | { readonly kind: "batch"; readonly size?: number }
  | { readonly kind: "offline" }
  | { readonly kind: "custom_metadata"; readonly key: string };

/**
 * The answer.
 *
 * A refusal names the capability responsible and states it in a sentence an operator can act on.
 * `capability` is machine-readable so the Explanation API can group by cause; `reason` is for the
 * human reading the inspector at 2am.
 */
export type CapabilityAnswer =
  | { readonly supported: true }
  | {
      readonly supported: false;
      readonly capability: string;
      readonly reason: string;
      /** Present when a single parameter is responsible, so the UI can link straight to it. */
      readonly parameterId?: string;
    };

const YES: CapabilityAnswer = { supported: true };

const no = (capability: string, reason: string, parameterId?: string): CapabilityAnswer => ({
  supported: false,
  capability,
  reason,
  ...(parameterId === undefined ? {} : { parameterId }),
});

/**
 * Answers one capability question.
 *
 * Pure. Every branch returns either `YES` or a named refusal — there is deliberately no `unknown`
 * or `maybe`, because an ambiguous capability answer would be resolved optimistically somewhere
 * downstream and that optimism is how unsupported data reaches a vendor.
 */
export function supports(
  capabilities: DestinationCapabilities,
  query: CapabilityQuery,
): CapabilityAnswer {
  switch (query.kind) {
    case "parameter":
      return supportsParameter(capabilities, query.parameter);

    case "event": {
      if (query.definition.replaySupported && !capabilities.supportsReplay) {
        return no("supportsReplay", `${capabilities.destination} cannot replay, but ${query.definition.name} requires replay support`);
      }
      if (query.definition.consentRequirements.length > 0 && !capabilities.supportsConsent) {
        // A destination that cannot express consent must not receive an event that requires it —
        // forwarding anyway would honour the letter of routing while breaking the actual guarantee.
        return no("supportsConsent", `${query.definition.name} requires consent purposes that ${capabilities.destination} cannot honour`);
      }
      // Every required parameter must be acceptable; an optional one that is not is not fatal.
      const required = new Set(query.definition.requiredParameters);
      for (const parameter of query.parameters) {
        if (!required.has(parameter.id)) continue;
        const answer = supportsParameter(capabilities, parameter);
        if (!answer.supported) return answer;
      }
      return YES;
    }

    case "hashing_policy": {
      if (query.policy === "never") return YES;
      return capabilities.supportsHashing
        ? YES
        : no("supportsHashing", `${capabilities.destination} does not accept hashed values`);
    }

    case "transformation":
      return capabilities.supportedTransformations === "all" ||
        capabilities.supportedTransformations.includes(query.transform)
        ? YES
        : no("supportedTransformations", `${capabilities.destination} does not accept the "${query.transform}" transformation`);

    case "validation":
      return YES;

    case "replay":
      return capabilities.supportsReplay
        ? YES
        : no("supportsReplay", `${capabilities.destination} does not support replay`);

    case "batch": {
      if (!capabilities.supportsBatch) {
        return no("supportsBatch", `${capabilities.destination} does not accept batched events`);
      }
      const max = capabilities.maxBatchSize;
      if (query.size !== undefined && max !== undefined && query.size > max) {
        return no("maxBatchSize", `${capabilities.destination} accepts at most ${String(max)} events per batch, asked for ${String(query.size)}`);
      }
      return YES;
    }

    case "offline":
      return capabilities.supportsOfflineEvents
        ? YES
        : no("supportsOfflineEvents", `${capabilities.destination} does not accept offline conversions`);

    case "custom_metadata":
      return capabilities.supportsCustomParameters && capabilities.customMetadata?.[query.key] !== undefined
        ? YES
        : no("supportsCustomParameters", `${capabilities.destination} declares no custom metadata "${query.key}"`);
  }
}

/** Parameter eligibility, factored out because both the `parameter` and `event` queries need it. */
function supportsParameter(
  capabilities: DestinationCapabilities,
  parameter: ParameterDefinition,
): CapabilityAnswer {
  if (!capabilities.acceptedPiiClasses.includes(parameter.piiClassification)) {
    return no(
      "acceptedPiiClasses",
      `${capabilities.destination} does not accept ${parameter.piiClassification} data (${parameter.name})`,
      parameter.id,
    );
  }

  if (parameter.hashingPolicy === "required" && !capabilities.supportsHashing) {
    // Never downgraded to raw. Sending an unhashed email because the vendor "doesn't support
    // hashing" is a privacy incident wearing a compatibility excuse.
    return no("supportsHashing", `${parameter.name} must be hashed and ${capabilities.destination} cannot accept a hash`, parameter.id);
  }

  if (parameter.type === "array" && !capabilities.supportsArrays) {
    return no("supportsArrays", `${parameter.name} is an array and ${capabilities.destination} does not accept arrays`, parameter.id);
  }

  if (parameter.piiClassification !== "none" && !capabilities.supportsUserData) {
    return no("supportsUserData", `${parameter.name} is user data and ${capabilities.destination} does not accept user data`, parameter.id);
  }

  return YES;
}

/** Read port over declared capabilities — a registry kind like every other definition. */
export interface CapabilityRegistryPort {
  resolve(destination: DestinationKey): DestinationCapabilities | null;
  list(): readonly DestinationCapabilities[];
}

/**
 * Destinations that can accept an event, and why each rejection happened.
 *
 * Returns both sides. Reporting only the eligible set would make *"why did this not go to
 * Pinterest?"* unanswerable — the same reason the router records `rule_not_matched` exclusions
 * instead of silently dropping them.
 */
export function destinationsFor(
  registry: CapabilityRegistryPort,
  definition: EventDefinition,
  parameters: readonly ParameterDefinition[],
): {
  readonly eligible: readonly DestinationKey[];
  readonly excluded: readonly { readonly destination: DestinationKey; readonly answer: CapabilityAnswer }[];
} {
  const eligible: DestinationKey[] = [];
  const excluded: { destination: DestinationKey; answer: CapabilityAnswer }[] = [];

  for (const capabilities of registry.list()) {
    const answer = supports(capabilities, { kind: "event", definition, parameters });
    if (answer.supported) eligible.push(capabilities.destination);
    else excluded.push({ destination: capabilities.destination, answer });
  }

  return {
    eligible: [...eligible].sort(),
    excluded: [...excluded].sort((a, b) => (a.destination < b.destination ? -1 : 1)),
  };
}
