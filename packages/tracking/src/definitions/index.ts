// Area barrel. Extracted from the package barrel when it crossed the FF-CX-01 600-line budget:
// grouping exports by area keeps each list readable and makes the package barrel a table of
// contents rather than a wall. export * is safe here because FF-API-01 now resolves star
// re-exports through the TypeScript compiler, so every symbol behind this line is individually
// guarded (it was not, under the old regex extractor).
// --- Event Definition + Parameter Registries (P5.5) -----------------------
export type {
  ParameterType,
  PiiClassification,
  HashingPolicy,
  DestinationAllowance,
  ParameterDefinition,
  ParameterRegistryPort,
  ParameterRefusal,
} from "./parameter";
export {
  isDestinationAllowed,
  checkParameterForDestination,
  parametersToHash,
} from "./parameter";
export type {
  DeprecationState,
  EventTrigger,
  RetentionPolicy,
  SamplingPolicy,
  EventValidationRule,
  TransformationRule,
  EventDefinition,
  EventDefinitionRegistryPort,
  DefinitionDefect,
} from "./event-definition";
export {
  UNSAMPLEABLE_CATEGORIES,
  isSamplingSafe,
  isRetentionCoherent,
  validateDefinition,
  isSampledIn,
} from "./event-definition";
export type {
  ParameterUsage,
  DictionaryInput,
  DependencyNode,
  GraphDefect,
  DependencyGraph,
} from "./dictionary";
export {
  buildDictionary,
  parametersByClassification,
  destinationsReceiving,
  buildDependencyGraph,
  explainMissingPredecessors,
} from "./dictionary";

// --- Layered resolution + provenance (constraints 2, 5, 6, 9, 10) ---------
export type {
  Layer,
  MergeStrategy,
  MergeStrategies,
  FieldProvenance,
  Resolved,
} from "./resolution";
export {
  MAX_INHERITANCE_DEPTH,
  InheritanceCycleError,
  InheritanceDepthError,
  resolveLayers,
  resolveChain,
  explainField,
  overriddenFields,
  inheritedFields,
} from "./resolution";

// --- Destination Capability Matrix (constraint 3) -------------------------
export type {
  DestinationCapabilities,
  CapabilityQuery,
  CapabilityAnswer,
  CapabilityRegistryPort,
} from "./capability";
export { supports, destinationsFor } from "./capability";

// --- Transformation Metadata (declarative only; execution stays in delivery/mapping.ts) ---
export type {
  TransformCategory,
  TransformCost,
  TransformMetadata,
  TransformMetadataRegistryPort,
} from "./transformation-metadata";
export { BUILT_IN_TRANSFORM_METADATA, metadataFor, isSafeToRepeat } from "./transformation-metadata";

// --- Registry Graph (dependency visualization, backend only) --------------
export type {
  RegistryNodeKind,
  RegistryNodeRef,
  RegistryNode,
  RegistryEdgeKind,
  RegistryEdge,
  RegistryGraphDefect,
  RegistryGraph,
  LayerLookup,
  RegistryGraphInput,
} from "./registry-graph";
export { registryNodeKey, buildRegistryGraph, edgesFrom, edgesTo, reachableFrom } from "./registry-graph";
