# Sprint 2.9 — Platform Security Foundation — Design

> **Status: DESIGN (design only) — 2026-07-10. No code, no infrastructure.** Behind
> **[ADR-0022](../architecture/adr/0022-platform-security-foundation-two-layer.md)** / **D-070**.
> **Refines the Security portion of ADR-0021** into a two-layer model (Performance context unaffected).
>
> **Two layers, no duplication:**
>
> - **Layer 1 — Platform Security** (`@platform/platform-security`) — the **highest security authority**,
>   protecting Lumo itself (infra/APIs/services/DBs/containers/K8s/CI-CD/admin/AI/internal/public). Owns
>   **policy + posture + SOC + incident**, and **governs (does not reimplement or modify) infrastructure
>   enforcement**.
> - **Layer 2 — Store Security** (= ADR-0021 Security context, recast) — **consumes** Layer 1; owns only
>   fraud / checkout protection / customer-login protection / store alerts. **Must not duplicate.**
>
> **Grounding:** arch 13/14/15, doc 25, ADR-0006/0007/0008/0009, D-044 (Redis), D-047 (transport), D-048
> (auth), ADR-0021 (posture pattern), platform/01 (workflow), platform/02 (rule engine — fraud), Sprint
> 2.5 (AI). Nothing contradicted.
>
> **Guardrails:** additive only; **enforcement is infrastructure — governed/observed, never reimplemented
> or modified**; **no duplicated auth/encryption/secrets/rate-limit/WAF/threat-detection**; **AI proposes
> only** (never auto-executes; containment approval-based via Workflow); WORM + chain-of-evidence audit;
> tenant-aware (ADR-0008); **infrastructure / public APIs / Feature-Flags API untouched.**

---

## 1. Architecture

Infrastructure controls **enforce**; Platform Security **defines policy, ingests signals, scores
posture, runs the SOC, and orchestrates incidents**. Store Security consumes Layer-1 shared services.

```mermaid
flowchart TB
  subgraph INFRA[Infrastructure enforcement - governed, NOT modified]
    MESH[Service mesh mTLS / zero-trust]; WAF[WAF / Bot / DDoS - edge/CDN]; VAULT[Vault - secrets/rotation]
    CI[CI: SBOM + dep/image scan + signing]; FALCO[Runtime - Falco/K8s]; RL[Redis RateLimiter - D-044]
    IDP[Kratos/Keto - D-048]; AUD[(AuditTrail WORM - ADR-0009)]
  end
  INFRA -->|signals| L1[Layer 1 - Platform Security]
  POL[(SecurityPolicy - single source)] -->|governs| INFRA
  L1 --> SOC[Security Operations Center]
  L1 --> POST[SecurityPosture / Score]
  L1 --> INC[Incident -> Workflow containment, approval-based]
  L1 --> SCAN[VulnerabilityScan / PenTest / SupplyChainAttestation]
  L1 --> ADV[SecurityAdvisory - AI Platform, proposes-only]
  L1 -->|shared services| L2[Layer 2 - Store Security: fraud/checkout/login/alerts]
  L1 -. telemetry .-> OBS[(Observability/Tracking - arch 13/16)]
```

## 2. Bounded-context placement

| Concern                                                                                                                                   | Owner                                                                                                                            |
| ----------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Platform policy, posture/score, SOC, incident, threat orchestration, scans, pentest, compliance, supply-chain, backup-health, security AI | **Platform Security** (Layer 1, new)                                                                                             |
| Store fraud, checkout protection, customer-login protection, store alerts                                                                 | **Store Security** (Layer 2 = ADR-0021 Security, consumes Layer 1)                                                               |
| **Enforcement (governed, not owned):** WAF/DDoS/mTLS/Vault/CI-scan/Falco/rate-limit/auth/audit                                            | **Infrastructure** + Identity/Kratos/Keto (D-048), Vault/arch 14, Redis (D-044), `@platform/http` (D-047), AuditTrail (ADR-0009) |

**No new context for enforcement** — it stays infra + existing contexts; the two new/recast contexts
own **policy + posture + response**, not enforcement.

## 3. Aggregates & read models (`platform_security`)

| Item                                               | Purpose                                                                                                                       |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| **SecurityPolicy** _(the single source)_           | auth/API/WAF/rate-limit/encryption/zero-trust/compliance policy that **governs** infra controls (no duplication)              |
| **SecurityPosture / SecurityScore** _(read model)_ | platform/tenant/store score + trend + recommendations                                                                         |
| **SecurityOperationsCenter (SOC)** _(read model)_  | threat timeline, attack feed/map, critical alerts, attack origins, top attackers, live status, health                         |
| **ThreatEvent** _(read model)_                     | suspicious login/API/privilege-escalation/abnormal-traffic/malware/exfiltration/ATO/session-abuse (from infra + auth signals) |
| **Incident** _(aggregate)_                         | detection → classification → **containment (approval-based, Workflow)** → recovery → postmortem → evidence collection         |
| **VulnerabilityScan** / **PenTest**                | scan admin/storefront/API/themes/integrations/AI; automated OWASP-Top-10/API/authn/authz/business-logic (from CI/DAST)        |
| **SupplyChainAttestation** _(read model)_          | SBOM + dependency/image scan + signatures + CI verification                                                                   |
| **ComplianceStatus** _(read model)_                | GDPR/CCPA/SOC2/ISO27001/PCI-DSS posture                                                                                       |
| **BackupHealth** _(read model)_                    | snapshots/PITR/cross-region/geo-replication/RPO/RTO/restore-verification (**infra-owned**, surfaced)                          |
| **SecurityAdvisory** _(proposes-only)_             | AI: anomaly/incident analysis/remediation/report/risk prediction — **never auto-executes**                                    |

**Store Security (Layer 2, `store_security`):** `FraudRiskSignal` (Rule Engine), `StoreSecurityScore`,
`StoreAlert`, `CheckoutProtectionConfig`, `CustomerLoginProtectionConfig` — **consume Layer 1**.

## 4. Entities

`PolicyRule`, `ThreatIndicator`, `AttackOrigin`, `EvidenceItem` (chain-of-evidence), `ScanFinding`,
`PenTestCase`, `ContainmentStep`, `Attestation`, `RemediationProposal`. Children of the aggregates.

## 5. Value objects

`SecurityLayer` (platform/store) · `PolicyType` (auth/api/waf/ratelimit/encryption/zerotrust/compliance) ·
`ThreatType` (suspicious_login/suspicious_api/priv_esc/abnormal_traffic/malware/exfiltration/ato/
session_abuse) · `ThreatSeverity` · `BotSignal` (credential_stuffing/brute_force/fake_account/fake_review/
fake_checkout/inventory_scrape/price_scrape/spam/ai_crawler) · `DdosLayer` (l3/l4/l7) · `AttackVector`
(sqli/xss/csrf/ssrf/rce/path_traversal/command_injection/file_upload) · `IncidentStage` (detection/
classification/containment/recovery/postmortem) · `ContainmentAction` (approval-gated) · `RiskScore` ·
`ComplianceFramework` (gdpr/ccpa/soc2/iso27001/pci) · `RpoRto` · `ScanTarget` (admin/storefront/api/theme/
integration/ai) · `ScoreBand`. Reuses D-048/arch-14 VOs.

## 6. Repositories (ports)

`SecurityPolicyRepository`, `IncidentRepository`, `VulnerabilityScanRepository`, `PenTestRepository`,
`SupplyChainAttestationRepository`, `ComplianceStatusRepository`, `SecurityAdvisoryRepository`; Store:
`FraudRiskSignalRepository`, `StoreAlertRepository`. Posture/SOC/threat = ClickHouse read models.
Platform contract: tx (ADR-0003), same-tx outbox, versioned; audit WORM + chain-of-evidence.

## 7. Application services & ports

- **Domain services (pure):** `PolicyEvaluator` (policy → governs infra), `PostureScorer`,
  `ThreatCorrelator` (signals → ThreatEvent), `IncidentOrchestrator` (→ Workflow, approval-based
  containment), `ComplianceEvaluator`, `SupplyChainVerifier`, `AdvisoryGenerator` (→ AI Platform,
  proposes-only). Store: `FraudRiskEvaluator` (Rule Engine), `StoreAlertGenerator`.
- **Infra signal/govern ports (interfaces only — deferred; observe/govern, never modify):** `MeshPort`
  (mTLS/zero-trust status), `WafPort`/`DdosPort` (edge signals + rule policy), `VaultPort` (secret
  metadata/expiry — never values), `CiScanPort` (SBOM/scan/sign), `RuntimePort` (Falco/K8s),
  `RateLimitPort` (Redis, D-044), `IdpPort` (Kratos/Keto signals, D-048), `AuditPort` (WORM, ADR-0009).
- **Commands:** `SetSecurityPolicy`, `RunScan`/`RunPenTest`, `OpenIncident`/`ClassifyIncident`/
  `ProposeContainment` (approval → Workflow) /`Recover`/`RecordPostmortem`, `EvaluateCompliance`,
  `GenerateAdvisory` (proposes-only). Store: `FlagFraud`, `RaiseStoreAlert`, `ConfigureCheckoutProtection`.

## 8. Domain events + telemetry split

**Domain events (outbox):** `platform_security.policy.updated`, `platform_security.threat.detected`,
`platform_security.incident.opened` / `.contained` / `.resolved`, `platform_security.scan.completed`,
`platform_security.compliance.evaluated`, `platform_security.advisory.generated`;
`store_security.fraud.flagged`, `store_security.alert.raised`. Containment/policy/remediation →
`audit.entry.recorded` (WORM + chain-of-evidence). **Security telemetry** (attack feed, WAF/DDoS hits,
auth events, rate-limit hits) stays **observability/tracking** (arch 13/16) — not domain outbox.

## 9. Read / write boundaries

- **Reads (read-only signals):** mesh/WAF/DDoS/Vault(metadata)/CI-scan/Falco/rate-limit/auth/audit +
  observability. **Never modifies infrastructure** (no Docker/K8s/CI/infra changes).
- **Writes:** policy/posture/SOC/incident/scan/compliance/attestation read models + advisories + outbox;
  Store: fraud/alert/protection config. **Owns no enforcement**; remediation routes through owning
  contexts' commands (permission + audit); **containment is approval-based** (Workflow). Secret **values**
  never enter these schemas.

## 10. Database additions (additive)

- **`platform_security` schema:** `security_policies`, `incidents` (+evidence), `vulnerability_scans`,
  `pen_tests`, `supply_chain_attestations`, `compliance_status`, `security_advisories`; SOC/posture/
  threat = ClickHouse read models. **`store_security` schema:** `fraud_risk_signals`, `store_alerts`,
  `checkout_protection_configs`, `customer_login_protection_configs`. Audit WORM + hash-chained
  evidence. All tenant-scoped; **no cross-context FKs** (D-002); expand-only; DDL later, **not now**.

## 11. API surface

- **Platform Security (RouteDefinitions + AdminGuard; `security:read`/`security:manage`; step-up for
  policy/containment):** SOC dashboard, posture/score, policy management, scans/pentest, incidents
  (containment approval), compliance, supply-chain attestations, backup health, advisories (internal/
  staff surfaces).
- **Store Security (`store_security:*`):** fraud posture, store alerts, checkout/login protection config.
  Net-new SOC/security surfaces → **UI approval**. **No existing public API modified.** AI → AI Platform;
  containment → Workflow; both register in the **Feature Library** (Sprint 2.3).

## 12. Risks

1. **Reimplementing/modifying infrastructure** (the cardinal risk). _Mitigation:_ enforcement stays
   infra (mesh/WAF/CDN/Vault/CI/Falco); Platform Security defines policy + observes + orchestrates;
   arch fitness rule forbids infra modification.
2. **Layer duplication.** _Mitigation:_ Layer 1 = authority, Layer 2 consumes; no duplicated auth/
   encryption/secrets/rate-limit/WAF/threat-detection.
3. **AI auto-executing security actions.** _Mitigation:_ proposes-only; **containment approval-based**
   (Workflow); remediation via owning commands + audit.
4. **Secrets exposure.** _Mitigation:_ only metadata/expiry in schemas; values stay in Vault.
5. **Performance impact.** _Mitigation:_ edge/async/background/cached/risk-based validation (reuse
   D-044/doc 25) — security must not noticeably slow the storefront.
6. **Compliance/pentest overclaim.** _Mitigation:_ the context tracks posture + orchestrates; external
   audit/legal is separate; PCI scope stays minimized (no PAN — arch 14).
7. **Backup/DR ownership.** _Mitigation:_ infrastructure-owned; surfaced as RPO/RTO/health read model.
8. **Infra-signal / observability / ClickHouse dependencies (G-8).** _Mitigation:_ policy/posture/
   incident/scan logic testable on fixtures; signal wiring deferred — never faked.

## 13. ADR impact

**New [ADR-0022](../architecture/adr/0022-platform-security-foundation-two-layer.md)** — the two-layer
model (Platform Security authority + Store Security consumer); **refines the Security portion of
ADR-0021** (Performance context unaffected). Reuses arch 13/14/15, doc 25, ADR-0006/0007/0008/0009,
D-044/047/048, platform/01/02, ADR-0021 (pattern), Sprint 2.5. **No infrastructure, public API, or
existing enforcement contract modified** (changing arch 14 controls still needs its own ADR).

## 14. Decision-log updates

**New D-070** (paired with ADR-0022): security is a **two-layer model** — **Platform Security** (Layer 1,
new context, the highest authority protecting Lumo infra/APIs/services/DBs/containers/K8s/CI-CD/admin/AI/
internal/public) owns **policy + posture/score + SOC + incident + scans/pentest + supply-chain + compliance

- backup-health + security-AI**, and **governs (never reimplements or modifies) the infrastructure
  enforcement** (mesh mTLS/zero-trust, WAF/Bot/DDoS edge, Vault secrets/rotation, CI SBOM/scan/signing,
  Falco runtime, Redis rate-limit D-044, Kratos/Keto auth D-048, WORM audit ADR-0009); **Store Security**
  (Layer 2, recast ADR-0021 Security context) **consumes** Layer 1 and owns only fraud/checkout-protection/
  customer-login-protection/store-alerts — **no duplication**. AI **proposes only** (never auto-executes;
  containment approval-based via Workflow); audit is **WORM + hash-chained chain-of-evidence**; secure ≠
  slow (edge/async/cached/risk-based, D-044/doc 25); the §Architectural-Principles (platform-owns-protection,
  store-consumes, zero-trust, least-privilege, defense-in-depth, secure/deny-by-default, privacy-by-design)
  are recorded as governance. Infrastructure/public-APIs/Feature-Flags API untouched.

## 15. Sprint roadmap (milestones — later, approved build sprint)

M0 this design + ADR-0022 + D-070 (done). Then: **M1** Platform Security domain (`SecurityPolicy`,
posture/SOC/threat read-model contracts, `Incident`, `VulnerabilityScan`/`PenTest`, `SupplyChainAttestation`,
`ComplianceStatus`, advisory) + Store Security (fraud/alert/protection) — pure/offline-testable on
fixtures; **M2** application services + infra signal/govern ports + AI-advisory (proposes-only) + incident-
Workflow + translators; **M3** persistence (`platform_security`/`store_security` schemas + migrations +
repos; ClickHouse SOC/posture read models — **deferred**); **M4** SOC/Security-Center admin surfaces +
Feature-Library registration; **deferred** — mesh/WAF/CDN/Vault/CI/Falco signal wiring, DAST/pentest
integrations, threat-intel/IP-reputation feeds, ML anomaly detection, backup/DR orchestration (infra).

## 16. Future extensions

Threat-intel + IP-reputation feeds, ML-based anomaly/ATO/bot detection, automated (approval-gated)
containment runbooks, SOC2/ISO evidence automation, red-team/continuous-pentest integrations, per-tenant
security scoring benchmarks, and a dedicated **Trust & Safety** context if store-side abuse grows. New
policies/threats/scanners/attestations are additive — no core change; enforcement upgrades happen in
infrastructure (own ADRs).

---

## Requirements → design mapping

| Requirement                             | Where                                      | Requirement              | Where                               |
| --------------------------------------- | ------------------------------------------ | ------------------------ | ----------------------------------- |
| Two layers                              | §2 (Platform=L1, Store=L2)                 | Runtime security         | §7 RuntimePort (Falco/K8s — infra)  |
| Identity security (MFA/passkeys/device) | Identity+Kratos (D-048) + §3 threat        | Threat detection         | §3 ThreatEvent + SOC                |
| API security                            | @platform/auth+http (D-047/48) + §3 policy | SOC                      | §3 SecurityOperationsCenter         |
| WAF                                     | infra + §3 SecurityPolicy (WAF rules)      | Incident response        | §3 Incident (Workflow)              |
| Bot protection                          | §5 BotSignal + WafPort                     | Vulnerability scanner    | §3 VulnerabilityScan                |
| DDoS                                    | §5 DdosLayer + edge/CDN (infra)            | Penetration testing      | §3 PenTest                          |
| Secrets                                 | Vault + §7 VaultPort (metadata only)       | Compliance               | §3 ComplianceStatus                 |
| Encryption                              | arch 14 + ADR-0006 (per-tenant/envelope)   | Security score           | §3 SecurityScore                    |
| Zero trust                              | mesh mTLS + §3 SecurityPolicy              | Backup & DR              | §3 BackupHealth (infra)             |
| Supply chain                            | §3 SupplyChainAttestation (CI)             | Audit                    | WORM + chain-of-evidence (ADR-0009) |
| Rate limiting                           | Redis (D-044) + §3 policy                  | Security AI              | §3 SecurityAdvisory (proposes-only) |
| Store: fraud/checkout/login/alerts      | §3 Store Security (L2)                     | Performance / Principles | §12 / governance                    |

---

## STOP — awaiting approval

Design only. Deliverables: this **design doc** + **ADR-0022** (two-layer Platform Security) + **D-070** +
doc-22 rows (Platform Security; recast Security→Store Security). **Refines ADR-0021's Security portion.**
**No code, no migrations, no infrastructure.** On approval I will start at **M1 (Platform + Store Security
domains)** — pure, offline-testable, additive-only — with **enforcement-stays-infra, no-duplication,
proposes-only, containment-approval-based, WORM chain-of-evidence** enforced from the first batch; mesh/
WAF/CI/Vault/Falco/observability dependencies reported honestly.
