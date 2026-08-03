# Executable governance

Enforces the fitness functions from [`docs/governance/03-engineering-fitness-functions.md`](../../docs/governance/03-engineering-fitness-functions.md)
that are **not** already covered by `pnpm arch` (dependency‑cruiser) or the per‑package `tsc`/`vitest`
gates. Node ESM, `node:*` only **except** `api-surface.mjs`, which imports the **TypeScript compiler** to build the public-API surface for FF-API-01 (P5.5). `typescript` is already a root devDependency required by `pnpm typecheck`, so this adds nothing to the FF-DEP-01 dependency freeze.

## Run

```bash
pnpm governance          # node scripts/governance/run.mjs — exits 1 on any BLOCK finding
pnpm governance:update   # regenerate the ratchet baselines (a reviewed approval act)
pnpm arch                # dependency-cruiser: cross-context / layering / cycles / public-entry
pnpm dup                 # jscpd duplicate-code detection (ratcheted threshold)
```

Both run in CI (`.github/workflows/validate.yml`, matrix `[typecheck, lint, arch, test, governance]`);
`governance` also runs in `.husky/pre-commit`.

## Checks (`run.mjs`)

| Rule                                                                | Enforces                                                                                                                  |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `explicit-any` / `ts-ignore` / `ts-expect-error` / `eslint-disable` | Constitution Art. 8 — no `any`, no suppressions (code is comment/string‑stripped so JSDoc/strings aren't false positives) |
| `event-naming`                                                      | FF‑ARCH‑07 — integration event types published by `*event-translator*` are `<context>.<aggregate>.<event>`                |
| `tenant-scoping`                                                    | FF‑SEC‑05 — every business Prisma model has `tenant_id` (ADR‑0008); platform infra tables allowlisted                     |
| `barrel-export`                                                     | A package declaring `exports["."]`/`types`/`main` must have the file (leaf apps skipped)                                  |
| `governance-docs`                                                   | The six `docs/governance/` documents exist                                                                                |
| `adr-status` (WARN)                                                 | Every `docs/architecture/adr/NNNN-*.md` carries a Status                                                                  |

Architecture/boundary/cycle enforcement lives in `.dependency-cruiser.cjs` (run via `pnpm arch`);
duplicate‑code detection is `jscpd` (`.jscpd.json`, run via `pnpm dup`); secrets/dependency‑audit/license
run in `.github/workflows/security.yml` (gitleaks, `pnpm audit`, license report). None are duplicated here.

## Allowlist (the ratchet)

`allowlist.json` holds justified, pre‑existing exceptions by exact repo‑relative path (currently only the
platform logger's `eslint-disable no-console`). New violations outside the list **block**. Adding an entry
requires a one‑line justification and is a governance decision (Constitution Art. 16/18).

## Why the `test` task has caching disabled

`turbo.json` in this directory sets `"cache": false` for `test`. Deliberate, and worth the
~50 seconds it costs on a full `pnpm test`.

`api-stability.test.mjs` builds the public API surface of **all 75 workspace packages** through the
TypeScript compiler. Its real inputs are therefore every package's source — but Turbo's cache key can
only see files in _this_ directory, and a Turbo package configuration cannot declare inputs outside
its own package (`../../packages/*/src/**` is not supported). The choice was a cache key that lies
or no cache at all.

**The lying cache key already caused a failure.** When the Browser SDK (P5.5 / M7) added ~40 exports
to `@platform/tracking`, this task stayed cached, `pnpm test` reported 76/76 green, and FF-API-01
was silently checking a stale baseline containing none of the new exports — a false green produced by
the one gate whose entire purpose is preventing false greens. Running the suite directly failed
immediately, which is how it was caught.

Correctness outranks developer experience in the Constitution's priority order (1 vs 8), so it runs
every time. Verified: two consecutive runs both report `cache bypass, force executing`.

## Importing `run.mjs` does not run the gate

`run.mjs` calls `main()` only when it is the process entry point (the `isDirectRun` guard), so
the regression suites can import its check functions without executing every check — and without a
finding calling `process.exit(1)` in the middle of a test run.
