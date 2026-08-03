# Sprint 2.9 (Revision) — Lumo Zero-Trust Security Platform — Design

> **Status: DESIGN (design only) — 2026-07-10. No code, no infrastructure.** Behind
> **[ADR-0023](../architecture/adr/0023-zero-trust-security-platform.md)** / **D-071**.
> **Replaces the previous security design (ADR-0022 superseded; ADR-0021 Performance unaffected).**
>
> **One `Security` context hosting a centralized Security Engine, applied across three zero-trust
> layers** (Platform / Merchant / Customer). It protects the Platform, Merchants, and Customers under
> **Zero-Trust**, **reuses** Kratos/Keto/Vault/AuditTrail/Rule-Engine/Workflow/Tracking/AI-Platform/
> Feature-Library/Performance/Observability, **duplicates nothing**, **owns no enforcement**, and
> **modifies no infrastructure**.
>
> **Grounding:** arch 13/14/15, doc 25, ADR-0006/0007/0008/0009, D-044/047/048, ADR-0016 (pattern),
> platform/01 (workflow), platform/02 (rule engine). Nothing contradicted.
>
> **Guardrails:** additive only; **enforcement stays where it lives** (infra + Identity/Kratos/Keto/Vault/
> @platform-http/Redis); **deterministic configured rules auto-enforce**, **AI proposes-only**, **platform
> containment approval-based** (Workflow); **security must not slow storefronts** (edge/cached/async/
> risk-based sync path, no blocking synchronous AI); WORM + chain-of-evidence audit; tenant-aware
> (ADR-0008); **infrastructure / public APIs / Feature-Flags API untouched.**

---

## 1. Architecture

```mermaid
flowchart TB
  REQ[Any request - zero trust] --> ZT[Zero-Trust Evaluator - SYNC: cached policy+risk+device+session]
  ZT --> DEC{allow / challenge / block / review}
  DEC --> ENF[Enforce at existing points: @platform/http, Kratos, rate-limiter]
  REQ -. signals .-> ASYNC[ASYNC deep analysis: Behavior/Threat/Fraud/AI -> update cached risk+reputation]
  subgraph ENGINE[Security Engine - one context, bounded modules]
    THR[Threat]; FRD[Fraud - Rule Engine]; RSK[Risk]; BEH[Behavior]; DEV[Device Trust]; SES[Session]
    POL[Policy + Rule Builder - Rule Engine]; AIS[AI Security - AI Platform, proposes-only]; INC[Incident - Workflow]
    SCN[Scanner + Attack Sim]; REP[Reputation - Threat Intel]
  end
  ENGINE --> ZT
  ENGINE --> SCORE[Multiple scores: platform/infra/merchant/store/customer/api/ai/compliance]
  ENGINE --> TL[Security Timeline]
  ENGINE -. reuse .-> REUSE[Kratos/Keto/Vault/AuditTrail/RuleEngine/Workflow/Tracking/AI/Observability]
  ENGINE -. telemetry .-> OBS[(Observability/Tracking)]
```

## 2. Context placement

**One `Security` context** hosting the Security Engine; **three layers are scopes**, not contexts:

| Layer        | Scope                                                                                                                              | Enforcement (reused, not owned)                                   |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| **Platform** | infra/cloud/K8s/container/APIs/secrets/CI-CD/supply-chain/AI-platform/admin/observability + SOC/incident/compliance/policy/risk/AI | infrastructure (mesh/WAF/CDN/Vault/CI/Falco) + arch 14            |
| **Merchant** | admin login/RBAC/staff/teams/sessions/MFA/passkeys/trusted-devices/approval-workflows/store-policies/merchant-audit                | Identity + Kratos + Keto (D-048/ADR-0007) + AuditTrail (ADR-0009) |
| **Customer** | customer login/checkout-protection/OTP/passkeys/fraud/credential-stuffing/ATO/device-fingerprint/bot/risk-scoring                  | Kratos (customer) + storefront + Payments + Rule Engine (fraud)   |

**No new context for enforcement**; the Security Engine is the shared brain all layers consume.

## 3. Aggregates & read models (`security`)

| Item                                                                      | Purpose                                                                                                                                                  |
| ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **SecurityPolicy** _(aggregate, per layer/scope)_                         | mode (`PolicyMode`: strict/balanced/relaxed/custom) + `SecurityRule[]`                                                                                   |
| **SecurityRule** _(aggregate — visual rule builder over the Rule Engine)_ | IF conditions (country/risk/failed-logins/AI-risk/…) THEN `RuleAction[]` (block/challenge/require_mfa/lock_session/notify/create_incident/manual_review) |
| **RiskAssessment** _(evaluation + read model)_                            | per subject: `RiskFactor`s (identity/session/device/risk/policy/permission/environment) → `RiskScore`                                                    |
| **ReputationEntry** _(threat-intelligence read model)_                    | malicious_ip/tor/vpn/proxy/asn/country/bot_network/attacker/credential_stuffing_list/device/behavior reputation                                          |
| **ThreatEvent** _(read model)_                                            | detections (suspicious login/API/priv-esc/abnormal-traffic/malware/exfiltration/ATO/session-abuse)                                                       |
| **SecurityTimeline** _(read model)_                                       | single chronological chain (failed-login→bot→rate-limit→risk↑→IP-blocked→admin-notified→incident-closed)                                                 |
| **Incident** _(aggregate)_                                                | detection→classification→containment (approval-based, Workflow)→recovery→postmortem→evidence                                                             |
| **SecurityScan** / **AttackSimulation** _(aggregate)_                     | vuln scan + sandboxed OWASP/brute-force/credential-stuffing/session-hijacking/bot sims → reports (**never production**)                                  |
| **DeviceTrust** _(aggregate/read model)_                                  | `DeviceFingerprint` + `TrustLevel`                                                                                                                       |
| **SecurityScore** _(read model)_                                          | the multiple scores (`ScoreType`) — current/trend/history/recommendations                                                                                |
| **SecurityAdvisory** _(proposes-only)_                                    | AI recommendations (IP attacked N stores / credential-stuffing 94% / new-country admin login / checkout abuse / suspicious API)                          |

## 4. Entities

`PolicyRuleClause`, `RuleActionStep`, `RiskFactorScore`, `ThreatIndicator`, `TimelineEvent`,
`EvidenceItem` (chain-of-evidence), `ScanFinding`, `SimulationCase`, `ContainmentStep`, `Recommendation`.
Children of the aggregates.

## 5. Value objects

`SecurityLayer` (platform/merchant/customer) · `PolicyMode` (strict/balanced/relaxed/custom) ·
`SecurityCondition` (**Rule Engine AST** — country/risk/failed_logins/ai_risk/velocity/device/session/…) ·
`RuleAction` (block/challenge/require_mfa/lock_session/notify/create_incident/manual_review) ·
`ZeroTrustDecision` (allow/challenge/block/review) · `RiskScore` (0–100) · `RiskFactor` (identity/session/
device/risk/policy/permission/environment) · `ReputationType` · `ThreatType` · `ThreatSeverity` ·
`DeviceFingerprint`/`TrustLevel` · `ScoreType` (platform/infra/merchant/store/customer/api/ai/compliance) ·
`AttackSimType` (sqli/xss/csrf/brute_force/credential_stuffing/session_hijacking/broken_auth/rate_limit/
bot) · `IncidentStage` · `ComplianceFramework`. Reuses D-048/arch-14 VOs.

## 6. Repositories (ports)

`SecurityPolicyRepository`, `SecurityRuleRepository`, `IncidentRepository`, `SecurityScanRepository`,
`DeviceTrustRepository`, `SecurityAdvisoryRepository`. Risk/reputation/threat/timeline/scores =
ClickHouse/Redis read models (Redis for hot cached risk/reputation on the sync path). Platform contract:
tx (ADR-0003), same-tx outbox, versioned; audit WORM + chain-of-evidence.

## 7. Application services & ports

- **Zero-Trust Evaluator (sync, cached, non-blocking):** `evaluate(request) → ZeroTrustDecision` from
  policy + cached `RiskScore` + `DeviceTrust` + session validity — edge/cached (D-044), **no synchronous
  AI**. Called by the enforcement points; **they enforce** the decision.
- **Engine modules (services):** `ThreatEngine`/`ReputationEngine` (correlate + enrich, async),
  `RiskEngine` (score), `BehaviorEngine` (baseline/anomaly, async), `DeviceTrustEngine`, `SessionEngine`,
  `FraudEngine` (Rule Engine), `PolicyEngine` (policies + rule builder, Rule Engine), `IncidentEngine`
  (Workflow), `ScannerEngine` (scan + sandboxed simulation), `AiSecurityEngine` (AI Platform — advisory).
- **Commands:** `SetPolicy`/`SetMode`, `CreateRule` (visual builder), `RunScan`/`RunAttackSimulation`,
  `OpenIncident`/`Contain` (approval → Workflow)/`Recover`/`Postmortem`, `UpdateReputation`,
  `GenerateAdvisory` (proposes-only), `AcceptAdvisory` (→ owning command).
- **Ports (deferred; observe/decide, never modify infra):** `IdpPort` (Kratos/Keto signals),
  `VaultPort` (metadata only), `WafPort`/`RateLimitPort` (edge/D-044), `MeshPort`/`RuntimePort`,
  `ThreatIntelFeedPort`, `AuditPort` (WORM).

## 8. Domain events + telemetry split

**Domain events (outbox, `security.*`):** `security.policy.updated`, `security.rule.triggered`,
`security.threat.detected`, `security.risk.elevated`, `security.incident.opened`/`.contained`/`.closed`,
`security.scan.completed`, `security.reputation.updated`, `security.advisory.generated` (with a
`layer` scope). Containment/policy/rule/remediation → `audit.entry.recorded` (**WORM + chain-of-
evidence**). **Security telemetry** (attack feed, timeline events, WAF/auth/rate-limit hits) stays
**observability/tracking** (arch 13/16) — not domain outbox.

## 9. Read / write boundaries

- **Reads (read-only signals):** Kratos/Keto (auth/permission), Vault (metadata), mesh/WAF/rate-limit
  (edge), CI/Falco (runtime), audit, observability, threat-intel feeds. **Never modifies infrastructure.**
- **Writes:** policies/rules/risk/reputation/threat/timeline/scores/incidents/scans/advisories + outbox.
  **Owns no enforcement:** the Evaluator **decides**, the existing enforcement points **enforce**;
  deterministic rule actions auto-execute at those points; **AI is proposes-only**; **platform
  containment is approval-based** (Workflow). Secret values never enter the schema.

## 10. API surface

- **Security Engine (RouteDefinitions + AdminGuard; `security:read`/`security:manage`; step-up for
  policy/containment):** `evaluate` (internal, called by enforcement points), policy/rule builder,
  scores, threat-intelligence center, security timeline, incidents (containment approval), scans/attack-
  simulation, advisories — scoped per layer (platform/merchant/customer). Net-new SOC/security surfaces
  → **UI approval**. **No existing public API modified.** AI → AI Platform; containment → Workflow;
  registers in the **Feature Library** (Sprint 2.3).

---

## Required flows

**Security Flow (zero-trust):** `request → evaluate(identity, session, device, risk, policy, permission,
environment) → ZeroTrustDecision (allow/challenge/block/review) → enforce at pipeline/Kratos → async
enrich (behavior/threat/fraud/AI) → update cached risk/reputation`.

**Threat Flow:** `signal (failed login / bot / suspicious API) → ThreatEngine correlate → ReputationEngine
enrich (IP/ASN/country/device) → RiskEngine score → PolicyEngine rule match → action (block/notify/
create_incident) → SecurityTimeline`.

**Incident Flow:** `detection → classification → containment (Workflow — approval for destructive) →
recovery → postmortem → evidence collection (WORM chain-of-evidence)`.

**AI Flow:** `signals → AiSecurityEngine analyze → SecurityAdvisory (proposes-only, e.g. "credential
stuffing 94%") → merchant/admin approve → action via owning context command → audit`. **AI never
auto-executes.**

---

## 11. Database additions (additive `security` schema)

`security_policies`, `security_rules`, `incidents` (+evidence), `security_scans`, `device_trust`,
`security_advisories`; risk/reputation/threat/timeline/scores = Redis (hot, sync path) + ClickHouse
(history/SOC). Audit WORM + hash-chained evidence. All tenant-scoped; **no cross-context FKs** (D-002);
expand-only; DDL later, **not now**.

## 12. Risks

1. **Zero-trust on the hot path slowing storefronts.** _Mitigation:_ sync path is cached/edge/non-
   blocking (policy + cached risk + device + session); deep analysis + AI are **async**; **no synchronous
   AI** (performance contract).
2. **Duplicating enforcement/infra.** _Mitigation:_ reuse Kratos/Keto/Vault/WAF/rate-limit/mesh; the
   engine decides, enforcement points enforce; no infra modification.
3. **AI auto-executing.** _Mitigation:_ AI proposes-only; only deterministic configured rules auto-act;
   destructive containment approval-based (Workflow).
4. **Attack simulation hitting production.** _Mitigation:_ sandboxed targets only; never production;
   reports only.
5. **Secrets exposure.** _Mitigation:_ metadata/expiry only; values stay in Vault.
6. **Threat-intel feed quality / false positives.** _Mitigation:_ confidence-scored reputation + Rule
   Engine shadow mode + human review for high-impact.
7. **Infra-signal / observability / feed dependencies (G-8).** _Mitigation:_ evaluator/policy/rule/
   incident logic testable on fixtures; signal/feed wiring deferred — never faked.

## 13. ADR impact

**New [ADR-0023](../architecture/adr/0023-zero-trust-security-platform.md)** — the 3-layer zero-trust
model + centralized Security Engine; **supersedes ADR-0022** (Performance/ADR-0021 unaffected). Reuses
arch 13/14/15, doc 25, ADR-0006/0007/0008/0009, D-044/047/048, platform/01/02, ADR-0016 (pattern),
Sprint 2.5 (AI), Sprint 2.3 (feature library). **No infrastructure / public API / Feature-Flags API
modified.**

## 14. Decision-log updates

**New D-071** (paired with ADR-0023): security is a **3-layer zero-trust platform** (Platform/Merchant/
Customer) served by **one `Security` context hosting a centralized Security Engine** (Threat/Fraud/Risk/
Behavior/Device-Trust/Session/Policy/AI/Incident/Scanner/Reputation modules, each bounded). Every request
is zero-trust-evaluated on identity/session/device/risk/policy/permission/environment → allow/challenge/
block/review; the **sync path is cached/edge/non-blocking (no synchronous AI)** and deep analysis is
**async**. **Deterministic configured rules auto-enforce** (block/MFA/lock/notify) at existing enforcement
points; **AI is proposes-only**; **platform containment is approval-based** (Workflow). Multiple independent
scores + a threat-intelligence center + a single security timeline + sandboxed attack simulation + a visual
rule builder (Rule Engine) + policy modes (strict/balanced/relaxed/custom). Reuses Kratos/Keto/Vault/
AuditTrail/Rule-Engine/Workflow/Tracking/AI-Platform/Feature-Library/Performance/Observability — **no
duplication, owns no enforcement, modifies no infrastructure**; audit is WORM + hash-chained chain-of-
evidence; **supersedes ADR-0022/D-070**. Infrastructure/public-APIs/Feature-Flags API untouched.

## 15. Sprint roadmap (milestones — later, approved build sprint)

M0 this design + ADR-0023 + D-071 (done). Then: **M1** Security domain (`SecurityPolicy`/`SecurityRule`,
`ZeroTrustEvaluator`, engine modules, `RiskAssessment`/`ReputationEntry`/`ThreatEvent`/`Incident`/
`SecurityScan`/`DeviceTrust`/`SecurityScore` contracts, advisory) — pure/offline-testable on fixtures;
**M2** application services + zero-trust evaluate (cached) + async enrichment + Rule-Engine/Workflow/AI/
threat-intel ports + translators; **M3** persistence (`security` schema + Redis hot cache + ClickHouse
read models — **deferred**); **M4** SOC/Security-Center + rule-builder + timeline surfaces + Feature-
Library registration; **deferred** — infra signal wiring (mesh/WAF/CDN/Vault/CI/Falco), threat-intel
feeds, ML behavior/fraud/bot detection, attack-simulation harness.

## 16. Future extensions

Continuous/adaptive authentication, ML behavior + ATO + bot models, external threat-intel + IP-reputation
feeds, automated (approval-gated) response runbooks, red-team/continuous-pentest, per-tenant security
benchmarks, edge-native zero-trust evaluation (WASM), and a dedicated **Trust & Safety** capability if
customer-side abuse grows. New rules/policies/modules/scores/reputation are additive — no core change;
enforcement upgrades happen in infrastructure (own ADRs).

---

## STOP — awaiting approval

Design only. Deliverables: this **design doc** + **ADR-0023** (3-layer zero-trust + Security Engine;
**supersedes ADR-0022**) + **D-071** + doc-22 update. **No code, no migrations, no infrastructure.** On
approval I will start at **M1 (Security Engine + zero-trust evaluator)** — pure, offline-testable,
additive-only — with **cached/non-blocking sync path, no synchronous AI, deterministic-rules-auto-enforce,
AI-proposes-only, containment-approval-based, no-duplication, owns-no-enforcement, WORM chain-of-evidence**
enforced from the first batch; infra/auth/rule-engine/threat-intel/observability dependencies reported
honestly.
