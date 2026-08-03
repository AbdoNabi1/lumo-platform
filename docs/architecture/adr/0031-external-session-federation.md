# ADR-0031: External session federation (IdP session ↔ Security session)

- **Status:** Accepted
- **Date:** 2026-07-19
- **Deciders:** Platform architecture, Security context owners
- **Affected documents:** `0023-zero-trust-security-platform.md`, `22-context-map.md`, `docs/implementation/P2_0_2_RUNTIME_SECURITY_REPORT.md`, `docs/implementation/P2_0_3_SESSION_FEDERATION_REPORT.md`

## Context

`EvaluateAccess` gates a **human** principal on a valid Security `Session`
(`services/security/src/application/access.use-cases.ts`: a human without a resolvable session is
`sessionValid: false`, which the structural gate turns into a deny). This is correct zero-trust design and
must not be relaxed.

But Security does not mint human sessions. Ory Kratos owns login, and deliberately so — ADR-0023 and
`packages/auth/src/kratos.ts` both record that reimplementing self-service flows would duplicate Kratos and
re-own its attack surface. So at runtime the two halves never met:

- a verified request carries the **upstream** session id — the OIDC `sid` claim, or `session_id` from a
  Kratos whoami response;
- `EvaluateAccess`/`IntrospectSession` resolve sessions **only** by the internal Security session id
  (`sessions.findById`), and `EstablishSession` mints its own `UniqueEntityId`.

There was no lookup from an upstream id to a Security session, and no inbound "session established" event or
consumer to create one. P2.0.2 therefore shipped zero-trust enforcement that was correct but only usable by
non-human principals: **every human request failed closed**, because no human could ever hold a session the
evaluator could find. That is a code-level gap, not a live-infrastructure one — Kratos supplies the `sid`,
but nothing in the repository could have consumed it.

The only session synchronisation that existed flowed the other way (Security → Kratos revocation, keyed by
`subjectRef`), confirming the intended direction and that the inbound mirror was simply never built.

## Decision

We will **federate** the upstream identity provider's session into a Security session, rather than mint,
duplicate, or bypass one.

1. The `Session` aggregate gains an optional, **immutable** `externalRef` — the upstream session id it
   mirrors, or `null` for a Security-native session. `SessionRepository` gains `findByExternalRef`, which
   resolves the most recently established match.
2. A new `FederateExternalSession` use case, owned by the Security context, resolves the mirror for an
   `(principal, externalRef)` pair and establishes it on first sight by delegating to the existing
   `EstablishSession` (same events, same audit, same telemetry).
3. The HTTP edge (`EdgeZeroTrustEvaluator`) federates the request's `sid` into an internal session id
   **before** calling `EvaluateAccess`. `EvaluateAccess` is unchanged: it still resolves sessions only by
   internal id, and still fails closed when there is none.
4. Federation **binds, it does not authenticate.** The transport has already verified the token that carried
   the `sid` before any guard runs; re-verifying it at the guard would duplicate the authenticator. What
   federation owns is the binding, and the binding is strict:
   - a valid mirror for the same principal is reused unchanged;
   - a mirror bound to a **different** principal is refused (session-fixation defence);
   - a **revoked or expired** mirror is refused, never re-established — otherwise replaying a revoked `sid`
     would resurrect the session and silently defeat revocation.
5. Any refusal yields *no session*, which for a human is a normal fail-closed deny — never an error, and
   never a fallback to allowing the request.
6. The mirror's lifetime is `SECURITY_SESSION_MIRROR_TTL_SECONDS` (default 3600) and must be kept at or below
   the Kratos session lifetime: an expired mirror merely forces re-federation on the next request, whereas a
   mirror outliving its upstream session would keep honouring a login the IdP has already ended.

Ownership is unchanged (ADR-0023): **Kratos authenticates, Security decides, the edge enforces.** Security
gains no login flow; it gains a way to *recognise* the login Kratos already performed.

## Consequences

- **Positive:** human zero-trust enforcement becomes usable — the decision chain (principal → session →
  RBAC/ABAC → risk → device → policy → step-up → WORM audit) now runs for real users, not just services.
  Revocation is strengthened: a revoked mirror refuses a replayed `sid` rather than silently re-minting.
  Sessions carry their upstream id, so session intelligence and audit can correlate a Security session with
  the IdP session it came from. The change is additive: `externalRef` is nullable, existing sessions and
  every existing lookup are unaffected, and without a federator the edge behaves exactly as it did before.
- **Negative / trade-offs:** the Security session store now holds a row per upstream session, so mirror TTL
  and the retention of revoked/expired rows become operational concerns. Federation trusts the transport's
  verification of the token carrying the `sid`; an authenticator that failed to verify would propagate that
  failure — which is why the seam is the *verified* claims, never a raw header. Mirror expiry is independent
  of upstream expiry, so an IdP session ended early is honoured until its mirror expires or is revoked —
  bounded by the TTL, and the reason the TTL must not exceed the Kratos session lifetime.
- **Follow-ups:** a Kratos webhook/event that revokes the mirror the moment the upstream session ends would
  close the expiry-lag window; that requires live Kratos configuration and is tracked as a live-stack item,
  not a code blocker. Live verification of the `sid` convention (Identity user id == JWT subject == Kratos
  identity id) belongs to the staging checklist.

## Alternatives considered

- **Add a session-established consumer fed by a Kratos event** — rejected as the primary mechanism: it makes
  human authorization depend on event-delivery latency (a login would be unusable until its event is
  consumed) and on a webhook that does not exist yet. Federation at first request is synchronous and
  self-healing. Such an event remains useful for *revocation*, which is the follow-up above.
- **Look sessions up by `externalRef` inside `EvaluateAccess`** — rejected: it would put two resolution
  strategies inside the platform's single authorization entry point and blur "who owns binding" with "who
  owns deciding". Binding at the edge keeps `EvaluateAccess` unchanged and single-purpose.
- **Trust the JWT's `sid` as the session id directly (skip the Security session)** — rejected: it discards
  the session aggregate's state (revocation, expiry, risk-at-last-eval, impersonation) and makes revocation
  unenforceable, defeating the point of the session gate.
- **Have Security mint human sessions (own login)** — rejected: duplicates Kratos, contradicts ADR-0023, and
  re-owns an attack surface the platform deliberately delegated.
