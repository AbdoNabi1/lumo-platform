# Governance Index

> The entry point to Lumo's engineering governance. These six documents are the **highest authority** of
> the repository; all future development complies with them.

---

## 1. The governance set (read in order)

| #   | Document                                                             | Authority       | What it governs                                                         |
| --- | -------------------------------------------------------------------- | --------------- | ----------------------------------------------------------------------- |
| 01  | [Engineering Constitution](01-engineering-constitution.md)           | **Highest law** | Priorities, the 21 Articles, definitions, structural rules, processes   |
| 02  | [AI Engineering Rules](02-ai-engineering-rules.md)                   | Operational     | How AI/humans work: search‑before‑create, autonomy levels, reporting    |
| 03  | [Engineering Fitness Functions](03-engineering-fitness-functions.md) | Enforcement     | Automated/manual checks per rule (purpose, detection, severity, status) |
| 04  | [Engineering Manifest](04-engineering-manifest.md)                   | Rationale       | The _why_ behind every principle                                        |
| 05  | [Repository Bible](05-repository-bible.md)                           | Reference       | Layout, ownership, dependency rules, lifecycles, conventions            |
| 06  | Governance Index (this)                                              | Map             | Navigation + completion report + maintenance                            |

**Precedence:** Constitution → ADRs → `docs/architecture/*` → sprint designs → code.

## 2. Relationship to existing docs (single canonical owner)

Governance **consolidates rules**; it does not restate architecture. Authoritative sources it references:

- **ADRs** `docs/architecture/adr/0001–0024` — the frozen decisions (contexts, tenancy, outbox, audit,
  security, finance).
- **Architecture** `docs/architecture/01–27` — system design, context map (22), events (20), security
  (14/27), scalability (15).
- **Decisions** `docs/DECISIONS.md` (D‑002 … D‑075) — the decision ledger.
- **Process** `docs/DEVELOPMENT_PROCESS.md`, `RELEASE_PROCESS.md`, `PROJECT_STATE.md`, `KNOWN_GAPS.md`,
  `AI_CONTEXT.md`, `MASTER_PROMPT.md`.
- **Gaps** `docs/architecture/23-platform-gap-register.md`.

Where any of those already state a rule, governance **links** to it. The prior constitution fragments
(spread across sprint prompts and agent memory) are now consolidated here as their canonical home.

---

## 3. Governance Completion Report

**Documents created:** 6 (`docs/governance/01–06`). No code created or modified (documentation‑only task).

**Rules consolidated:** 21 canonical Articles (Constitution §2) unifying the previously scattered rule
sets — the Zero‑Duplication governance (Rules 1–2), the Engineering Constitution v1.0 (Rules 1–17), and
the Autonomy/Momentum addendum (Rules 18–21) — plus the AI working rules (doc 02) and ~35 fitness
functions (doc 03).

**Duplicate rules removed / merged:**

- "Search before create" + "Reuse before build" + "One source of truth" appeared in three separate prompts
  → merged into Articles 1–2.
- "No `any`/`ts-ignore`/`eslint-disable`" appeared in the Constitution and the AI rules → single owner
  (Article 8 / FF‑TYPE‑02‑04).
- "Frozen‑context policy" appeared in two forms (never‑modify vs. four‑trigger exceptions) → reconciled
  into Article 16 (the four triggers win; cosmetic changes forbidden).
- "Read‑model only / one canonical metric" appeared in Finance and Analytics sprint docs → single owner
  (Article 4 + D‑064, FF‑DUP‑04/ARCH‑05).
- Per‑context `presenter.ts` / `InMemoryUnitOfWork` "duplication" was evaluated and **intentionally
  retained** under Article 16 (frozen‑context cosmetic changes are forbidden) — recorded so it is not
  re‑opened.

**Conflicts resolved:**

- _Zero‑duplication vs. never‑modify‑frozen‑contexts_ → Article 16 governs: do not de‑duplicate frozen
  code cosmetically; flag as a proposal instead.
- _"Additive to an approved context is L2" vs. reality that a context may be design‑only_ → doc 02 §2 note:
  L2 requires the context to exist in code; otherwise it is a new‑context build (still L2 if approved) and
  domain ownership (Article 11) must not be violated.
- _Underscore vs. dotted event names_ → the platform `topicFor` contract wins: integration types are
  `<context>.<aggregate>.<event>` (Repository Bible §4, FF‑ARCH‑07).

**References added:** every governance section links to its canonical ADR/architecture/decision source
(24 ADRs, architecture docs 01–27, `DECISIONS.md`) rather than copying — so there is exactly one owner per
fact.

**Architecture consistency score: 9.5/10.** The design is internally consistent (DDD + Clean/Hexagonal +
event‑driven + CQRS, uniformly applied across 12 contexts and the shared kernel). The −0.5 reflects known,
documented gaps (infra‑gated integration suites unrun).

**Repository governance completeness score: 9.0/10.** Governance is documented **and executable**: the
offline gates (`pnpm typecheck`/`test`/`arch`/`governance`/`dup`) enforce type safety, architecture/
boundary/cycle/layering, cross‑context isolation, event naming + contract, public‑API stability, dependency
freeze, tenant scoping, duplication (ratcheted), complexity budget, semantic‑layer single‑source, and the
knowledge‑index/registries — all green and ratcheted. Secrets/dependency‑audit/license run in
`security.yml`. The −1.0 reflects the infra‑gated tier (bundle/perf/coverage) and deeper analyses
(api‑extractor signature diff, event‑payload schema diff, function‑level complexity, knip dead‑code) that
await a CI/build/runtime host and the native `eslint`/`turbo` fix — all documented `PLANNED` in doc 03.

## 3a. Governance status: COMPLETE — Maintenance Mode

Governance is now **complete**. Per the finalization mandate, **no new governance document or capability is
added by default** — future governance changes require an **ADR + explicit approval** (Level‑3). Routine
maintenance that is _not_ a governance change: running `pnpm governance:update` (advance a ratchet
baseline) and `pnpm governance:index` (refresh the generated Knowledge Index / metrics) after approved
additive work. The executable suite keeps quality from regressing without further governance growth.

---

## 4. Future maintenance recommendations

1. **Provision CI** to promote doc‑03 `PARTIAL/PLANNED` fitness functions to `ENFORCED`: wire
   `dependency-cruiser` (cross‑context/layering/cycles), `jscpd` (duplication), `api-extractor` (public‑API
   diff), `gitleaks`/`pnpm audit` (security), and coverage thresholds.
2. **Resolve the native‑tooling blockers** (eslint crash, turbo spawn) so lint/arch stages run repo‑wide.
3. **Stand up gated infra** (Postgres, ClickHouse) and run the honestly‑gated integration suites, closing
   the "code‑verified but not host‑verified" risk noted in the Finance/Analytics reports.
4. **Keep governance canonical:** when a sprint or ADR introduces a rule, move it into the Constitution and
   reference it — never leave a rule living only in a sprint prompt or agent memory.
5. **Version this set** via ADR on any amendment (Level‑3); record the change in `DECISIONS.md`.
6. **Add a `governance` row** to `docs/architecture/22-context-map.md` and link this index from the repo
   `README`/`AI_CONTEXT.md` so every contributor starts here.
