# Engineering Fitness Functions

> Automated (and where not yet automated, **honestly** manual) checks that enforce the
> [Constitution](01-engineering-constitution.md) and [AI Rules](02-ai-engineering-rules.md). Each function
> has: **Purpose · Detection · Enforcement · Severity · CI Stage · Failure Message · Owner · Status.**
>
> **Status legend** — `ENFORCED` (runs green today), `PARTIAL` (mechanism exists, not fully wired to CI),
> `PLANNED` (specified here, tooling to be built). Severity — `BLOCK` (fails the gate), `WARN` (reported).
>
> **Enforcement points (live):** `pnpm typecheck`, `pnpm test`, **`pnpm arch`** (dependency-cruiser,
> `.dependency-cruiser.cjs` — verified running), and **`pnpm governance`** (`scripts/governance/run.mjs` —
> the executable checks below with a ratchet allowlist). All four run in `.github/workflows/validate.yml`
> (matrix `[typecheck, lint, arch, test, governance]`) and `governance` runs in `.husky/pre-commit`.
> `eslint` crashes natively in this environment, so `lint` (and the eslint‑only variants of the type
> bans) remain `PARTIAL`; the type bans are additionally enforced by `pnpm governance` static scanning.

---

## 1. Type & code hygiene

| ID | Purpose | Detection | Enforcement / CI Stage | Severity | Status | Owner |
|---|---|---|---|---|---|---|
| **FF‑TYPE‑01** | Strict type safety (Art. 8) | `tsc --noEmit` per package (strict, `noUnusedLocals/Parameters`, `verbatimModuleSyntax`) | `typecheck` stage; blocks merge | BLOCK | ENFORCED | Platform |
| **FF‑TYPE‑02** | No `any` | `pnpm governance` scans code (comments/strings stripped) for `: any`/`<any>`/`as any` | `governance` stage + pre‑commit | BLOCK | **ENFORCED** | Platform |
| **FF‑TYPE‑03** | No `ts-ignore`/`ts-expect-error` | `pnpm governance` scans for `@ts-(ignore\|expect-error)` | `governance` stage + pre‑commit | BLOCK | **ENFORCED** | Platform |
| **FF‑TYPE‑04** | No `eslint-disable` | `pnpm governance` scans for `eslint-disable` (allowlist = logger only) | `governance` stage + pre‑commit | BLOCK | **ENFORCED** | Platform |
| **FF‑CLEAN‑01** | No dead code / unused exports | `tsc noUnusedLocals` + `knip`/`ts-prune` | `lint` stage | WARN→BLOCK | PARTIAL | Package owner |

**Failure messages** — FF‑TYPE‑02: "`any` is forbidden (Art. 8); model the type or request approval."
FF‑TYPE‑03/04: "Suppressions are forbidden; fix the underlying type/lint error."

## 2. Duplication & reuse (Art. 1–2)

| ID | Purpose | Detection | Enforcement / CI Stage | Severity | Status | Owner |
|---|---|---|---|---|---|---|
| **FF‑DUP‑01/02/03** | No duplicated code (logic/formulas/DTOs/mappers/repos/services) | **`jscpd`** (`.jscpd.json`, `minTokens 60`) with a ratcheted `threshold` (3.2% vs. 2.95% baseline) | `dup` stage (`pnpm dup`) | BLOCK | **ENFORCED** | Platform |
| **FF‑DUP‑04** | One canonical metric/formula | Analytics semantic‑layer registry is the only place ratios are defined (D‑064) | unit test + review | BLOCK | ENFORCED | Analytics |

**Failure message** — "Duplicate detected; reuse the existing implementation at `<path>` (Art. 2)."

## 3. Architecture & boundaries (Art. 11)

| ID | Purpose | Detection | Enforcement / CI Stage | Severity | Status | Owner |
|---|---|---|---|---|---|---|
| **FF‑ARCH‑01** | No cross‑context imports | dependency‑cruiser `no-cross-service-internals` (`.dependency-cruiser.cjs`) | `arch` stage (`pnpm arch`) | BLOCK | **ENFORCED** | Platform |
| **FF‑ARCH‑02** | Packages never import apps/services | dependency‑cruiser `packages-never-import-apps-or-services` | `arch` stage | BLOCK | **ENFORCED** | Platform |
| **FF‑ARCH‑03** | Layering `domain ← application ← messaging ← infrastructure` | dependency‑cruiser `domain-stays-pure` + `application-no-messaging-no-infra` + `messaging-no-application-no-infra` | `arch` stage | BLOCK | **ENFORCED** | Platform |
| **FF‑ARCH‑04** | No circular dependencies | dependency‑cruiser `no-circular` | `arch` stage | BLOCK | **ENFORCED** | Platform |
| **FF‑ARCH‑08** | Public entry present | `pnpm governance` — a package declaring `exports["."]`/`types`/`main` must have the file | `governance` stage | BLOCK | **ENFORCED** | Platform |
| **FF‑ARCH‑05** | Analytics imports no business context | fitness **test** reads `package.json` deps (implemented: `services/analytics/src/architecture.test.ts`) | `test` stage | BLOCK | ENFORCED | Analytics |
| **FF‑ARCH‑06** | No cross‑context FKs in schema | review Prisma schemas: FKs only intra‑aggregate (D‑002) | `arch` stage | BLOCK | PARTIAL | DB |
| **FF‑ARCH‑07** | Event type = `<context>.<aggregate>.<event>` | `@platform/domain-events` `topicFor` throws on invalid | runtime + test | BLOCK | ENFORCED | Messaging |
| **FF‑ARCH‑09** | Tracking single ingress — `receiveAndDeliver` is internal; the Collector never executes the pipeline | `pnpm governance` fails if `receiveAndDeliver` is barrel‑exported or referenced outside `packages/tracking/src/runtime/`, or if `apps/collector` imports the runtime (ADR‑0032, ADR‑0059) | `governance` stage | BLOCK | **ENFORCED** | Platform |
| **FF‑ARCH‑10** | Browser SDK must never import the Delivery Runtime, Execution Runtime, Registry, Replay or Delivery | dependency‑cruiser `ff-arch-10-browser-sdk-boundary` — `packages/tracking/src/browser/` → `packages/tracking/src/(runtime\|execution\|definitions\|replay\|delivery)/` | `arch` stage | BLOCK | **ENFORCED** | Platform |
| **FF‑ARCH‑11** | Collector must never import the Browser SDK | dependency‑cruiser `ff-arch-11-collector-boundary` — `collector/` → `browser/` | `arch` stage | BLOCK | **ENFORCED** | Platform |
| **FF‑ARCH‑12** | Execution Runtime must never import the Browser SDK | dependency‑cruiser `ff-arch-12-execution-runtime-boundary` — `execution/` → `browser/` | `arch` stage | BLOCK | **ENFORCED** | Platform |
| **FF‑ARCH‑13** | Delivery Runtime must never import the Collector or Browser SDK | dependency‑cruiser `ff-arch-13-delivery-runtime-boundary` — `runtime/` → `(collector\|browser)/`. The one legitimate exception, `runtime/` importing `execution/` (the orchestrator calling the Planner/Pipeline it invokes), is deliberately **not** forbidden | `arch` stage | BLOCK | **ENFORCED** | Platform |
| **FF‑ARCH‑14** | Customer Data Platform must never import the Browser SDK, Collector or Delivery Runtime | Path‑level half: dependency‑cruiser `ff-arch-14-cdp-boundary` (`packages/cdp/` → the three areas). Symbol‑level half: `pnpm governance`'s `checkArch14CdpBarrelBoundary` catches CDP naming a browser/collector/runtime‑originating export via the `@platform/tracking` barrel — a shape dependency‑cruiser's file‑level graph cannot see, since every barrel import resolves to the same `src/index.ts` regardless of which sub‑area the name came from | `arch` + `governance` stages | BLOCK | **ENFORCED**, activates automatically once `packages/cdp` exists | Platform |
| **FF‑ARCH‑15** | No package may bypass the Execution Runtime — only `Browser SDK → Collector → Execution Runtime → Delivery Runtime → CDP`, no shortcut in either direction | dependency‑cruiser (`ff-arch-15-*`, five rules for the residual intra‑platform + CDP pairs FF‑ARCH‑10‑14 do not individually name) + `pnpm governance`'s `checkArch15CdpExecutionBoundary` (CDP naming an Execution‑Runtime export via the barrel) | `arch` + `governance` stages | BLOCK | **ENFORCED** | Platform |
| **FF‑ARCH‑16** | Layer Cycle Detection — the named architectural layers (Browser SDK/Collector/Execution Runtime/Delivery Runtime/Delivery Adapters/Registry/Replay/CDP) must remain acyclic, not just individual files | `pnpm governance`'s `checkLayerCycles` (`scripts/governance/layer-cycles.mjs`) reads dependency‑cruiser's own resolved module graph (`depcruise --output-type json`, same scope/config as `pnpm arch`), collapses each named layer's files into one node while every other file stays a pass‑through node so a chain routed through a barrel/`index.ts`/`export *`/workspace alias stays connected, then runs cycle detection over that graph and reports the full layer chain | `governance` stage | BLOCK | **ENFORCED** | Platform |
| **FF‑ARCH‑17** | Friend Package Protection — no package may import another package's `internal`/`private`/`implementation` directory; only the public barrel (`@platform/<pkg>`) is a legitimate dependency | Path‑level half: dependency‑cruiser `ff-arch-17-friend-package-protection` (any import **resolving** into another package's `src/(internal\|private\|implementation)`, same‑package exempt). Specifier‑level half: `pnpm governance`'s `checkFriendPackageProtection` catches the `@platform/<pkg>/internal`‑shaped specifier text even when it does not currently resolve to anything (a future wildcard export subpath could make it resolve silently) | `arch` + `governance` stages | BLOCK | **ENFORCED** | Platform |
| **FF‑TRACK‑01** | **No direct vendor tracking** — the Universal Event Engine is the single source of truth for every advertising event | `pnpm governance` scans `apps/`, `packages/`, `services/`, `scripts/`, `tooling/`, `edge/` (`.ts/.tsx/.js/.jsx/.mjs/.cjs`, comments+strings stripped) for **call‑shaped** vendor SDK invocations (`fbq(`, `gtag(`, `dataLayer.push(`, `ttq.track(`, `snaptr(`, `pintrk(`, `lintrk(`, `uetq(`, `twq(`). Permitted only in the Collector, Tracking Runtime, Delivery Layer and Adapters (ADR‑0032, D‑082) — the Browser SDK is **not** on this list; it is a Collector client and touches no vendor surface at all | `governance` stage + pre‑commit | BLOCK | **ENFORCED** (regression suite `scripts/governance/no-direct-vendor-tracking.test.mjs`) | Platform |

**FF‑TRACK‑01 note** — detection is **call‑shaped, never name‑shaped**. `@platform/tracking` legitimately contains `gclid`, `fbclid`, `graph.facebook.com` and every vendor name (click‑ID vocabulary and endpoint configuration); a rule matching vendor *names* would fire on the code that upholds the guarantee and would be switched off rather than obeyed. Canonical architecture: [TRACKING_ARCHITECTURE.md](../architecture/TRACKING_ARCHITECTURE.md).

**FF‑ARCH‑10..17 note** — full rule text, the layering diagram, the one deliberate exception (`runtime` → `execution`) and every regression test are documented in [ARCHITECTURE_GOVERNANCE.md](../implementation/ARCHITECTURE_GOVERNANCE.md). All eight rules are a **governance‑only** milestone: they add no runtime behavior and change no public API. FF‑ARCH‑10..15 make an already‑true architectural fact (the Universal Tracking Platform's layers communicate only through the published event topic or injected ports, never through a direct import of one another) into a build failure instead of a convention a future change could quietly break. FF‑ARCH‑16/17 (added afterward, as the platform's final pre‑CDP hardening pass) close the two gaps those pairwise rules cannot: a cycle formed by a chain of otherwise‑unnamed edges, and a package reaching past another package's public barrel into its private implementation.

**Failure message** — FF‑ARCH‑01: "Cross‑context import `@platform/<b>` from `<a>` (Art. 11); consume its
read model/event by bare id instead (ADR‑0001)."

## 4. Tests & coverage (Art. 9, 17)

| ID | Purpose | Detection | Enforcement / CI Stage | Severity | Status | Owner |
|---|---|---|---|---|---|---|
| **FF‑TEST‑01** | Every unit offline‑testable | `vitest run` per package | `test` stage | BLOCK | ENFORCED | Package owner |
| **FF‑TEST‑02** | Infra tests honestly gated | `describe.runIf(env)` present; skip when host absent | `test` stage | BLOCK | ENFORCED | Package owner |
| **FF‑TEST‑03** | Coverage threshold ≥ 80% lines/branches on changed code | `vitest --coverage` | `test` stage | WARN→BLOCK | PLANNED | Package owner |
| **FF‑TEST‑04** | No faked green | reviewer checks reports match run output | review | BLOCK | ENFORCED | Reviewer |

## 5. Security (Art. 7)

| ID | Purpose | Detection | Enforcement / CI Stage | Severity | Status | Owner |
|---|---|---|---|---|---|---|
| **FF‑SEC‑01** | No secrets in code | **`gitleaks/gitleaks-action@v2`** (`.github/workflows/security.yml`, full history) | `security` workflow | BLOCK | **ENFORCED** | Security |
| **FF‑SEC‑02** | Dependency vulnerability scan | **`pnpm audit --prod --audit-level=high`** (`security.yml`) | `security` workflow | BLOCK | **ENFORCED** | Security |
| **FF‑SEC‑03** | License scan | `pnpm licenses list --prod` report artifact (`security.yml`) + Trivy/SBOM | `security` workflow | WARN | **PARTIAL** (report, not a gate — allowlist curation PLANNED) | Security |
| **FF‑SEC‑04** | PII‑free integration events (ADR‑0006) | review + event‑payload lint | `security` stage | BLOCK | PARTIAL | Security |
| **FF‑SEC‑05** | Tenant scoping on every business row (ADR‑0008) | **`pnpm governance`** scans Prisma models for `tenant_id` (platform infra tables allowlisted) | `governance` stage | BLOCK | **ENFORCED** | DB |
| **FF‑SEC‑06** | Every financial/admin mutation authorized + WORM‑audited | AdminGuard + SecurityPort in the path (ADR‑0007/0009) | test + review | BLOCK | ENFORCED | Security |

## 6. Performance (Art. 6)

| ID | Purpose | Detection | Enforcement / CI Stage | Severity | Status | Owner |
|---|---|---|---|---|---|---|
| **FF‑PERF‑01** | Bundle budget (storefront) | size‑limit per app | `perf` stage | BLOCK | PLANNED | App owner |
| **FF‑PERF‑02** | No N+1 / duplicated queries | query‑count assertions in integration tests | `perf` stage | WARN | PLANNED | Package owner |
| **FF‑PERF‑03** | Query/latency budgets | k6/load budgets | `perf` stage | WARN | PLANNED | Platform |

## 7. Public API & compatibility (Art. 3, breaking‑change def)

| ID | Purpose | Detection | Enforcement / CI Stage | Severity | Status | Owner |
|---|---|---|---|---|---|---|
| **FF‑DEP‑01** | Dependency freeze — no unapproved external dependency | `pnpm governance` diffs external deps vs `baseline/dependencies.json`; adding one requires `pnpm governance:update` (reviewed) | `governance` stage | BLOCK | **ENFORCED** | Platform |
| **FF‑API‑01** | Public‑API stability — no removed/renamed export **and no changed signature** | `pnpm governance` builds the surface with the **TypeScript compiler** (`scripts/governance/api-surface.mjs`) and diffs it vs `baseline/public-api.json`; removal, rename and signature change all break | `governance` stage | BLOCK | **ENFORCED** (name **and** signature level, 2014 exports / 75 packages; regression suite `scripts/governance/api-stability.test.mjs`) | Package owner |
| **FF‑API‑02 / FF‑EVT‑01** | Event contract — no removed/renamed published event type | `pnpm governance` diffs published `<ctx>.<agg>.<event>` types vs `baseline/events.json` | `governance` stage | BLOCK | **ENFORCED** (type‑level; payload‑field schema diff is PLANNED) | Messaging |
| **FF‑DOC‑01** | Docs/decision log updated for the milestone | PR checklist: report + `DECISIONS.md` entry | review | BLOCK | ENFORCED | Author |
| **FF‑DOC‑02** | Governance documents present | `pnpm governance` verifies `docs/governance/01–06` exist | `governance` stage | BLOCK | **ENFORCED** | Platform |
| **FF‑ADR‑01** | Every numbered ADR carries a Status | `pnpm governance` scans `docs/architecture/adr/NNNN-*.md` | `governance` stage | WARN | **ENFORCED** | Architecture |

---

## 7b. Governance ratchet (quality may improve, never regress)

Three checks are **ratchets** backed by committed baselines under `scripts/governance/baseline/`:
`dependencies.json` (approved external deps — FF‑DEP‑01), `public-api.json` (per‑package exported names —
FF‑API‑01), `events.json` (published event types — FF‑API‑02/EVT‑01). Plus the `jscpd` duplication
`threshold` (FF‑DUP) and the `allowlist.json` exemptions.

- A baseline is **the current minimum**: a regression (removed export, removed event, new unapproved dep,
  duplication above threshold, a new suppression) fails the gate.
- Advancing a baseline is an explicit, reviewed act: `pnpm governance:update` regenerates them; the diff is
  reviewed in the PR (adding a dependency / breaking an API / retiring an event is an L3 decision).
- Because updates are committed + reviewed, quality can only move forward — today's baseline is tomorrow's
  minimum. This operationalizes Constitution Art. 3 (value‑driven change) and the "never weaken a rule"
  principle.

## 7c. Complexity budget, registries & knowledge index

| ID | Purpose | Detection | Enforcement | Severity | Status | Owner |
|---|---|---|---|---|---|---|
| **FF‑CX‑01** | Complexity budget — module size | `pnpm governance` — no source file > 600 lines | `governance` stage | BLOCK | **ENFORCED** | Platform |
| **FF‑CX‑02** | Function length / nesting / cyclomatic complexity | `eslint` `max-lines-per-function`/`max-depth`/`complexity` | `lint` stage | BLOCK | PLANNED (native eslint crash) | Platform |
| **FF‑IDX‑01** | Knowledge Index + metrics current | `pnpm governance` compares committed `docs/generated/*` to a fresh render | `governance` stage | WARN | **ENFORCED** | Platform |
| **FF‑REG‑01** | Formula / Validator / Mapper / Utility registries | Indexed in `docs/generated/KNOWLEDGE_INDEX.md` (`pnpm governance:index`); duplication blocked by `pnpm dup` (FF‑DUP) + review (AI Self‑Audit) | `dup` + `governance` + review | BLOCK/review | **ENFORCED** (index + jscpd) / structural‑semantic remainder = review | Platform |

The **registries are indices, not implementations** — pointers to the one canonical location of each
formula (Analytics semantic layer, D‑064), validator (a value object's `create()`), mapper
(`*.mappers.ts`), and utility (`@platform/utils`). They exist to power Rule‑1 search‑before‑create; they
are never a second source of truth (Constitution Art. 2).

## 8. CI pipeline stages (target order)

`install → typecheck → lint → arch → test → security → api → perf → build`. A `BLOCK` at any stage fails
the pipeline. Today `typecheck`/`test` run per package and are the authoritative gates; the remaining
stages are `PARTIAL/PLANNED` and tracked in `docs/architecture/23-platform-gap-register.md` and the
[Governance Index](06-governance-index.md) maintenance recommendations.
