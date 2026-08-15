-- Sprint 2.2.5 — PostgreSQL bootstrap (runs ONCE on first cluster init).
-- Prepares (does NOT enable) the production posture: least-privilege roles, CDC plumbing,
-- and the Apicurio registry database. Business schemas/tables come from Prisma migrations
-- (`pnpm --filter @platform/db db:migrate:deploy`), never from here.

-- ── Least-privilege roles ────────────────────────────────────────────────────────────────
-- `lumo` (superuser of this dev cluster) is the MIGRATION role only.
-- `lumo_app` is what the application connects as in production posture: DML on business
-- schemas, no DDL. Grants on future tables are wired per-schema after the first migration
-- (documented in packages/db/prisma/MIGRATIONS.md §3 — RLS lands there too).
CREATE ROLE lumo_app LOGIN PASSWORD 'lumo_app';

-- ── CDC (Debezium) ───────────────────────────────────────────────────────────────────────
-- Replication role for the outbox connector. wal_level=logical is set via server args.
-- The `lumo_outbox` publication itself is owned entirely by migration
-- `20260813000000_outbox_publication_self_contained` (idempotent CREATE PUBLICATION + ALTER
-- PUBLICATION ... ADD TABLE platform.outbox), NOT by this init script — Phase A.20 fixed a
-- hidden dependency where only this dev-only script created the publication, which meant CI
-- (bare `postgres:16` service, no init scripts) and any fresh production database could never
-- deploy the migration chain unattended. Do not re-add `CREATE PUBLICATION` here.
CREATE ROLE debezium LOGIN REPLICATION PASSWORD 'debezium';

-- ── Apicurio schema registry storage ─────────────────────────────────────────────────────
CREATE ROLE apicurio LOGIN PASSWORD 'apicurio';
CREATE DATABASE apicurio OWNER apicurio;

-- ── Prepared-but-disabled (production notes; DO NOT enable locally) ──────────────────────
-- PITR: archive_mode=on + archive_command to the `backups` bucket (doc 15 §2.5).
-- Replicas: max_wal_senders/replication_slots already sized (server args) for one CDC slot
--           plus future physical replicas.
-- Partitioning: platform.outbox monthly partitions via migration SQL when volume demands
--           (MIGRATIONS.md §3).
-- RLS: per-business-table tenant policies land as migration #2 (ADR-0008 §3).
