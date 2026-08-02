# Deployment Guide

> How a built, scanned, signed runtime image reaches an environment. This documents the **existing**
> pipeline (`.github/workflows`) and manifests (`infrastructure/k8s`, `infrastructure/docker`) — H-5
> adds signing, monitoring, and the runbooks that back it.

## Artifacts

One immutable image serves all three runtime processes (`api` / `worker` / `scheduler`); the
Kubernetes/compose `args` select the entrypoint. Images are addressed by **digest**, never a mutable
tag, from the release onward.

- Image: `ghcr.io/<org>/lumo-platform/runtime@sha256:…`
- Dockerfile: [`infrastructure/docker/runtime.Dockerfile`](../../infrastructure/docker/runtime.Dockerfile)
- SBOM + provenance: attached as buildx attestations; SPDX SBOM also published as a workflow artifact.
- Signature: cosign keyless (OIDC) — verify before rollout (see below).

## Pipeline (already wired)

```
PR ──▶ validate.yml (typecheck·lint·arch·test·governance·dup)
       security.yml (audit·gitleaks·trivy·sbom·licenses)
tag v*.*.* ──▶ release.yml ─▶ validate ─▶ security ─▶ build(push) ─▶ cosign sign ─▶ GitHub Release
manual  ──▶ deploy.yml (env: dev|staging|production) ─▶ validate ─▶ re-scan digest ─▶ kubectl apply
```

`production` is a protected GitHub Environment — configure **required reviewers** so prod rollout
needs manual approval.

## Verify the image before rollout

```bash
DIGEST=ghcr.io/<org>/lumo-platform/runtime@sha256:<digest>
cosign verify "$DIGEST" \
  --certificate-identity-regexp "https://github.com/<org>/lumo-platform/.github/workflows/.+" \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com
cosign verify-attestation --type spdxjson "$DIGEST" \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com \
  --certificate-identity-regexp "https://github.com/<org>/lumo-platform/.+"
```

## Deploy to Kubernetes

Manifests live in [`infrastructure/k8s`](../../infrastructure/k8s) (kustomize base). They are
production-shaped: non-root, read-only rootfs, dropped capabilities, `RuntimeDefault` seccomp, HPA,
PDB, NetworkPolicy, resource limits, and startup/liveness/readiness probes.

```bash
# 1. Pin the image digest (never a tag) for this release.
cd infrastructure/k8s
kustomize edit set image lumo-runtime=$DIGEST

# 2. Provide secrets out-of-band (never commit them). See secret.example.yaml.
kubectl apply -f <your-sealed-or-external-secret>

# 3. Roll out.
kubectl apply -k .
kubectl -n lumo-runtime rollout status deploy/runtime-api --timeout=180s
kubectl -n lumo-runtime rollout status deploy/runtime-worker --timeout=180s
```

Rollout is zero-downtime: `maxUnavailable: 0`, `maxSurge: 1`, a `preStop` drain, and
`terminationGracePeriodSeconds: 30` covering the bounded 10s graceful shutdown.

### Rollback

```bash
kubectl -n lumo-runtime rollout undo deploy/runtime-api
kubectl -n lumo-runtime rollout undo deploy/runtime-worker
```

The image is immutable and DB migrations are expand-only (see [UPGRADE_GUIDE](UPGRADE_GUIDE.md)), so a
rollback of the app is always safe within a compatibility window.

## Deploy locally (parity)

```bash
docker compose -f infrastructure/docker/docker-compose.yml \
               -f infrastructure/docker/docker-compose.runtime.yml \
               up -d --build
```

This also starts Prometheus, Alertmanager, and Grafana (dashboards auto-provisioned) — see
[MONITORING](#monitoring).

## Monitoring

- Prometheus scrapes each runtime `/metrics` (`lumo-runtime` job) + OTel + Redpanda.
- Grafana (`http://localhost:3001`, admin/admin locally) auto-loads the _Lumo_ folder dashboards.
- Alerts route through Alertmanager (`:9093`); wire real receivers via env at deploy time.
- SLOs and burn-rate alerts: [SLO_SLI](SLO_SLI.md).

## Configuration & secrets

`ConfigMap` (`10-config.yaml`) holds non-secret env; `Secret` (`secret.example.yaml` template) holds
credentials, sourced from the secret manager / Vault (never committed). See
[BACKUP_AND_RECOVERY](BACKUP_AND_RECOVERY.md#key-rotation) for rotation.
