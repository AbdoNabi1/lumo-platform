# ADR-0053 — Engine Kernel: `@platform/expression` and `@platform/rules`

- **Status:** Accepted
- **Date:** 2026-07-19
- **Phase:** P0 kernel (drafted at P5; the Architecture Freeze scheduled it before P1 code)
- **Supersedes/relates:** required by `PLATFORM_ARCHITECTURE_FREEZE.md` (Engine Kernel, 16-engine Platform
  Kernel) and `ARCHITECTURE_VISION_REPORT.md` §B headline decision 1. Consumed first by ADR-0032 (Universal
  Event & Tracking Platform). Future migration targets: ADR-0023 (Security policy evaluation), the Analytics
  semantic layer (D-064). Relates to ADR-0027 (Registry Engine, the sibling meta-pattern).

## Context

The Architecture Freeze names the Engine Kernel a P0 to be ratified **before P1 code**, and the Vision Report
calls a forked condition language _the #1 duplication risk_ on the platform. It was never drafted. P1–P4
shipped without it, and two condition evaluators now exist independently, each **inside a bounded context**:

| Evaluator                   | Location                                                | Domain                        |
| --------------------------- | ------------------------------------------------------- | ----------------------------- |
| `ExpressionEvaluator`       | `services/analytics/src/engine/expression-evaluator.ts` | arithmetic over metric values |
| `PolicyExpressionEvaluator` | `services/security/src/domain/policy-expression.ts`     | boolean policy fragments      |

P5's destination router needs conditional routing (`IF value > 1000 → Meta, TikTok; skip Pinterest`).
`@platform/tracking` may import neither evaluator — a platform package importing a bounded context inverts
the layering, and context-to-context imports violate D-002. The remaining options were to fork a **third**
evaluator inside tracking, or to finally ratify the kernel. Every future consumer compounds the choice:
promotions, pricing, automation, entitlements, segments and experimentation all need conditions, and each one
that forks makes consolidation harder.

## Decision

1. **`@platform/expression` — the only boolean expression engine on the platform.** A serializable
   expression AST plus a pure evaluator. It is the single place a condition is expressed and evaluated;
   **no context may implement its own expression evaluator again.**

2. **`@platform/rules` — rule and rule-set evaluation built on it.** A `Rule` pairs a condition
   (an `Expression`) with an opaque, caller-defined outcome; a `RuleSet` orders rules by priority and
   evaluates them `first_match` or `all_matches`. The kernel knows nothing about what an outcome _means_ —
   routing decisions, policy effects and segment membership are all the caller's types.

3. **Kernel guarantees, enforced structurally rather than documented.** The evaluator is **pure,
   deterministic, side-effect free and total**: identical `(expression, context)` inputs always yield an
   identical result. There is **no I/O, no network, no database, no clock, no randomness, and no runtime
   reflection** — the packages depend only on `@platform/types` and import nothing else, so the guarantee is
   visible in the dependency graph. Both packages are browser- and server-compatible: no Node built-ins, no
   runtime globals.

4. **Sandbox safety by construction, not by trust.** Expressions are **data, never code** — there is no
   `eval`, no function construction, and no user-supplied callback. Two hard limits bound evaluation cost:
   maximum AST **depth** and maximum **node count**, both checked before evaluation, so a hostile or
   generated expression cannot exhaust the stack. **Regular expressions are deliberately excluded** from the
   comparison operators: a merchant-authored pattern is an unbounded ReDoS surface, and `contains` /
   `starts_with` / `ends_with` cover the real routing cases.

5. **Versioned and serializable.** `EXPRESSION_LANGUAGE_VERSION` is exported and stamped on a serialized
   `ExpressionDocument`. Expressions round-trip through JSON with no loss, which is what lets a rule be
   stored in the Registry Engine, edited in an admin surface, replayed against historical events, and
   diffed across versions.

6. **Failure is explicit, never coerced.** Evaluation returns a `Result`; a missing reference, a type
   mismatch or a breached limit is a typed error, not a silent `false`. A rule that cannot be evaluated must
   not be indistinguishable from a rule that evaluated to "no" — for a consent- or spend-gating rule those
   two outcomes have very different consequences.

7. **Migration is deliberate and deferred.** Security's `PolicyExpressionEvaluator` and Analytics'
   `ExpressionEvaluator` are **left untouched** by this ADR. Both are frozen-context code (Constitution
   Rule 16) serving working behaviour, and Analytics' evaluator is _arithmetic_ — a different concern from
   boolean conditions. Each migrates later, behaviour-preserving, under its own change; this ADR forbids new
   forks rather than mandating an immediate rewrite. Consolidating them now would be a >3-package refactor
   (Rule 14) with no current requirement (Rule 5).

## Consequences

- The platform gets one condition language. Tracking's rule engine, and every later consumer (promotions,
  pricing, automation, entitlements, segments, experimentation), composes it instead of forking.
- Rules become **configuration**: serializable, versionable, registry-storable, admin-editable and replayable
  — which is what makes "no code deployment to change routing" achievable rather than aspirational.
- Two evaluators remain in contexts until migrated, so the repo is temporarily at three implementations. This
  is recorded, bounded and deliberate; the fitness function forbids a fourth.
- Excluding regex means a genuine future need for pattern matching requires an ADR amendment with an explicit
  ReDoS mitigation (timeouts or a linear-time engine), rather than arriving unnoticed.
- The kernel cannot express anything requiring I/O — no "look up the customer's order count" inside a
  condition. Such facts must be **enriched into the evaluation context first**, which keeps evaluation
  deterministic and replayable, and is the intended trade.
