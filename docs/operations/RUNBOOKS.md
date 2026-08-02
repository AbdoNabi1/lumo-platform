# Runbooks

> Operational response procedures. Each anchor is referenced directly by an alert's `runbook`
> annotation in [`alerts.rules.yml`](../../infrastructure/docker/prometheus/rules/alerts.rules.yml).
> Every runbook follows: **Symptom → Diagnose → Mitigate → Verify → Escalate.**

Conventions used below:

- `NS=lumo-runtime` (Kubernetes namespace).
- Compose stack: `infrastructure/docker/docker-compose.yml` (+ `docker-compose.runtime.yml`).

---

## runtime-process-down

**Symptom** — `RuntimeProcessDown`: Prometheus cannot scrape a runtime component for 2m.

**Diagnose**

```bash
kubectl -n lumo-runtime get pods -l app.kubernetes.io/name=runtime-api
kubectl -n lumo-runtime describe pod <pod>      # events: OOMKilled? CrashLoopBackOff? ImagePullBackOff?
kubectl -n lumo-runtime logs <pod> --previous   # crash cause from the prior container
```

**Mitigate**

- `CrashLoopBackOff` from a bad deploy → roll back: `kubectl -n lumo-runtime rollout undo deploy/runtime-api`.
- `OOMKilled` → see [high-memory](#high-memory).
- `ImagePullBackOff` → verify the image digest exists in GHCR and the pull secret is present.

**Verify** — `kubectl -n lumo-runtime rollout status deploy/runtime-api` and the alert clears.
**Escalate** — if the image itself is bad, page the release owner; block further promotion.

---

## runtime-not-ready

**Symptom** — `RuntimeNotReady`: `/readyz` has reported unhealthy for 5m (a critical dependency is down).

**Diagnose**

```bash
kubectl -n lumo-runtime exec <pod> -- wget -qO- localhost:3080/readyz    # shows failing component
```

The readiness report lists each dependency (`postgres`, `redis`, `redpanda`, `keto`, `hydra`).
**Mitigate** — jump to the specific dependency runbook: [dependency-down](#dependency-down).
Readiness fails **closed** by design — no traffic is routed to an unready pod (PDB keeps ≥1 old pod).
**Verify** — `runtime_ready == 1` and the pod re-enters the Service endpoints.
**Escalate** — datastore outage → DBA / platform on-call.

---

## dependency-down

**Symptom** — `DependencyDown`: a named dependency is unreachable for 3m.

**Diagnose** — identify `{{ $labels.name }}`:

| name         | check                                                                       |
| ------------ | --------------------------------------------------------------------------- |
| postgres     | `kubectl -n lumo-data get pods,svc -l app=postgres`; connections exhausted? |
| redis        | `redis-cli -h <host> ping`                                                  |
| redpanda     | `rpk cluster health`                                                        |
| keto / hydra | `curl -sf http://<host>:4466/health/ready`                                  |

**Mitigate** — restart/scale the dependency; check network policy (`50-networkpolicy.yaml`) wasn't
changed. The runtime **retries with backoff** and self-heals when the dependency returns.
**Verify** — `runtime_dependency_up{name="…"} == 1`.
**Escalate** — managed-service outage → provider status page + platform on-call.

---

## api-error-budget-burn

**Symptom** — `ApiErrorBudgetFastBurn` (page) or `ApiErrorBudgetSlowBurn` (ticket).

**Diagnose**

```promql
topk(10, sum by (status) (rate(http_requests_total{job="lumo-runtime",status=~"5.."}[5m])))
```

Correlate with a recent deploy (Grafana annotations), a dependency alert, or a traffic spike.
**Mitigate**

- Deploy-correlated → `kubectl rollout undo`.
- Dependency-correlated → follow [dependency-down](#dependency-down).
- Load-correlated → confirm the HPA is scaling (`kubectl -n lumo-runtime get hpa`); raise `maxReplicas` if capped.
  **Verify** — `slo:api_error_budget:burn1h < 1` and the budget stops draining.
  **Escalate** — budget exhausted → invoke the [error-budget policy](OPERATIONS_GUIDE.md#error-budget-policy).

---

## api-latency

**Symptom** — `ApiLatencyBudgetBreached`: 5m average latency > 300 ms.
**Diagnose** — check dependency latency (DB/Redis/Keto) via the Security & Overview dashboards; check
CPU throttling (`kubectl top pod`). **Mitigate** — scale out (HPA), or roll back a latency regression.
**Verify** — `sli:api_latency_ms:avg5m < 300`. **Escalate** — persistent regression → owning team.

---

## messaging-dead-letter

**Symptom** — `MessagingDeadLettering` / `MessagingSuccessSloBreached`.
**Diagnose** — identify `{{ $labels.topic }}` and `{{ $labels.group }}`; inspect the dead-letter
topic and worker logs for the handler exception. **Mitigate** — fix/deploy the handler, then replay
the DLQ per [OPERATIONS_GUIDE](OPERATIONS_GUIDE.md#replaying-a-dead-letter-queue). The inbox makes
replay **idempotent** (duplicate detection), so replay is safe. **Verify** —
`sli:messaging_success:ratio5m > 0.995`. **Escalate** — schema/contract break → producing team.

---

## high-memory

**Symptom** — `RuntimeHighMemory`: RSS > 480 Mi (limit 512 Mi) → OOMKill risk.
**Diagnose** — `nodejs_heap_used_bytes` trend on the Overview dashboard; steady climb = leak, sawtooth
= normal GC. **Mitigate** — short term, `kubectl rollout restart` to recycle; the HPA adds replicas
under CPU pressure. **Verify** — RSS below threshold. **Escalate** — confirmed leak → owning team with
a heap snapshot.

---

## failed-logins

**Symptom** — `ElevatedFailedLogins`: > 5/s for 5m (possible credential stuffing).
**Diagnose** — correlate source IPs/tenants in the Security dashboard and audit log. **Mitigate** —
the risk engine (H-2/H-4) raises step-up automatically; if a single source dominates, block at the
ingress/WAF. **Verify** — rate normalises. **Escalate** — coordinated attack → [INCIDENT_RESPONSE](INCIDENT_RESPONSE.md).

---

## authorization-latency

**Symptom** — `AuthorizationLatencyHigh`: authz p95 > 150 ms.
**Diagnose** — check Keto health and the edge policy cache hit ratio (`policy_cache_hits`).
**Mitigate** — a cold/low cache hit ratio after deploy self-warms; if Keto is slow, follow
[dependency-down](#dependency-down). **Verify** — p95 < 150 ms. **Escalate** — Keto capacity → platform on-call.
