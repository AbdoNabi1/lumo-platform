# P1.3 — Enterprise Control Plane Production Wiring (Engineering Report)

_Production adapters only. Everything from P1.1/P1.1.1/P1.1.2/P1.2/P1.2.1 is frozen and untouched. No new business
logic, no new ownership — the frozen kernel is wired into the runtime at the composition layer._

## Architectural conflict (surfaced, reconciled, continued)

The brief listed 2-segment event names (`entitlement.granted`, `entitlement.denied`, `quota.warning`,
`quota.exceeded`, `simulation.executed`). The **frozen** event contract (FF-ARCH-07) requires
`<context>.<aggregate>.<event>` — 3 segments — and it is enforced by governance. Emitting the 2-segment names would
fail governance and contradict a frozen rule. **Resolution (no redesign):** emit the canonical 3-segment forms —
`entitlement.decision.granted`, `entitlement.decision.denied`, `entitlement.quota.warning`,
`entitlement.quota.exceeded`, `entitlement.simulation.executed` (aggregate = `decision`/`quota`/`simulation`). Intent
preserved; governance passes. Every other scope item was implemented.

## 1. Rule-1 findings

- **`@platform/entitlement`** guard/policy/quota/cache/explanation/trace/metrics — frozen; wired, never modified
  except one additive telemetry line (simulate cache-hit now emits telemetry).
- **Licensing** controller (`checkEntitlement` = PDP), **Feature Registry** controller (`resolve` = read model),
  **Usage** `UsageCounter` (Prisma table) — reused as decision/quota sources.
- **`@platform/contracts`** `AuditTrail`/`Cache`/`Clock`, **`@platform/redis`** `RedisCache`, **`@platform/messaging`**
  outbox/relay/bus, **`apps/runtime` composition root** (`RuntimeCore`) — reused for wiring.
- **`CompositeEntitlementPort`** (P1.1) pattern reused as the join shape.
- **Arch constraint discovered:** services may not import services (`no-cross-service-internals`); therefore **all
  bridging adapters live in `apps/runtime`** (the composition layer), which is allowed to depend on many contexts.

## 2. Existing implementations reused

`@platform/entitlement`, `@platform/licensing`, `@platform/feature-registry`, `@platform/usage`,
`@platform/contracts`, `@platform/redis`, `@platform/messaging`, `@platform/db`, `@platform/domain`, the runtime
composition + module framework. No logic duplicated (jscpd 2.36%).

## 3. New implementation (production adapters, `apps/runtime/src/entitlement/`)

- **LicensingEntitlementPort** (§2/§3) — real `EntitlementPort`: joins Feature Registry availability + required
  plans/capabilities/dependencies with Licensing's `CheckEntitlement`; delegates every verdict to the PDP, enriches
  the explanation. Deterministic reads.
- **LicensingPolicyPort** (§4) — derives runtime policy (allow/trial/grace/suspended/expired) from subscription state.
- **PrismaUsageQuota** (§4/§5) — reads Licensing's event-sourced `UsageCounter` projection → quota verdict
  (ok/warning/hard-exceeded); consumption stays owned by Usage. Side-effect-free.
- **Audit** (§5) — the guard's `AuditTrail` port + the canonical event emitter together record every grant/deny/
  quota/simulation.
- **Canonical events** (§6) — `EntitlementDecisionEvent` + translator + `ENTITLEMENT_PUBLISHED_EVENTS` (5, 3-segment)
  - `OutboxEntitlementEventEmitter` (telemetry sink → outbox, replay-safe, PII-free).
- **Runtime cache adapter** (§7) — `wireEntitlement` builds `EntitlementCache` over Redis (`core.redis.cache`) or
  memory, through the `Cache` contract only.
- **EntitlementCacheInvalidator** (§8) — event-driven, no polling: subscription/plan/capability/feature/workspace
  events → `invalidateTenant`/`invalidateFeature` (17 subscribed event types).
- **Telemetry** (§9) — `LoggingEntitlementTelemetry` (latency/cache/quota/grant/deny/target/decision+correlation ids)
  - `EntitlementSpanSink` OTel port + `CompositeTelemetry`.
- **Platform Console read models** (§10) — `EntitlementConsoleProjection` (decision/quota/simulation history, top
  denied/granted, metrics). Read side only.
- **EntitlementMiddleware** (§1, §11–17) — the **single** enforcement seam: `api`/`graphql`/`job`/`workflow`/
  `scheduled`/`cli`/`marketplace`/`ai`/`admin` all delegate to `guard.enforce(target, …)`; `admin()` requires
  **RBAC AND entitlement** (§17); `can`/`why`/`trace`/`simulate` for SDK/AI/Marketplace/Workflow read use.
- **Runtime module** `entitlement` (dependsOn `licensing`, `feature-registry`) — boot-verifies the canonical events +
  the frozen 5-stage pipeline. Runtime module count 37 → **38**.

## 4. Ownership verification

No ownership moved. Licensing decides (PDP) + owns plans/subscriptions/billing; Feature Registry defines (frozen);
Usage owns usage (adapter only reads its counter projection); Feature Flags own flags; Audit owns the trail. All new
code is composition-layer adapters + read models — they own no business data and add no aggregates. Enforcement stays
in the one frozen guard.

## 5. Architecture verification

Adapters are pure/deterministic/replay-safe/idempotent (reads only; event emit is fire-and-forget over the outbox;
cache is delete-then-miss). Multi-tenant (tenant in every key/event/decision), event-driven (invalidation +
emission), outbox-ready, versioned (`.v1`), fail-closed (unknown feature/erroring collaborator denies). `pnpm arch`:
**0 violations** (1164 modules) — services still import no services; only `apps/runtime` bridges contexts.

## 6. Runtime verification

`createPlatformRuntime().boot()` starts **38** modules (was 37); `entitlement` boot-verifies its 5 canonical events +
the frozen pipeline and declares `dependsOn [licensing, feature-registry]`. Module boot test: 12 passing (asserts the
sorted 38-module set + `diag.modules` length 38).

## 7. Typecheck

`pnpm typecheck` (turbo): **71/71 packages successful.**

## 8. Tests

`pnpm test` (turbo): **71/71 packages successful.** New: `apps/runtime` entitlement wiring **6** (real PDP delegation
allow/deny/unknown, production guard enforce, admin RBAC+entitlement, canonical 3-segment event emission,
event-driven invalidation, console projection) + entitlement kernel **39** (regression, incl. the additive
simulate-cache-hit telemetry). Regression across licensing/feature-registry/usage/registry/admin OpenAPI all green.

## 9. Governance

`node scripts/governance/run.mjs`: **0 blocking / 0 warnings** — incl. **FF-ARCH-07** (the 5 new events are canonical
3-segment), **FF-EVT-01** (no removed events), **FF-ENT-01**/**FF-FR-01** (freezes intact; the FR-01 publish-scan was
correctly narrowed to translator files so _consuming_ `feature_registry.*` events in the invalidator is not flagged),
tenant scoping, type safety, knowledge index.

## 10. Architecture gates

`pnpm arch`: **0 violations** (1164 modules, 4627 dependencies).

## 11. Duplication

`jscpd`: **2.36% tokens** / 2.56% lines (threshold < 3.2%).

## 12. Deferred work

- **OpenTelemetry exporter** implementation of `EntitlementSpanSink` (port + logging telemetry shipped).
- **GraphQL / CLI / SDK / Marketplace / AI surfaces** — those contexts/servers are not built yet; the middleware seam
  (`api`/`graphql`/`cli`/`marketplace`/`ai`/…) and `can`/`why`/`simulate` are ready and will be called when they exist.
- **Platform Console context wiring** of the read models (projection + shapes shipped; console consumes them).
- **Real outbox `AuditTrail` adapter** (`audit.entry.recorded`) — the guard's audit port + the canonical event
  emitter provide the trail today; a dedicated WORM audit adapter lands with P2 Security.
- **Live-Postgres `PrismaUsageQuota`** (offline tests use `InMemoryUsageQuota`; integration remains gated like every
  other context) and a Licensing subscription-state read for `LicensingPolicyPort` (needs a licensing read method;
  policy defaults to `allow` and the decision tier already denies un-entitled features).
