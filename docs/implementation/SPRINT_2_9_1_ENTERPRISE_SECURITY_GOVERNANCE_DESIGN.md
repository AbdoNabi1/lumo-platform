# Sprint 2.9.1 — Enterprise Security Governance — Design

> **Status: DESIGN (design only) — 2026-07-10. No code, no infrastructure.** Recorded by **D-073**.
>
> **Purely additive governance** on top of the **Zero-Trust Security Platform (ADR-0023 / D-071)** and
> the **Security Design Principles (doc 27 / D-072)**. **No redesign, no new bounded context** — every
> capability extends the existing `Security` context + the principles charter. Platform Security remains
> the single authority; Store Security consumes it; AI stays proposes-only.
>
> **Grounding:** ADR-0023 (zero-trust + Security Engine), doc 27 (principles), arch 03 §3 (data
> classification), ADR-0006 (PII), ADR-0008 (tenancy/RLS), ADR-0009 (WORM audit), arch 12 (feature-flag
> kill switches), Feature Library (Sprint 2.3), AI Platform (Sprint 2.5), arch 0.8 (fitness functions).
> Nothing contradicted.
>
> **Guardrails:** additive only; reuse all prior security architecture; **AI proposes-only**; owns no
> enforcement; **infrastructure / Docker / K8s / public APIs / Feature-Flags API untouched** (kill
> switches _consume_ the existing flag mechanism, they do not modify its API).

---

## 1. Architecture

Governance sits **above** the Security Engine (ADR-0023): it defines the SDLC gates + fitness functions
features must pass, classifies data, verifies isolation, provides kill switches + chaos simulation +
evidence vault + compliance readiness + per-store scoring — all additive, read-model-first, and
enforced where enforcement already lives (CI, Feature Flags, Vault, RLS, WORM audit).

```mermaid
flowchart TB
  subgraph GOV[Security Governance - additive to ADR-0023]
    SDLC[Secure SDLC gates]; FIT[Fitness functions - CI]; CLASS[Data classification]
    ISO[Tenant isolation scanner]; KILL[Emergency kill switches]; CHAOS[Security chaos - sandbox]
    STORE[Store security score]; ADV[AI security advisor - proposes-only]; EVID[Digital evidence vault - WORM]
    COMP[Compliance readiness]; CRYPTO[Crypto agility abstraction]
  end
  GOV --> ENGINE[Security Engine - ADR-0023]
  FIT -.-> CI[CI gate - arch 0.8; wiring additive]
  KILL -.-> FLAGS[Feature Flags kill-switch - arch 12; API unchanged]
  EVID -.-> WORM[(WORM audit + object storage - ADR-0009)]
  ISO -.-> RLS[Tenancy RLS - ADR-0008]
  CRYPTO -.-> KMS[KMS/HSM ports - doc 27]
```

## 2. New governance components (additive to the Security context)

| Component                                  | Part | Reuses                                                          |
| ------------------------------------------ | ---- | --------------------------------------------------------------- |
| **SecureSdlcGate**                         | 1    | Security ScannerEngine (ADR-0023) + CI (arch 0.8)               |
| **SecurityFitnessFunction** registry       | 2    | dependency-cruiser + custom lints (arch 0.8)                    |
| **CryptoProvider** (agility abstraction)   | 3    | doc 27 KMS/HSM ports; arch 14                                   |
| **DataClassification** policy              | 4    | arch 03 §3 + ADR-0006                                           |
| **TenantIsolationScan**                    | 5    | ADR-0008 (tenant-scoping/RLS)                                   |
| **KillSwitch**                             | 6    | arch 12 feature-flag kill-switch + Feature Library (Sprint 2.3) |
| **ChaosSecurityScenario**                  | 7    | ADR-0023 AttackSimulation/ScannerEngine                         |
| **StoreSecurityScore**                     | 8    | ADR-0023 SecurityScore                                          |
| **SecurityAdvisory** (extended)            | 9    | ADR-0023 AiSecurityEngine + AI Platform (Sprint 2.5)            |
| **EvidencePackage / DigitalEvidenceVault** | 10   | ADR-0023 Incident evidence + ADR-0009 WORM                      |
| **ComplianceReadiness**                    | 11   | ADR-0023 ComplianceStatus + doc 27 CompliancePackPort           |

## 3. Aggregates (new, `security` schema — additive)

| Aggregate                              | Purpose                                                                                                                                                                                                       |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **SecureSdlcGate**                     | a security gate (`SdlcGateType`: threat_model/design_review/dep_scan/secret_scan/sast/dast/container_scan/iac_scan/sbom/approval) + `required` + `status`; **no feature reaches prod without required gates** |
| **SecurityFitnessFunction**            | an architecture security rule + severity + CI-enforcement (Part 2 list)                                                                                                                                       |
| **TenantIsolationScan**                | continuous isolation verification: findings (cross-tenant access), `IsolationScore`, reports                                                                                                                  |
| **KillSwitch**                         | per-`KillSwitchTarget` (ai/integrations/checkout/payments/recommendations/search/feeds/api/storefront/admin) + `mode` (emergency_disable/read_only/maintenance/recovery) — **toggles existing flags**         |
| **ChaosSecurityScenario**              | a sandboxed security simulation (`ChaosScenarioType`) → report; **never production**                                                                                                                          |
| **EvidencePackage** _(immutable)_      | per-incident forensic package: logs/requests/responses/headers/events/hashes/screenshots + evidence timeline — WORM + hash-chained                                                                            |
| **ComplianceReadiness** _(read model)_ | per-framework (SOC2/ISO27001/PCI/GDPR/CCPA/HIPAA-future) readiness + gaps + report                                                                                                                            |
| **StoreSecurityScore** _(read model)_  | per-merchant score across passwords/MFA/tracking/API/fraud/integrations/permissions/checkout/admin/config/AI-exposure + recommendations                                                                       |

## 4. Entities

`GateResult`, `FitnessRuleViolation`, `IsolationFinding`, `ChaosStep`, `EvidenceItem` (hash-chained),
`ComplianceControl`, `ScoreDimension`, `Recommendation`. Children of the aggregates.

## 5. Value objects

`SdlcGateType` · `GateStatus` (pass/fail/waived) · `FitnessRule` (id + assertion + severity) ·
`CryptoAlgorithm` (aes/chacha20/rsa/ecc/pqc/future) · `DataClassification` (public/internal/confidential/
highly_confidential/restricted) · `ClassificationControl` (encryption/retention/audit/export/ai_access/
sharing/backup/recovery) · `IsolationScore` · `KillSwitchTarget` · `KillSwitchMode` · `ChaosScenarioType`
(secret_leak/api_abuse/credential_leak/sqli/bot/session_hijacking/ddos/webhook_abuse/rate_limit_abuse/
prompt_injection/supply_chain) · `EvidenceType` (log/request/response/header/event/hash/screenshot) ·
`ComplianceFramework` (soc2/iso27001/pci/gdpr/ccpa/hipaa) · `ReadinessStatus`. Reuses ADR-0023/doc-27 VOs.

## 6. Application services & ports

- **Governance services (pure):** `SdlcGateEvaluator` (feature → required gates → pass/fail),
  `FitnessFunctionEvaluator` (CI — the Part-2 rules), `DataClassifier` (object → classification →
  controls), `IsolationScanner` (cross-tenant detection + score), `KillSwitchController` (activate/
  deactivate — **approval-based for prod**, via Workflow), `ChaosRunner` (sandbox only), `StoreScoreCalculator`,
  `EvidenceSealer` (immutable, hash-chained), `ComplianceEvaluator`, `AdvisoryGenerator` (→ AI Platform,
  proposes-only).
- **`CryptoProvider` port (agility, Part 3):** `encrypt/decrypt/sign/verify(algorithm)` — pluggable AES/
  ChaCha20/RSA/ECC/**PQC** behind one interface; **no algorithm binding**; wraps the KMS/HSM ports
  (doc 27). Replacing an algorithm is a config/provider change, not an architectural change.
- **Commands:** `DefineSdlcGate`, `RunFitnessFunctions`, `ClassifyObject`, `RunIsolationScan`,
  `ActivateKillSwitch`/`Deactivate` (approval), `RunChaosScenario`, `ComputeStoreScore`,
  `SealEvidencePackage`, `AssessCompliance`, `GenerateAdvisory` (proposes-only).

## 7. Domain events

`security.sdlc_gate.evaluated`, `security.fitness_function.violated`, `security.data.classified`,
`security.tenant_isolation.scanned`, `security.kill_switch.activated`/`.deactivated`,
`security.chaos.simulated`, `security.store_score.updated`, `security.evidence.sealed`,
`security.compliance.assessed`, `security.advisory.generated`. All → `audit.entry.recorded` (WORM +
chain-of-evidence). Security telemetry stays observability/tracking (arch 13/16).

## 8. Read / write boundaries

Governance is **read-model-first + config**: it consumes signals (scanner/CI/isolation/flags/audit/
compliance) and owns gates/fitness-rules/classifications/isolation-scans/kill-switches/chaos/evidence/
compliance/scores + advisories. **Owns no enforcement** — fitness functions run in **CI** (arch 0.8),
crypto via **ports** (KMS/HSM), isolation via **RLS** (ADR-0008), kill switches via the **existing flag
mechanism** (arch 12 — API unchanged), evidence via **WORM** (ADR-0009). AI **proposes only**; kill-
switch/containment for production is **approval-based** (Workflow). Secret **values** never enter schemas.

## 9. Security Governance Model

Every feature, before Production, passes: **threat model → security design review → SAST/DAST/dependency/
secret/container/IaC scan → SBOM → security approval gate** (Part 1) **and** the mandatory **security
fitness functions** (Part 2); it must consume the **Security SDK** (doc 27 §10), register in the
**Feature Library** (principle 18), classify its data (Part 4), and preserve tenant isolation (Part 5).
The 22 principles (doc 27) are the invariants; **changing any requires an ADR**.

## 10. Security Fitness Functions (mandatory CI validations, Part 2)

No secret in source code · no API without authentication · no API without authorization · no API without
audit · no public endpoint without rate limit · every service uses the Security SDK · no direct Vault
bypass · no direct database access outside repositories · no PII logging · no insecure HTTP · every
feature registered in the Feature Library · every service exposes a health endpoint · every service
exposes security metadata. **These extend the existing dependency-cruiser gate (arch 0.8)** as additive
custom lints + arch rules; CI wiring is additive (define the contract now; enforce in the build later).

## 11. Compliance strategy (Part 11)

`ComplianceReadiness` maps each framework (SOC2/ISO27001/PCI-DSS/GDPR/CCPA/HIPAA-future) to controls
already satisfied by the architecture (WORM audit, encryption, least-privilege, DSAR, consent, PII
minimization, data classification, isolation) + gaps → **readiness reports**. The context tracks
readiness + evidence; external audit/certification is a separate process (the platform provides the
evidence via the Evidence Vault + audit trail). PCI scope stays minimized (no PAN — arch 14).

## 12. API surface

Admin/governance APIs (RouteDefinitions + AdminGuard; `security:read`/`security:govern`; step-up for
kill-switch + waivers): SDLC gate status, fitness-function results, data-classification policy, isolation
scans/score, **kill switches** (activate/read-only/maintenance/recovery — approval), chaos runs (sandbox),
store security scores, evidence packages (read-only, immutable), compliance readiness, advisories. Net-new
governance surfaces → **UI approval**. **No existing public API or Feature-Flags API modified** (kill
switches consume the flag mechanism). Registers in the Feature Library.

## 13. Risks

1. **Fitness functions / SDLC gates blocking delivery.** _Mitigation:_ required-vs-optional per risk;
   waivers are audited + time-boxed + approval-based; they extend the existing arch-0.8 gate (CI wiring
   additive, not a runtime change).
2. **Kill switches misuse / recovery.** _Mitigation:_ approval-based activation (Workflow), explicit
   recovery mode, audited; they toggle existing flags (no Feature-Flags API change).
3. **Chaos hitting production.** _Mitigation:_ sandbox targets only; never production; reports only.
4. **Evidence tampering.** _Mitigation:_ WORM + hash-chained + immutable object storage (ADR-0009).
5. **Crypto-agility abstraction overhead / correctness.** _Mitigation:_ single `CryptoProvider` port,
   algorithm as config, KMS/HSM-backed; PQC slots in without redesign.
6. **Data-classification adoption.** _Mitigation:_ classify-by-default (secure-by-default, principle 4);
   fitness function flags unclassified stored objects.
7. **Tenant-isolation false negatives.** _Mitigation:_ continuous scanner + RLS defense-in-depth
   (ADR-0008); isolation score + reports.
8. **Compliance overclaim.** _Mitigation:_ tracks readiness + evidence, not certification.
9. **CI/infra dependencies (G-8).** _Mitigation:_ gate/fitness/classification/isolation/evidence logic
   testable on fixtures; CI + object-storage wiring deferred — never faked.

## 14. ADR impact

**None new.** Additive to **ADR-0023** (zero-trust + Security Engine) and **doc 27** (principles —
extended with #21 Security Fitness Functions + #22 Architecture Security Review). Reuses arch 03 §3,
ADR-0006/0008/0009, arch 12 (kill switches), arch 0.8 (fitness functions), Feature Library (Sprint 2.3),
AI Platform (Sprint 2.5). **No infrastructure / public API / Feature-Flags API modified.** If the team
wants the Secure SDLC gate model or crypto-agility abstraction formalized as its own ADR, it can be
added — but per "additive governance" it is not required.

## 15. Decision-log updates

**New D-073** (recorded): Enterprise Security Governance is **purely additive** to ADR-0023 + doc 27 —
**no new context/ADR/redesign**. Adds a Secure SDLC gate model (threat-model→design-review→SAST/DAST/
dep/secret/container/IaC scan→SBOM→approval; no feature to prod without required gates), **mandatory
security fitness functions** (extend the arch-0.8 dependency-cruiser gate as CI validations), a
**`CryptoProvider` crypto-agility abstraction** (AES/ChaCha20/RSA/ECC/PQC — no algorithm binding), a
**5-level data classification** (public→restricted) driving encryption/retention/audit/export/AI-access/
sharing/backup/recovery, **continuous tenant-isolation verification** (scanner/score/reports over
ADR-0008 RLS), **global emergency kill switches** (per subsystem; emergency-disable/read-only/maintenance/
recovery — consume the arch-12 flag mechanism, approval-based for prod, **Feature-Flags API unchanged**),
**security chaos engineering** (sandboxed simulations, never production), a **per-merchant Store Security
Score**, an **extended AI Security Advisor** (proposes-only), an **immutable Digital Evidence Vault**
(WORM + hash-chained per incident), and **compliance readiness** (SOC2/ISO/PCI/GDPR/CCPA/HIPAA-future
reports). doc 27 gains principles #21 (fitness functions) + #22 (architecture review). Platform Security
remains the single authority; Store Security consumes it; AI proposes-only; owns no enforcement; infra/
public-APIs/Feature-Flags API untouched.

## 16. Future extensions

Post-quantum crypto rollout (via `CryptoProvider`), HSM/confidential-computing backends, external SOC/MDR
integration, bug-bounty intake, automated (approval-gated) remediation runbooks, SOC2/ISO evidence
automation from the Evidence Vault, continuous compliance monitoring, and per-tenant isolation formal
verification. New gates/rules/classifications/scenarios/frameworks are additive — no core change.

---

## STOP — awaiting approval

Design only. Deliverables: this **design doc** + **D-073** + **doc 27** extended (principles #21/#22).
**No new ADR/context/redesign** (additive to ADR-0023 + doc 27). **No code, no migrations, no
infrastructure.** On approval these fold into the Security build (M1+) — pure, offline-testable,
additive-only — with fitness-functions-in-CI, secure-by-default classification, approval-based kill
switches, sandboxed chaos, WORM evidence, and AI-proposes-only enforced from the first batch; CI/object-
storage/KMS/HSM dependencies reported honestly.
