// Area barrel — see rowser/index.ts for why the package barrel delegates to these.
// --- ExecutionPlan + Planner (constraints 1, 2, 3, 9, 10) -----------------
export type {
  PlanVersions,
  PlannedParameter,
  PlannedDestination,
  PlannedStage,
  ExecutionPlan,
  PlanIntegrity,
  StageCondition,
} from "./plan";
export {
  EXECUTION_PLAN_VERSION,
  PLANNABLE_STAGES,
  fingerprintPlan,
  freezePlan,
  serializePlan,
  verifyPlan,
} from "./plan";
export type { PlanningDeps, PlanDefect, PlanResult } from "./planner";
export { plan } from "./planner";

// --- ExecutionTrace (constraints 7, 8) ------------------------------------
export type {
  TraceValue,
  TraceDetail,
  TraceReasonCode,
  TraceNote,
  TraceStatus,
  TraceNodeKind,
  TraceNode,
  ExecutionTrace,
} from "./trace";
export {
  EXECUTION_TRACE_VERSION,
  TRACE_SECTIONS,
  DESTINATION_SECTIONS,
  walkTrace,
  nodeAt,
  nodesOfKind,
  notesWithCode,
  allNotes,
  ancestryOf,
  fingerprintTrace,
} from "./trace";
export type { TraceDetailKey } from "./trace";
export { TRACE_DETAIL_KEYS, detailString } from "./trace";
// `TraceClock` is the one type from trace-builder.ts that IS public: `ExecutionContext.clock` is
// typed with it, so a caller assembling a context needs the shape. `TraceBuilder`/`startTrace`/
// `TraceNodeBuilder`/`NoteInput`/`TraceBuilderInput` stay internal on purpose — they are the mutation
// API a trace is built through, and the module's own contract is "nothing outside this file
// constructs a TraceNode". Exporting them here would let any caller hand-fabricate a trace that
// never went through `execute()`, which is exactly the fabricated-record risk the whole design
// exists to prevent. `executor.ts`/`executor-destinations.ts` import them directly from
// `./trace-builder`, which is the correct, package-internal way to reach them.
export type { TraceClock } from "./trace-builder";

// --- Explanation API (constraint 8) ---------------------------------------
export type {
  ExplanationQuestion,
  ExplanationFinding,
  AnsweredExplanation,
  UnansweredExplanation,
  Explanation,
} from "./explanation";
export { QUESTION_CODES, ask, unselectedDestinations, traceMatchesPlan } from "./explanation";

// --- Pipeline Executor (constraints 4, 7, 9, 10) --------------------------
export type {
  ExecutionSendRequest,
  ExecutionTransportPort,
  ExecutionContext,
  ExecutionResult,
} from "./execution-context";
export type { DestinationOutcome } from "./executor-destinations";
export { execute } from "./executor";
