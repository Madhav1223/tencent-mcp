# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Changed

- Corrected mutation-profile docs (`docs/POLICY_AND_PERMISSIONS.md`,
  `DOCKERHUB_OVERVIEW.md`): deny prefixes win over the allowlist, accurate
  per-profile allowlists incl. `pipeline-studio`, `_defaults` inheritance,
  baked-in vs file precedence, and env-override replace semantics.
- Published `mppnp/tencent-mcp:0.3.0` + `latest` to Docker Hub
  (digest `sha256:6af132a65cf1…`) including the knowledge download endpoint.
- Replaced `YOUR_ORG/tencent-mcp` placeholders in `README.md` with the canonical
  `mppnp/tencent-mcp` path.
- Added SPDX `License-Identifier: MIT` headers across `src/` and `test/`.
- Added startup warning when the default approval password is in use.
- Linked `docs/POLICY_AND_PERMISSIONS.md` from `README.md`.

### Added

- `CHANGELOG.md`, `.editorconfig`, `.nvmrc`, `.context/{goal,summary,map}.md`.
- Dedicated knowledge download endpoints: `GET /knowledge` (JSON list) and
  `GET /knowledge/<name>` (full `.md` attachment; alias
  `/knowledge/download?name=<name>`), with `?status=refined|unrefined` and
  `?format=json` options — `list_knowledge` only carries previews.
- `.github/CODEOWNERS` for high-risk paths (release workflow, Dockerfile,
  `src/policy.ts`, `src/guard.ts`, `src/approval.ts`).

## [0.3.0] - 2026-12-14

### Added

- `download_sql_result` MCP tool: downloads the CSV result of a WeData JDBC
  SQL (Type21) test run. Callers pass `project_id` plus `task_id`/`record_id`
  (from `SubmitTaskTestRun`) or a `remote_path`; the result file is resolved
  and the scoped COS token minted server-side via `wedata:GetCosToken`.
  Policy-checked and audited like every other Tencent API call.
- Mutation profiles (`config/mutation-profiles.json`, `TENCENT_MCP_PROFILE`),
  including the `pipeline-studio` profile used by the WeData pipeline app.

### Changed

- Removed the unreleased `fetch_cos_object` tool (present only in local
  pre-release builds, never in a tagged release). Callers that used it must
  switch to `download_sql_result`; no SecretId/SecretKey/token are accepted
  or exposed anymore.

## [0.2.0] - 2026-10-04

### Added

- New Tencent Cloud skills: WSS, YINSUDA, YUNJING, YUNSOU, WeData CodeStudio
  fileops.
- Unit and core test suites.
- WeData workflow run + rule-based Root Cause Analysis.
- `cos:putObjectCopy` and `cos:deleteObject` added to the default mutation
  allowlist.

## [0.1.1] - 2026-10-02

### Added

- Single-image multi-stage build: MCP `:8000` + Grafana `:5000` + Loki
  internal `:3100` with pre-provisioned dashboards.
- PowerBI-style Next/Previous navigation in dashboards.
- `/mcp/readme` cold-start briefing.
- Host-editable file ownership (`1000:tencentmcp + a+rw`).
- STS credential path; safe `SHOW CREATE TABLE`; refined/unrefined knowledge
  base; explicit policy + logging for every request; health + STS endpoints.

## [0.1.0] - 2026-09

### Added

- Initial public release.
- 256 Tencent Cloud services exposed as MCP tools via
  `tencentcloud-sdk-nodejs` and `cos-nodejs-sdk-v5`.
- Deny-by-default safety policy with readonly-prefix and explicit
  `service:Action` allowlist.
- Streamable HTTP transport at `/mcp` plus approval flow for dangerous SQL.
- JSON-line audit log, optional Loki push, optional Logstash TCP, file sink.
