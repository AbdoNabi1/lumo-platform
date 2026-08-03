# FF-ARCH-RUNTIME — extend Dependency Cruiser coverage to `apps/runtime`

> **Status:** Open follow-up task. **Not** actioned in P5 M6.
> **Raised by:** M6.6 review (2026-07-19). **Scope owner:** governance (`.dependency-cruiser.cjs`).
> **Autonomy level:** L3 — it modifies an enforced governance gate, so it needs approval and an
> entry in `DECISIONS.md` before the change lands.

## The gap

`pnpm arch` is defined in the root `package.json` as:

```
depcruise packages services --config .dependency-cruiser.cjs
```

`apps/` is not a cruise root. Every architectural rule in `.dependency-cruiser.cjs` — no-circular,
no-deep-package-imports, domain-stays-pure, application-no-messaging-no-infra,
no-cross-service-internals, feature-definitions-only-via-registry — is therefore enforced against
`packages/` and `services/` only.

This matters now because P5 M6/M6.6 put real architectural weight into `apps/runtime/src/tracking/`:
the Prisma event-record store, the registry adapters, the credential resolver, the HTTP transport
and the composition root. None of those are checked by FF-ARCH. The one rule that touches apps at
all is `packages-never-import-apps-or-services`, and it only constrains the _other_ direction —
nothing verifies what `apps/runtime` itself imports.

The practical risk is a composition root that reaches into a package's internals
(`@platform/tracking/src/...` rather than its barrel), or into a service's `domain/` directly. Both
would be caught instantly inside `packages`/`services` and are currently invisible in `apps`.

## What a read-only probe shows (2026-07-19)

Run without changing anything on disk:

| Cruise scope                       | Modules | Dependencies | Violations |
| ---------------------------------- | ------- | ------------ | ---------- |
| `packages services` (current gate) | 1296    | 5376         | 0          |
| `packages services apps` (probe)   | 1572    | 6269         | **0**      |

**There is no violation backlog to pay down.** Extending the scope is close to a one-line change
today. That will not stay true indefinitely — every app-layer module added between now and then is
unchecked — which is the argument for doing it soon rather than the argument for doing it in M6.

## Goal

Bring `apps/runtime` under FF-ARCH without weakening or reinterpreting the rules that currently
govern `packages` and `services`.

## Scope

**In scope**

1. Add `apps` (or `apps/runtime` specifically) to the `pnpm arch` cruise roots.
2. Decide and encode what an app layer is _additionally_ allowed and forbidden to do. The existing
   rules were written with library and service source in mind; a composition root is a different
   shape, and the interesting new rules are about it:
   - an app may depend on any `packages/*` and `services/*` **public entry point**, and on no
     package's or service's internals (the existing `no-deep-package-imports` rule is scoped
     `^(packages|services)/` in its `from:` clause and would need widening to cover an app as the
     importer);
   - an app must not be imported by anything (already covered from the `packages` side by
     `packages-never-import-apps-or-services`; the equivalent for `services` should be confirmed);
   - whether one app may import another (`apps/runtime` ← `apps/admin`) — currently unstated.
3. Update the module-count expectations recorded in milestone reports, which quote the
   `packages services` number.
4. Update `docs/governance/03-engineering-fitness-functions.md` with the new FF-ARCH scope and its
   honest ENFORCED/PARTIAL status.

**Explicitly out of scope**

- Any change to the rules as they apply to `packages` and `services`. This task widens coverage; it
  does not renegotiate existing governance.
- `apps/admin`, `apps/api`, `edge/` — worth the same treatment, but each should be a separate
  decision so a violation in one does not block the others.

## Acceptance criteria

- `pnpm arch` cruises `apps/runtime` and exits 0.
- At least one rule demonstrably fails when an app deep-imports a package's internals — proven by
  writing the violation, observing the failure, and reverting it, not by reading the config.
- CI (`.github/workflows/validate.yml`, `arch` matrix leg) and `.husky/pre-commit` pick the wider
  scope up with no further change, since both invoke `pnpm arch`.
- `DECISIONS.md` records the decision and the ADR reference; `docs/governance/03` reflects the new
  status.

## Why this was not done during M6

Deliberate, and endorsed at review: M6's job was to make the tracking engine execute. Widening an
enforced governance gate mid-sprint mixes an architectural-governance change into a feature sprint,
which is exactly what Constitution rules 14 (max refactor scope) and 15 (finish the current sprint
first) exist to prevent. The gap is recorded here rather than fixed in place.
