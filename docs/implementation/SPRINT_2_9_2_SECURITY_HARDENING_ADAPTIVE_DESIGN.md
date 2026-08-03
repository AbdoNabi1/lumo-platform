# Sprint 2.9.2 — Enterprise Security Hardening & Adaptive Security — Design

> **Status: DESIGN (design only) — 2026-07-10. No code, no infrastructure.** Recorded by **D-074**.
>
> **This sprint is ~90% already designed** across **ADR-0021**, **ADR-0023** (zero-trust + Security
> Engine), **doc 27** (22 security principles), and **D-071/D-072/D-073**. Per its own instruction it
> **extends** them additively within the single **`Security` context** — **no new context, no new ADR,
> no redesign**. This is a **confirmation + delta** doc: it maps every Part to its existing decision and
> details only the genuinely-new additive pieces.
>
> **Guardrails (unchanged):** additive only; Security context is the single authority; **AI proposes-only**;
> owns no enforcement; zero-trust; performance-first (cached/edge/non-blocking sync, no synchronous AI);
> **infrastructure / Docker / K8s / Feature-Flags API / public APIs untouched**; no duplicated security;
> no SDK bypass.

---

## Coverage: every Part → existing decision

| Part                                                                                                                       | Already designed in                              | Delta this sprint                                                                               |
| -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ | ----------------------------------------------------------------------------------------------- |
| 1 Mandatory Security SDK (`evaluate()`)                                                                                    | doc 27 §10 + ADR-0023 amendment                  | — (confirmed: single entry for auth/authz/tenant/security/risk/audit/rate-limit/session/policy) |
| 2 SDK Enforcement (CI/fitness/import rules — build fails on bypass)                                                        | doc 27 §21 + **D-073**                           | — (fitness function: `every-service-uses-Security-SDK`, `no-Vault-bypass`)                      |
| 3 API Security Contract (auth/authz/isolation/in-out-validation/rate-limit/policy/audit/idempotency/error-masking/headers) | doc 27 §12/§22 + D-073 SDLC gates + D-047        | + future-validator registry (additive)                                                          |
| 4 Runtime Policy Engine (visual rule builder, versioning/rollback)                                                         | ADR-0023 PolicyEngine + rule builder (**D-071**) | —                                                                                               |
| 5 Adaptive Security (risk-level → graduated action)                                                                        | ADR-0023 zero-trust decision + RiskEngine        | **NEW: AdaptiveResponse matrix (§Delta)**                                                       |
| 6 Supply Chain (SBOM/provenance/signing/trusted-publishers)                                                                | D-073 + doc 27 §20 future-ready                  | **+ SLSA/Sigstore/in-toto provider ports (§Delta)**                                             |
| 7 RASP (memory/injection/integrity/process/tampering)                                                                      | doc 27 §11 + ADR-0023 amendment                  | **NEW: RASP rule types (§Delta)**                                                               |
| 8 Continuous Validation                                                                                                    | doc 27 §13 + D-073                               | —                                                                                               |
| 9 API Gateway Security Pipeline (ordered)                                                                                  | ADR-0023 amendment §12 + D-047                   | **confirmed order (§Delta)**                                                                    |
| 10 Threat Intelligence                                                                                                     | ADR-0023 ReputationEngine (**D-071**)            | —                                                                                               |
| 11 Session Security (rotation/binding/impossible-travel/concurrent/risk)                                                   | ADR-0023 SessionEngine                           | **NEW: session-security VOs + risk read model (§Delta)**                                        |
| 12 Governance                                                                                                              | doc 27 (22 principles) + D-073                   | —                                                                                               |
| 13 AI Security Advisor                                                                                                     | ADR-0023 AiSecurityEngine + Sprint 2.5           | — (proposes-only)                                                                               |
| 14 Future Ready (passwordless/WebAuthn/HSM/KMS/confidential-compute/PQC/SOC/MDR/bug-bounty)                                | doc 27 §20 extension ports                       | —                                                                                               |

**Conclusion:** the security architecture (Sprints 2.9 → 2.9.2) is now fully specified within the
Security context. Further security "hardening" sprints would restate D-071/D-072/D-073/D-074.

## Delta (the only new additive items)

1. **AdaptiveResponse matrix (Part 5)** — extends the ADR-0023 zero-trust decision from
   {allow/challenge/block/review} to a **risk-level → graduated action** policy owned by the PolicyEngine:
   `RiskLevel` (low/medium/high/critical) → `ResponseAction[]` (allow, require_mfa, captcha, step_up,
   session_restriction, temp_lock, block, create_incident, notify_security). **AI may recommend; the
   rules decide** (deterministic; AI stays proposes-only). Aggregate: `AdaptiveResponsePolicy` (versioned,
   testable, rollbackable — reuses the Rule Engine, platform/02). Event: `security.adaptive_response.triggered`.
2. **Enterprise Session Security (Part 11)** — extends the ADR-0023 `SessionEngine` (reusing Kratos
   sessions, D-048): VOs `SessionBinding` (bind to device/IP), `ImpossibleTravelSignal`,
   `ConcurrentSessionRule`, `SessionRotationPolicy`; read model `SessionRiskScore`. Events:
   `security.session.risk_elevated`, `security.session.rotated`. Session risk feeds the AdaptiveResponse
   matrix.
3. **RASP rule types (Part 7)** — extends doc 27 §11 RASP: `RaspRuleType` (memory_protection,
   injection_detection, runtime_integrity, process_monitoring, code_tampering, runtime_policy) —
   in-process, integrated with the Security SDK; event `security.rasp.violation_detected`.
4. **Supply-chain provider ports (Part 6)** — `SlsaPort`, `SigstorePort`, `InTotoPort`,
   `ProvenancePort`, `TrustedPublisherPort` — interfaces only (extend doc 27 future-ready); providers
   added without redesign.
5. **API Gateway pipeline order (Part 9), confirmed:** `authenticate → tenant-validate → authorize →
risk → threat → policy → rate-limit → validation → audit → business logic` — the D-047 pipeline +
   the ADR-0023 zero-trust steps, executed via the Security SDK; **no shortcuts.**

Everything else already has aggregates/entities/VOs/services/events/boundaries in ADR-0023 + doc 27 +
D-071/D-073; those apply unchanged.

## 16-part output (by reference + delta)

1. **Architecture** — ADR-0023 §1 (Security Engine + zero-trust) + the AdaptiveResponse layer (§Delta).
2. **Bounded-context placement** — **Security** (single authority); no new context.
   3–5. **Aggregates / entities / VOs** — ADR-0023 + doc 27, **plus** `AdaptiveResponsePolicy`, session-
   security VOs + `SessionRiskScore`, `RaspRuleType`, supply-chain ports (§Delta).
3. **Services** — ADR-0023 engine modules + `AdaptiveResponder` (risk→action, deterministic),
   `SessionRiskEvaluator`, `RaspEnforcer`; AI advisor proposes-only.
4. **Domain events** — `security.*` (ADR-0023/D-071) + the 4 new delta events above.
5. **API surface** — the Part-9 pipeline (via the SDK); policy/adaptive/session/RASP/supply-chain admin
   (RouteDefinitions + AdminGuard); **no existing/public/Feature-Flags API modified.**
6. **Read models** — SOC/posture/scores/timeline (ADR-0023) + `SessionRiskScore` (§Delta).
7. **Security flow** — `request → SDK.evaluate(identity/session/device/risk/policy/permission/environment)
→ RiskLevel → AdaptiveResponsePolicy → ResponseAction (allow/MFA/captcha/step-up/restrict/lock/block/
incident/notify) → enforce at existing points → async enrich` (cached/non-blocking; no synchronous AI).
8. **Risks** — as D-071/D-073: adaptive actions must be deterministic (AI advises only); session
   binding must not break legitimate roaming (risk-scored, not hard-blocked); RASP off the hot path;
   pipeline order must not add latency (cached); supply-chain/CI/KMS deps deferred (G-8).
9. **ADR impact** — **none new** (additive to ADR-0021/0023 + doc 27; extends the PolicyEngine + Session/
   RASP + future-ready). No infra/public-API/Feature-Flags change.
10. **Decision log** — **D-074** (this).
11. **Governance updates** — doc 27's 22 principles unchanged; the AdaptiveResponse matrix + session
    binding + RASP rules are new _capabilities_ under the existing governance (fitness functions +
    architecture review apply).
12. **Roadmap** — folds into the Security build (ADR-0023 M1+): the delta adds `AdaptiveResponsePolicy`,
    session-security, RASP rule types, supply-chain ports in M1; CI/KMS/threat-feed wiring deferred.
13. **Future extensions** — passwordless/WebAuthn/passkeys/hardware-keys/HSM/KMS/confidential-compute/PQC/
    external-SOC/MDR/threat-intel/bug-bounty (doc 27 §20 ports); continuous/adaptive auth; ML risk models.

## Decision-log update — D-074

Recorded in `DECISIONS.md`: Sprint 2.9.2 is **additive to the Security context** (ADR-0021/0023 + doc 27

- D-071/D-073) — **no new context/ADR/redesign**. Confirms the mandatory **Security SDK** (`evaluate()`,
  CI-enforced no-bypass), the **API-gateway security pipeline** (authenticate→tenant→authorize→risk→threat→
  policy→rate-limit→validation→audit→business-logic), the runtime **PolicyEngine** rule builder, **RASP**,
  **continuous validation**, **threat intelligence**, **supply-chain** security, **governance**, and
  **AI-advisor (proposes-only)**. The only new additive items are: an **AdaptiveResponse matrix**
  (RiskLevel low/medium/high/critical → graduated action allow/MFA/captcha/step-up/session-restriction/
  temp-lock/block/incident/notify — **rules decide, AI recommends**), **enterprise session security**
  (rotation/binding/device-binding/impossible-travel/concurrent-detection/`SessionRiskScore`), **RASP rule
  types** (memory/injection/integrity/process/tampering/runtime-policy, SDK-integrated), and **supply-chain
  provider ports** (SLSA/Sigstore/in-toto/provenance/trusted-publisher). All guardrails hold: single
  authority, AI proposes-only, owns no enforcement, zero-trust, performance-first (cached/non-blocking,
  no synchronous AI), no duplicated security, no SDK bypass; infrastructure/Docker/K8s/Feature-Flags/public
  APIs untouched.

---

## STOP — awaiting approval

Design only. Deliverables: this **confirmation + delta** doc + **D-074**. **No new ADR/context/schema/
redesign.** The security platform (Sprints 2.9 → 2.9.2) is now fully specified; the delta (adaptive
response matrix + session security + RASP rules + supply-chain ports) folds into the Security build's M1.
**No code, no migrations, no infrastructure.**

> **Note to the requester:** Sprints 2.9, 2.9.1, and 2.9.2 now fully specify the security platform
> (ADR-0021/0023, doc 27, D-069–D-074). Additional security-hardening sprints would restate this design.
> The next genuinely-new areas to design (if desired) are un-designed **contexts** — e.g. **Finance**
> (spend/COGS/margin/P&L), **B2B**, **Marketplace**, **POS**, **Subscriptions**, **Fulfillment/Shipping**,
> or the **Tenancy** context — each of which would be new work rather than a restatement.
