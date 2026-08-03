# Lumo Engineering Constitution

> **The highest law of this repository.** Every sprint, ADR, package, service, app, API, migration, and
> line of code must comply. A violation is an **Architecture Violation**. This document consolidates and
> supersedes the constitution fragments previously spread across sprint prompts and memory; where a rule
> already lives in an ADR or architecture doc, this document **references** it rather than restating it.
>
> **Precedence:** Constitution → ADRs → Architecture docs (`docs/architecture/*`) → Sprint designs →
> code. A lower authority never overrides a higher one. Changing this document is a **Level‑3** action
> (see [AI Engineering Rules](02-ai-engineering-rules.md)) and requires an ADR.

---

## 1. Vision, Mission, Philosophy

- **Vision.** A Shopify‑class, multi‑tenant commerce platform that is the fastest, safest, cleanest, most
  scalable, and most maintainable in its class.
- **Mission.** Ship production‑grade capability continuously without accruing architectural debt — every
  increment additive, tested, and reversible.
- **Core philosophy.** Correctness and clarity over cleverness; one canonical definition of every fact
  and formula; explicit over implicit; deterministic over ad‑hoc; boring, proven patterns over novelty.

### Priority order (strict)
Every decision optimizes, in this order, and a lower priority never compromises a higher one:

1. **Correctness** 2. **Security** 3. **Performance** 4. **Scalability** 5. **Architecture Integrity**
6. **Reuse** 7. **Maintainability** 8. **Developer Experience**

### Domain philosophies (canonical statements; specifics live in the referenced docs)
- **Architecture** — modular monolith with strangler extraction (ADR‑0001); bounded contexts own their
  domain; nothing reaches across a boundary except through published contracts.
- **Engineering** — Clean/Hexagonal architecture: `domain ← application ← infrastructure`; the domain is
  pure and has no framework, DB, or transport dependency.
- **DDD** — aggregates, value objects, domain events, repositories as ports; invariants enforced inside
  aggregates; cross‑context references are bare ids, never foreign keys (ADR‑0001, D‑002).
- **Event‑driven / CQRS** — state changes emit domain events; integration events are published through
  the **transactional outbox** in the same transaction as the state change (ADR‑0003/0004/0005); reads
  are served by read models, never by querying another context.
- **Security** — Zero Trust, least privilege, secure‑by‑default, defense‑in‑depth, immutable WORM audit,
  Vault‑only secrets (ADR‑0007/0009/0022/0023, `docs/architecture/14`, `docs/architecture/27`).
- **Performance** — edge/cache first, background/async, no N+1, no duplicated queries, bounded query cost,
  materialized read models; storefront performance is never sacrificed (`docs/architecture/15`).
- **AI** — AI **proposes only**; deterministic rules enforce. AI never writes business data; a proposal
  is advisory and carries an explicit "not applied" marker (ADR‑0019).
- **Quality / Testing / Documentation** — production‑grade only; no placeholders/TODO/fake logic; every
  unit offline‑testable; infra‑dependent tests **honestly gated**, never faked; decisions are documented.
- **Backward compatibility** — everything additive; public contracts do not break without an ADR.
- **Future scalability** — new metrics/dimensions/events/read‑models/contexts are additive; no core change.

---

## 2. Non‑negotiable rules (the 21 Articles)

> These are the consolidated, canonical rules. They previously appeared across multiple sprint prompts;
> this is the single source of truth. Automated enforcement is catalogued in
> [Engineering Fitness Functions](03-engineering-fitness-functions.md).

1. **Search before create.** Before creating any reusable unit (function, service, VO, DTO, event, repo,
   mapper, util, component, formula, validation), search the whole repo (apps/packages/services/docs) for
   similar names **and** logic. Report `Existing implementation: YES/NO` + location + reason.
2. **Zero duplication / single source of truth.** Business logic, formulas, calculations, validators,
   helpers, converters, mappers, metrics, repositories, services, events, DTOs, and SDKs exist **exactly
   once** — **even if the names differ**. Duplication is a bug. Detection is **structural, not textual**:
   token‑level clone detection (`pnpm dup`, jscpd) catches renamed copies below the ratcheted threshold,
   and the semantic layer guarantees one canonical definition per metric/ratio (D‑064). Deeper
   structural/semantic duplication (e.g. two differently‑named functions computing the same formula) that
   evades token matching is caught in review (Rule‑1 search + the AI Self‑Audit) — the executable part is
   enforced by `pnpm dup`; the remainder is a documented review responsibility.
3. **Value‑driven change.** Change only for: Security · Performance · Scalability · Correctness · Bug fix ·
   Architecture · Removes duplication · Required feature. Otherwise, do not touch the code.
4. **Stability first.** Do not rewrite stable code except for the Rule‑3 reasons.
5. **No over‑engineering.** No plugin systems / dynamic factories / strategy patterns / event buses /
   generic abstractions without a real, current requirement.
6. **Performance first.** Protect bundle, CPU, memory, rendering, Core Web Vitals, DB queries, network.
7. **Security first.** Comply with Zero Trust, least privilege, Security SDK, Vault, WORM audit, MFA/step‑up,
   policy engine. Security is never optional.
8. **Type safety.** No `any`, `ts-ignore`, `ts-expect-error`, or `eslint-disable` without explicit approval.
9. **Tests.** Every feature has unit + integration tests; infra tests are honestly gated; never fake green.
10. **Clean code.** Remove dead code, unused imports, duplicate logic, temp/experimental files each milestone.
11. **Architecture first.** Never violate ADRs, bounded contexts, layering, dependency rules, or domain
    ownership. On conflict: **STOP, explain, propose the correct solution.**
12. **Production quality.** No placeholders, fakes, temporary business logic, or half‑finished code.
13. **Architectural ROI.** Never a low‑value, high‑risk refactor.
14. **Max refactor scope.** A refactor touching **>3 packages or >10 files** → STOP, write an Architecture
    Improvement Proposal, continue the approved sprint.
15. **Finish the current sprint first.** A better idea mid‑sprint → record as a Future Improvement; don't switch.
16. **Frozen‑context policy.** Do **not** modify a frozen context for cosmetics/readability/minor‑duplication/
    preference. **May** modify immediately (no approval) only for: Security · Correctness · Critical
    Performance · Architecture Violation.
17. **Quality gate before "done".** Architecture intact · no duplicated logic · no security regression · no
    performance regression · tests pass or honestly gated · no undocumented tech debt · no dead code.
18. **Autonomy levels.** Classify every change L1 (auto‑execute) / L2 (notify‑only) / L3 (approval) — see
    [AI Engineering Rules §2](02-ai-engineering-rules.md).
19. **Never lose momentum.** If one task needs approval, isolate it, finish every independent task, produce
    a short Approval Request, continue.
20. **Efficiency.** Build independent tasks in parallel; batch related changes; reuse infra; avoid needless
    repo‑wide refactors.
21. **Decision log.** Every milestone report records: chosen solution, alternatives rejected, risks,
    tradeoffs, future improvements.

---

## 3. Definitions (canonical vocabulary)

- **Done** — Rule‑17 quality gate passes and the milestone's Definition of Complete is met.
- **Ready** — the work has a clear owner, a value justification (Rule 3), and no unresolved Level‑3 blocker.
- **Complete** — all in‑scope tasks implemented + tested (or honestly gated) + documented; report produced.
- **High quality** — correct, secure, performant, additive, minimal, one‑source‑of‑truth, fully typed.
- **Breaking change** — any change to a **public API/contract, event schema, bounded‑context ownership, or
  ADR decision** that an existing consumer could observe. Always Level‑3.
- **Technical debt** — any knowingly‑deferred correctness/clarity cost; must be documented, never silent.
- **Refactoring** — behavior‑preserving change justified by Rule 3, bounded by Rule 14.
- **Feature** — additive capability delivered end‑to‑end with tests and a report.
- **Module** — a cohesive unit within a package/context.
- **Context (bounded context)** — a `services/<name>` package (`@platform/<name>`) owning a domain, its
  aggregates, read models, and events. Contexts never share a database schema or import each other.
- **Shared package** — a `packages/<name>` (`@platform/<name>`) with cross‑cutting, domain‑agnostic code.
- **Public API** — anything a package **exports** (its `src/index.ts` barrel), any HTTP `RouteDefinition`,
  any published integration event schema.
- **Internal API** — module‑private code not exported from the package barrel.

---

## 4. Structural rules (reference the owning ADR/doc for specifics)

- **Dependencies & layering.** `domain` imports nothing platform‑specific; `application` imports `domain` +
  ports; `infrastructure` implements ports; apps compose. Packages must never import apps. Ports live in
  `@platform/contracts`/domain repositories (ADR‑0002).
- **Imports & context boundaries.** No cross‑context imports. A context consumes another's data only via
  its **read models / integration events**, referenced by **bare id** (ADR‑0001, D‑002). See `docs/
  architecture/22-context-map.md`.
- **Package boundaries.** Business logic lives in a context; cross‑cutting, domain‑agnostic mechanism lives
  in a shared package. Never duplicate a shared mechanism inside a context.
- **Naming.** See [Repository Bible §Conventions](05-repository-bible.md).
- **Events.** Domain events are pure (no publishing) and PII‑free (ADR‑0006); integration events use the
  tenant‑ready envelope (ADR‑0004), the `<context>.<aggregate>.<event>` type contract (enforced by
  `@platform/domain-events` `topicFor`), and are written through the outbox in the aggregate's transaction
  (ADR‑0003/0005). Catalogue: `docs/architecture/20-events-catalog.md`.
- **Read models.** Read‑model‑only across contexts; Analytics never mutates a business context (D‑064).
- **Write models.** Aggregates enforce invariants; ledgers and historical records are **append‑only**
  (ADR‑0013, ADR‑0024); corrections are reversing entries; historical costs/rates never change.
- **AI.** Proposes‑only (ADR‑0019).
- **Testing.** Offline unit tests + gated integration tests (`DATABASE_URL_TEST`, `CLICKHOUSE_URL_TEST`).
- **Versioning.** Definitions (metrics/dimensions) and aggregates are versioned; integration events carry
  `eventVersion`; changes are additive.
- **Performance / Security / Observability / Feature Flags / Multi‑tenancy** — governed by
  `docs/architecture/{15,14,27,13,12,08}` and ADR‑0008 (tenant scoping on every row + query).
- **Migrations / Persistence.** Per‑context PostgreSQL schema; no cross‑context FKs (D‑002); expand‑only,
  hand‑authored SQL where Prisma can't express it; ClickHouse for analytical read models (`docs/
  architecture/03`, `10`, `15`).
- **Analytics.** One canonical definition per metric in the semantic layer (`@platform/analytics`,
  D‑064/D‑065); ratios computed once; read‑model‑only.
- **Finance.** Immutable double‑entry ledger; non‑negative `Money` (D‑030) + signed `Balance`; historical
  COGS/FX immutable; AI forecasts proposes‑only (ADR‑0024, D‑075).

---

## 5. Processes

- **Decision making.** Prefer the option that minimizes long‑term technical debt while maximizing
  maintainability. Record it (Rule 21).
- **Architecture change / ADR process.** A change to a frozen decision, public contract, context boundary,
  or a new context requires an **ADR** (`docs/architecture/adr/`, use `TEMPLATE.md`) and a `DECISIONS.md`
  entry. Design‑only until approved; then implement additively.
- **Review process.** Every change is reviewed against the Rule‑17 quality gate and the fitness functions.
- **Definition of Done / Ready / Complete** — see §3.

---

## 6. Amendment

This Constitution changes only via ADR (Level‑3). Amendments are additive where possible; contradictions
are resolved in favor of the higher priority in §1. All governance documents cross‑reference this one as
the root authority (see [Governance Index](06-governance-index.md)).
