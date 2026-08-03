# ADR-0021: Performance & Security — read-model-first posture/advisory contexts (own no enforcement)

- **Status:** Proposed
- **Date:** 2026-07-10
- **Deciders:** Staff architecture (Sprint 2.9 + 3.0 — design only)
- **Affected documents:** 03 (bounded contexts), 22 (context map); arch 13 (observability), arch 14
  (security), arch 15 (scalability/perf), doc 25 (theme/edge), ADR-0006/0007/0008/0009, D-044 (Redis),
  D-047 (transport), D-048 (auth), ADR-0016 (intelligence pattern), platform/01 (workflow), platform/02
  (rule engine). Design detail in
  `docs/implementation/SPRINT_2_9_3_0_PERFORMANCE_SECURITY_DESIGN.md`.

## Context

Sprint 2.9+3.0 makes Performance and Security **first-class platform pillars** (not add-ons). Grounding
shows the **enforcement + measurement layers already exist and must be reused, not re-implemented**:

- **Security enforcement:** authentication/MFA/sessions/SSO/passkeys → Identity + Ory Kratos (D-048);
  authorization RBAC/ReBAC → Keto (D-048/ADR-0007); API security (keys/JWT/HMAC/webhook-signatures/
  replay/nonce) → `@platform/auth` + `@platform/http` (D-047/D-048); secrets/Vault/rotation +
  encryption (at-rest/in-transit/field/PII/envelope) + threat protection (SSRF/injection/egress
  allowlist) → arch 14 + ADR-0006; rate limiting → Redis `RateLimiter` (D-044); fraud → Rule Engine
  fraud domain (platform/02); audit → AuditTrail WORM (ADR-0009); backup/DR → infrastructure.
- **Performance enforcement/measurement:** budgets + CDN + progressive delivery → arch 15; observability
  (RED/CWV traces) → arch 13; edge/PPR/streaming/cache → doc 25; Redis cache → D-044; image transform →
  Media/D-045.

The genuinely-new part of each "platform" is the **merchant-facing posture + advisory layer**:
Performance Center (budgets, CWV dashboards, score, script/cache/image config, advisor) and Security
Center (security score, risk/misconfig scanner, fraud posture, incident response, advisor). These have
**no existing owner** and are the exact shape of Catalog Intelligence (ADR-0016): read-model-first,
consume signals, **propose only**, own no enforcement.

## Decision

**We will add two new, deliberately-thin, read-model-first posture/advisory bounded contexts —
`Performance` (`@platform/performance`, schema `performance`) and `Security` (`@platform/security`,
schema `security`)** — each mirroring ADR-0016.

1. **They own posture + config + advisory read models, NOT enforcement.**
   - **Performance:** `PerformanceBudget`, `CoreWebVitalsReport`, `PerformanceScore`, `ThirdPartyScript`
     (config), `CacheConfig`, `ImageOptimizationConfig`, `PerformanceAdvisory` (proposes-only). Actual
     rendering/caching/CDN/image-transform stay doc 25 / Redis (D-044) / Media (D-045); observability/
     budgets stay arch 13/15.
   - **Security:** `SecurityPosture`/`SecurityScore`, `SecurityRisk`, `SecurityScan` (misconfig scanner),
     `FraudRiskSignal` (fraud posture), `Incident` (response), `ComplianceStatus`, `SecurityAdvisory`
     (proposes-only). Actual auth/authz/secrets/encryption/rate-limit/threat/audit stay Identity/Kratos/
     Keto/Vault/`@platform/auth`/`@platform/http`/Redis/AuditTrail.
2. **Consume signals, propose remediation, never auto-apply.** Both read observability/tracking/auth/
   audit/rule-engine signals (read-only), compute scores/risks, and emit **advisories** (AI via the AI
   Platform, Sprint 2.5 — proposes-only). Applying a fix routes through the **owning context's command**
   with permission + WORM audit; security **containment is approval-based via Workflow** (platform/01).
3. **Budget enforcement is a CI/build gate, not a runtime write.** `PerformanceBudget` is defined here;
   "no deployment violates budgets" is enforced by the CI fitness-function gate (arch 15) — the
   Performance context does not block runtime traffic.
4. **Architectural principles (§19) are recorded as platform governance** (Performance-First,
   Security-First, Zero-Trust, Least-Privilege, Defense-in-Depth, Secure-by-Default, Deny-by-Default,
   Privacy-by-Design, Read-Models-First, Background-Processing, Edge-First) — most already in arch
   14/15/ADR-0007/0008; consolidated + "every future feature complies" (review + fitness functions).
5. **Events are `performance.*` / `security.*`**; telemetry stays observability/tracking; audit stays
   WORM (ADR-0009).

## Consequences

- **Positive:** Performance + Security become owned, measurable pillars **without duplicating** the auth/
  secrets/cache/rendering enforcement they consume; the proven ADR-0016 pattern keeps them read-model-
  first + proposes-only; "secure performance" (§18) is the intersection reusing D-044/D-048 caches.
- **Negative / trade-offs:** two new contexts are real surface — bounded to posture/config/advisory
  (own no enforcement). They depend on observability/RUM read models + Vault/Keto/rule-engine signals
  (G-8, deferred). Compliance is process+tech — the context tracks posture, it does not replace legal/
  audit process; backup/DR is infrastructure (surfaced as a health read model only, not owned).
- **Follow-ups:** doc 22 gains `Performance` + `Security` rows; `performance.*`/`security.*` events land
  in doc 20 with translators (not now); the CI budget gate + scanner + incident-workflow are deferred
  build milestones; changing an existing security/perf enforcement contract still requires its own ADR
  (arch 14/15, D-047/048).

## Alternatives considered

- **Fold Performance into Observability/Analytics and Security into Identity** — rejected: observability/
  Analytics are measurement/reporting, not the posture/advisory/scanner/incident domain; Identity owns
  auth, not security posture/scanning. Each new capability lacked an owner.
- **One combined "Platform Health" context** — rejected: performance and security are distinct domains/
  languages/audiences (SRE vs security) with different signals; two thin contexts are cleaner.
- **Let the posture contexts own enforcement (auth/cache/rendering)** — rejected hard: that duplicates
  Identity/Keto/Vault/doc-25/Redis and violates additive-only; they consume + advise only.
- **Auto-apply fixes / auto-containment** — rejected: proposes-only; containment is approval-based via
  Workflow (platform/01) with audit.
