# Sprint 2.9 + 3.0 — Performance Platform + Enterprise Security Platform — Design

> **Status: DESIGN (design only) — 2026-07-10. No code, no infrastructure.** Behind
> **[ADR-0021](../architecture/adr/0021-performance-and-security-posture-contexts.md)** / **D-069**.
>
> **Two new, deliberately-thin, read-model-first posture/advisory contexts** (mirroring Catalog
> Intelligence, ADR-0016) — **`Performance`** and **`Security`** — that **own no enforcement**. The
> actual auth/authz/secrets/encryption/rate-limit/threat/audit and rendering/caching/CDN/observability
> are **reused, not re-implemented**.
>
> **Grounding:** arch 13 (observability), arch 14 (security), arch 15 (scalability/perf), doc 25 (edge/
> PPR/cache), ADR-0006/0007/0008/0009, D-044 (Redis), D-047 (transport), D-048 (auth), ADR-0016
> (intelligence pattern), platform/01 (workflow), platform/02 (rule engine — fraud), Sprint 2.1/2.3/2.5.
> Nothing contradicted.
>
> **Guardrails:** additive only; **own no enforcement — consume signals + propose only** (AI via AI
> Platform, Sprint 2.5); budget enforcement = CI gate (arch 15), not runtime; security containment =
> approval-based Workflow (platform/01); tenant-aware (ADR-0008); telemetry = observability/tracking;
> audit = WORM (ADR-0009); **infrastructure / public APIs / Feature-Flags API untouched.**

---

# PART 1 — Performance Platform (`@platform/performance`, read-model-first)

## 1. Architecture

Consume RUM + observability + build signals → score against budgets → advise (proposes-only). Config
(scripts/cache/images) is Performance-owned; rendering/caching/CDN execution stays doc 25 / Redis / Media.

```mermaid
flowchart LR
  RUM[(RUM + observability - arch 13/16 -> ClickHouse)] --> SCORE[PerformanceScore + CWV reports]
  BUDGET[(PerformanceBudget)] --> CI{CI gate - arch 15}
  BUILD[(Bundle stats)] --> SCORE
  SCORE --> ADV[PerformanceAdvisory - AI Platform, proposes-only]
  SCRIPTS[(ThirdPartyScript config)] --> RENDER[doc 25 renderer]
  CACHE[(CacheConfig)] --> REDIS[Redis/CDN/edge - D-044/doc25]
  IMG[(ImageOptimizationConfig)] --> MEDIA[Media - D-045 ImageTransformer]
  SCORE -. degraded .-> ALERT[Notifications]
```

## 2. Aggregates / read models (`performance`)

| Item                                                 | Purpose                                                                                                                                                             |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **PerformanceBudget** _(config)_                     | per page-type budgets: JS/CSS/image/font/API + `CoreWebVital` thresholds (LCP/CLS/INP/TTFB/FCP/SpeedIndex/interaction/hydration/memory/payload). **Enforced at CI** |
| **CoreWebVitalsReport** _(read model)_               | per page/device/country/browser/connection + history/trend (§2) — from RUM (arch 13/16)                                                                             |
| **PerformanceScore** _(read model)_                  | store/page score + trends; slow pages/APIs/components; cache/edge hit ratio; ISR/PPR/streaming status                                                               |
| **ThirdPartyScript** _(config)_                      | enable/disable/delay/lazy/priority/consent-based/conditional + `PerformanceImpactScore` (§5)                                                                        |
| **CacheConfig** _(config)_ + cache health read model | edge/Redis/ISR/PPR/browser/CDN + revalidation/invalidation (§6) — execution stays D-044/doc 25                                                                      |
| **ImageOptimizationConfig** _(config)_               | WebP/AVIF/responsive/lazy/blur — reuses Media/D-045; unused/oversized-image read models (§7)                                                                        |
| **PerformanceAdvisory** _(proposes-only)_            | AI suggestions (§4): reduce image/lazy-load/split-bundle/optimize-fonts/improve-cache/reduce-3p — never auto-applies                                                |

**Bundle Analyzer (§8)** = CI/build-tooling read model (largest packages/unused JS-CSS/tree-shaking/
duplicate packages/trends) — dev-time, not a runtime aggregate.

**Value objects:** `CoreWebVital` (lcp/cls/inp/ttfb/fcp/speed_index/…), `BudgetType` (js/css/image/font/
api/bundle), `ScriptStrategy` (enable/disable/delay/lazy/priority/consent/conditional), `CacheLayer`
(edge/redis/isr/ppr/browser/cdn), `ImageFormat` (webp/avif/responsive), `PerfScoreBand`, `DeviceClass`/
`ConnectionClass`.

## 3. Services & boundaries (Performance)

- **Services (pure):** `ScoreCalculator` (RUM + budgets → score), `BudgetEvaluator` (CI gate),
  `ScriptImpactScorer`, `CacheHealthCalculator`, `AdvisoryGenerator` (→ AI Platform, proposes-only).
- **Reads:** observability/RUM (arch 13/16), Analytics (perf reports, D-064), Media (images, D-045),
  Redis (cache health, D-044), build stats. **Writes:** budgets/config/advisories + read models.
  **Owns no rendering/caching/CDN** — those stay doc 25 / Redis / Media. Performance **experiments (§10)**
  → Experimentation (ADR-0014: image/loading/prefetch/rendering/streaming/PPR/caching/scripts strategies).
- **Performance Architecture rules (§11):** documented as governance — background jobs, read-models-
  first, edge rendering, streaming, PPR, RSC, code/route splitting, predictive prefetch, unified cache,
  zero-unnecessary-hydration; **every new feature must preserve CWV** (review + CI budget gate).

---

# PART 2 — Enterprise Security Platform (`@platform/security`, read-model-first posture)

## 4. Architecture

Consume auth/audit/rule-engine/config signals → compute posture/risk/fraud → scan → advise + incident
(proposes-only / approval-based). Auth/authz/secrets/encryption/rate-limit/threat/audit **stay their
existing owners**.

```mermaid
flowchart LR
  IDP[Identity/Kratos/Keto - D-048] --> POST[SecurityPosture + Score]
  VAULT[Vault/arch 14 - secrets] --> SCAN[SecurityScan - misconfig/expired-secret/open-webhook]
  AUD[(AuditTrail WORM - ADR-0009)] --> POST
  RULE[Rule Engine fraud - platform/02] --> FRAUD[FraudRiskSignal - velocity/impossible-travel/IP-rep/bot]
  POST --> RISK[SecurityRisk]
  SCAN --> RISK
  RISK --> ADV[SecurityAdvisory - AI Platform, proposes-only]
  RISK --> INC[Incident -> Workflow containment, approval-based]
  POST --> COMP[ComplianceStatus - GDPR/CCPA/PCI/SOC2/ISO]
```

## 5. Aggregates / read models (`security`)

| Item                                                   | Purpose                                                                                                                                        |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| **SecurityPosture** / **SecurityScore** _(read model)_ | overall score, weak configs, expired secrets, inactive users, permission risks (§13)                                                           |
| **SecurityRisk**                                       | an open risk (severity/category/evidence/remediation)                                                                                          |
| **SecurityScan** _(scanner)_                           | weak permissions/unused secrets/public resources/broken config/open webhooks/weak integrations/misconfig (§14)                                 |
| **FraudRiskSignal** _(read model)_                     | coupon abuse/payment fraud/velocity/impossible-travel/risk-score/bot/IP-reputation (§10) — reuses Rule Engine fraud (platform/02) + Payments   |
| **Incident** _(response)_                              | timeline/alerts/runbooks/notifications/**approval-based containment** via Workflow (§16)                                                       |
| **ComplianceStatus** _(read model)_                    | GDPR/CCPA/PCI-DSS/SOC2/ISO27001 posture; cookie consent/right-to-delete/retention (§12) — reuses arch 14 + Identity consent + platform/03 DSAR |
| **SecurityAdvisory** _(proposes-only)_                 | AI: permission review/secret rotation/config review/risk analysis/threat detection (§17) — never auto-applies                                  |

**Reused, NOT owned (existing enforcement):** authentication/MFA/sessions/SSO/passkeys/WebAuthn/device
fingerprinting (§1/§3/§4 → Identity + Kratos, D-048); authorization RBAC/ABAC/ReBAC/hierarchy/inherited/
temporary/resource-policies/emergency (§2 → Keto, D-048/ADR-0007); API security keys/JWT/scoped/short-
lived/rotation/HMAC/webhook-sig/replay/nonce (§5 → `@platform/auth`+`@platform/http`, D-047/D-048);
secrets/Vault/rotation (§6 → arch 14); encryption at-rest/in-transit/field/PII/envelope/key-rotation
(§7 → arch 14 + ADR-0006 + platform/03 child-data); rate limiting per IP/user/tenant/API/endpoint +
sliding-window/burst/bot (§8 → Redis `RateLimiter`, D-044); threat protection SQLi/XSS/CSRF/SSRF/RCE/
command-injection/file-upload/header/request validation (§9 → `@platform/http` pipeline D-047 + arch
14); audit WORM (§11 → ADR-0009); backup/DR (§15 → infrastructure — surfaced as a health read model only).

**Value objects:** `SecurityScoreBand`, `RiskSeverity`, `RiskCategory`, `ScanFindingType`, `FraudSignalType`,
`RiskScore`, `IncidentStatus` (open/contained/resolved), `ComplianceFramework` (gdpr/ccpa/pci/soc2/iso),
`ContainmentAction` (approval-gated).

## 6. Services & boundaries (Security)

- **Services (pure):** `PostureScorer`, `SecurityScanner` (misconfig detection), `FraudRiskEvaluator`
  (reuses Rule Engine fraud), `IncidentOrchestrator` (→ Workflow, approval-based containment),
  `ComplianceEvaluator`, `AdvisoryGenerator` (→ AI Platform, proposes-only).
- **Reads:** Identity/Keto/Kratos (auth/permission state), Vault/arch-14 (secret metadata — never secret
  values), AuditTrail (ADR-0009), Rule Engine (fraud), config across contexts (misconfig scan),
  observability (arch 13). **Writes:** posture/risk/scan/incident/compliance read models + advisories +
  outbox. **Owns no enforcement**; remediation routes through owning contexts' commands (permission +
  audit); containment is **approval-based** (Workflow).

## 7. Secure Performance (§18) — the intersection

Reuses existing fast paths: permission cache (`CachedAccessControl`, D-048), Redis-backed + signed
sessions (D-048), short-lived tokens + refresh rotation (D-048), in-memory secret cache (arch 14) →
**fast permission/session resolution, zero unnecessary DB reads.** Both posture contexts **surface**
these as health/score signals; they do not change the mechanisms.

---

# Shared output (both parts)

## 8. Domain events + telemetry split

**Domain events (outbox):** `performance.budget.violated` (CI), `performance.cwv.degraded`,
`performance.advisory.generated`; `security.risk.detected`, `security.scan.completed`,
`security.incident.opened` / `.contained`, `security.fraud.flagged`, `security.advisory.generated`.
Remediation/containment/config mutations → `audit.entry.recorded` (WORM). **Perf/security telemetry**
(RUM, CWV, rate-limit hits, auth events) stays **observability/tracking** (arch 13/16, Sprint 2.1) — not
domain outbox.

## 9. Read / write boundaries

Both are **read-model-first**: consume signals, own posture/config/advisory read models, **own no
enforcement** and **never mutate another context**. Fixes/containment are **proposes-only / approval-
based** → owning context commands (permission + WORM audit). Budgets enforce at **CI**. Secrets values
never enter these schemas (only metadata/expiry).

## 10. Database additions (additive)

- **`performance` schema:** `performance_budgets`, `third_party_scripts`, `cache_configs`,
  `image_optimization_configs`, `performance_advisories`; CWV/score = ClickHouse read models (arch 13).
- **`security` schema:** `security_posture`, `security_risks`, `security_scans`, `incidents`,
  `fraud_risk_signals`, `compliance_status`, `security_advisories`. All tenant-scoped; **no cross-context
  FKs** (D-002); audit WORM; expand-only; DDL later, **not now**.

## 11. API surface

- **Performance (RouteDefinitions + AdminGuard; `performance:read`/`performance:manage`):** CWV/perf
  dashboards, budgets, script/cache/image config, advisories; perf experiments → Experimentation.
- **Security (`security:read`/`security:manage`; step-up for sensitive):** security center/score, risks,
  scanner, fraud posture, incidents (containment approval), compliance status, advisories. Net-new
  surfaces → **UI approval**. **No existing public API modified.** AI → AI Platform; incident containment
  → Workflow; both register in the **Feature Library** (Sprint 2.3).

## 12. Risks

1. **Re-implementing enforcement.** _Mitigation:_ read-model-first; consume + advise; own no auth/
   secrets/cache/rendering (arch fitness rule forbids it).
2. **Auto-applying security/perf changes.** _Mitigation:_ proposes-only; containment approval-based
   (Workflow); remediation via owning commands + audit.
3. **Budget gate blocking runtime.** _Mitigation:_ budgets enforce at **CI**, not runtime traffic.
4. **Fraud false positives.** _Mitigation:_ Rule Engine shadow-mode + conflict resolution (platform/02).
5. **Compliance overclaim.** _Mitigation:_ the context tracks **posture**; legal/audit process is
   separate; PCI scope stays minimized (no PAN — arch 14).
6. **Secrets exposure.** _Mitigation:_ only metadata/expiry in `security`; values stay in Vault.
7. **Read-model / observability / Vault / Keto dependencies (G-8).** _Mitigation:_ scoring/scanner/
   advisory logic testable on fixtures; wiring deferred — never faked.

## 13. ADR impact

**New [ADR-0021](../architecture/adr/0021-performance-and-security-posture-contexts.md)** — the
`Performance` + `Security` read-model-first posture/advisory contexts (own no enforcement). Reuses arch
13/14/15, doc 25, ADR-0006/0007/0008/0009, D-044/047/048, platform/01/02, ADR-0016 (pattern), Sprint
2.1/2.3/2.5. **No existing enforcement contract or public API modified** (changing arch 14/15/D-047/048
still needs their own ADR). Architectural principles (§19) recorded as governance.

## 14. Decision-log updates

**New D-069** (paired with ADR-0021): Performance + Security become first-class pillars as **two thin
read-model-first posture/advisory contexts** (ADR-0016 pattern) that **own no enforcement** — Performance
owns budgets/CWV/score/script-cache-image config/advisor (rendering/caching/CDN stay doc 25/Redis/Media;
budgets enforced at CI); Security owns posture/score/risk/scanner/fraud-signal/incident/compliance-status/
advisor (auth/authz/secrets/encryption/rate-limit/threat/audit stay Identity/Kratos/Keto/Vault/`@platform/
auth`+`@platform/http`/Redis/AuditTrail). Both **consume signals + propose only** (AI via Sprint 2.5);
containment is approval-based (Workflow); telemetry stays observability/tracking; `performance.*`/
`security.*` events; secure-performance reuses D-044/D-048 caches; §19 principles recorded as governance;
infrastructure/public-APIs/Feature-Flags API untouched.

## 15. Sprint roadmap (milestones — later, approved build sprint)

M0 this design + ADR-0021 + D-069 (done). Then: **M1** Performance domain (budgets, score/CWV read-model
contracts, script/cache/image config, advisory) + Security domain (posture/risk/scan/fraud-signal/
incident/compliance, advisory) — pure/offline-testable on fixtures; **M2** application services + AI-
advisory (proposes-only) + incident-Workflow bindings + CI budget-gate contract + translators; **M3**
persistence (`performance`/`security` schemas + migrations + repos; ClickHouse CWV/score read models —
**deferred**); **M4** admin surfaces (Performance Center, Security Center) + Experimentation (perf
experiments) + Feature-Library registration; **deferred** — RUM/observability wiring, scanner integrations,
Vault/Keto signal wiring, backup-health, ad/threat feeds.

## 16. Future extensions

Real-user-monitoring edge collection, synthetic performance tests, automated (approval-gated) remediation
runbooks, SOC2/ISO evidence automation, threat-intel feeds + IP reputation, ML fraud + bot detection, a
dedicated **Trust/Safety** or **Compliance** context if posture management grows, and DR/backup
orchestration (infrastructure). New budgets/risks/scanners/advisories are additive — no core change.

---

## Requirements → design mapping

| Performance          | Where                          | Security               | Where                            |
| -------------------- | ------------------------------ | ---------------------- | -------------------------------- |
| 1 Budget engine      | §2 PerformanceBudget (CI gate) | 1–4 Auth/MFA/session   | Identity + Kratos (D-048)        |
| 2 CWV center         | §2 CoreWebVitalsReport         | 2 Authorization        | Keto (D-048/ADR-0007)            |
| 3 Perf dashboard     | §2 PerformanceScore            | 5 API security         | @platform/auth+http (D-047/48)   |
| 4 AI advisor         | §2 PerformanceAdvisory (AI)    | 6–7 Secrets/encryption | Vault + arch 14 + ADR-0006       |
| 5 Script manager     | §2 ThirdPartyScript            | 8 Rate limiting        | Redis RateLimiter (D-044)        |
| 6 Cache center       | §2 CacheConfig                 | 9 Threat protection    | @platform/http (D-047) + arch 14 |
| 7 Image center       | §2 ImageOptimizationConfig     | 10 Fraud               | §5 FraudRiskSignal (Rule Engine) |
| 8 Bundle analyzer    | §2 (CI tooling)                | 11 Audit               | AuditTrail WORM (ADR-0009)       |
| 9 Perf tracking      | observability/tracking         | 12 Compliance          | §5 ComplianceStatus              |
| 10 Perf experiments  | Experimentation                | 13 Security center     | §5 SecurityPosture/Score         |
| 11 Perf architecture | §3 governance                  | 14 Scanner             | §5 SecurityScan                  |
| —                    | —                              | 15 Backup              | infra (health read model)        |
| —                    | —                              | 16 Incident            | §5 Incident (Workflow)           |
| —                    | —                              | 17 AI assistant        | §5 SecurityAdvisory (AI)         |
| —                    | —                              | 18 Secure performance  | §7 (D-044/D-048)                 |
| —                    | —                              | 19 Principles          | §governance (ADR-0021)           |

---

## STOP — awaiting approval

Design only. Deliverables: this **design doc** + **ADR-0021** (Performance + Security posture contexts) +
**D-069** + doc-22 rows. **No code, no migrations, no infrastructure.** On approval I will start at **M1
(Performance + Security posture domains)** — pure, offline-testable, additive-only — with **own-no-
enforcement, proposes-only, budgets-at-CI, containment-approval-based** enforced from the first batch;
observability/Vault/Keto/RUM dependencies reported honestly.
