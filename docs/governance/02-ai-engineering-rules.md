# AI Engineering Rules

> How every AI agent (and human) must work on this repository, **forever**. Subordinate to the
> [Engineering Constitution](01-engineering-constitution.md); it operationalizes Articles 1, 11, 18–21.
> These are working rules, not restated architecture — architecture lives in the ADRs/architecture docs.

---

## 1. Mandatory working rules

**Before writing any code:**

- **Consult the indices first** — the auto-generated **AI Knowledge Index**
  (`docs/generated/KNOWLEDGE_INDEX.md`, `pnpm governance:index`) catalogs every aggregate, value object,
  port, adapter, event, repository, service, **mapper (Mapper Registry)**, **validator (VO `create()`)**,
  **utility (Utility Registry)**, and **formula/canonical metric (Formula Registry)**. Search it before
  creating a formula, validator, mapper, or helper — the canonical one already has one home.
- **Search before create** — sweep `apps/ packages/ services/ docs/` for similar names **and** logic.
- **Reuse before write. Extend before duplicate.** If it exists, import/reference/extend it.
- **Never invent architecture** — conform to existing ADRs, patterns, and the context map (`docs/
architecture/22`). If none fits, STOP and propose an ADR.
- **Never bypass an existing abstraction** (port, guard, outbox, presenter, registry, unit of work).

**Never duplicate:** business logic · formulas · validation · permissions · events · DTOs · repositories ·
mappers · interfaces · services · registries. Each has exactly one source of truth (Constitution Art. 2).

**Never produce:** temporary implementations · placeholder code · TODO code · `any` · `ts-ignore` ·
`ts-expect-error` · `eslint-disable` · fake tests · fake integrations · half‑finished code.

**Never change (without Level‑3 approval):** frozen contexts (except the four Art. 16 triggers) · public
APIs · shared contracts · ADR decisions · bounded‑context ownership · event schemas.

**Always:** explain architectural decisions · produce an implementation report · state what was reused ·
list dependencies · list risks · state deferred work · stop at milestone boundaries · leave the repo green.

---

## 2. Autonomy levels (Constitution Art. 18)

Classify **every** change and act accordingly.

| Level                      | Action                | Examples                                                                                                                                                                                                                                                                                                                     |
| -------------------------- | --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **L1 — Auto‑execute**      | Just do it            | Bug/security/perf fixes · query optimization · tests · dead‑code removal · reuse · **single‑package** internal refactor · logging · docs · small additive utilities/helpers                                                                                                                                                  |
| **L2 — Notify‑only**       | Do it, then report    | New **architecture‑approved** package/context · new tables/migrations · new domain events · new integrations/jobs · new read models/indexes · new SDK modules · new AI skills · **additive** MetricDefinitions/DimensionDefinitions/ReadModels/SemanticBindings inside an already‑approved context — all backward‑compatible |
| **L3 — Approval required** | STOP · explain · wait | Change an ADR/Constitution/Security constitution · break backward compatibility · remove a public API · change context ownership · change Feature‑Flags API · change DB engine/messaging infra/deploy architecture · replace a major technology · a refactor exceeding Art. 14 scope                                         |

**Note.** "Additive to an already‑approved context" is L2 **only if the context exists in code**. Creating
the context's foundation from nothing is building a new context (still L2 if architecture‑approved) — but
placing another domain's types inside the wrong context is an Art. 11 violation; STOP and explain.

---

## 3. Momentum & efficiency (Art. 19–20)

- If one task is L3‑blocked, **do not stall the sprint**: finish every independent task, isolate the
  blocked work, produce a short **Approval Request**, continue.
- Build independent tasks in parallel; batch related edits; reuse infra; minimize context switching; avoid
  needless repo‑wide refactors.

---

## 4. Milestone report (Art. 21) — required format

Every milestone ends with: **Build status · Test status · Files created · Files modified · Packages
affected · Architectural decisions (chosen + alternatives rejected + tradeoffs) · Risks · Deferred items ·
Remaining milestones.** Tests are reported honestly (passed / gated‑skipped counts); never claim green
without running.

---

## 5. Rule‑1 report (required before reusable code)

```
Existing implementation found: YES | NO
Location: <path or "none">
Reason: <why reused / why a new implementation is genuinely required>
```

---

## 6. Verification discipline

- Per‑package `tsc --noEmit` and `vitest run` are the offline gates that must be green before "done".
- Infra‑gated suites (`DATABASE_URL_TEST`, `CLICKHOUSE_URL_TEST`) must **skip** cleanly when the host is
  absent — lazily wire clients **inside** tests so `describe.runIf(false)` never connects at collection.
- Report gated‑skipped counts explicitly; never fabricate infrastructure results.

---

## 7. Self‑review checklist (run before declaring any task complete)

Searched first? · Reused existing? · No duplicated formulas/validations/services/repos/components/utils/
business logic? · Fully typed (no `any`/ignore/disable)? · Tests pass or honestly gated? · No dead code? ·
Architecture + boundaries intact? · Decision log written? · Created **only** what did not already exist?
Only if **all** are YES is the work complete.

## 8. Mandatory AI Self‑Audit (ends every implementation sprint)

Every implementation sprint MUST close with an explicit engineering audit — each line answered PASS/FAIL
with a one‑line justification (a FAIL blocks completion until resolved or documented as approved debt):

- **Architecture** — no ADR/layering/boundary violation (`pnpm arch` clean).
- **Security** — authz + WORM audit on mutations; tenant‑scoped; no secret; PII‑free events.
- **Performance** — no N+1 / duplicated query; no bundle/query‑budget regression.
- **No Duplication** — no duplicated code (`pnpm dup` within threshold; `pnpm governance` clean).
- **No New Formula** — no business/math formula re‑implemented (reused the one canonical definition).
- **No New Validation** — no validation rule duplicated.
- **No New Utility** — no helper duplicated (searched first).
- **No Context Violation** — no cross‑context import (FF‑ARCH‑01).
- **No Public API Violation** — no removed/renamed export (FF‑API‑01) without an approved re‑baseline.
- **No Ownership Violation** — every metric/read‑model/event lives in its owning context.
- **No Governance Violation** — `pnpm governance` + `pnpm arch` + `pnpm dup` all green (or honest blocker).

The audit is a section of the milestone report (§4); it is not optional.
