# Policy & Permissions — what is in scope vs. what you must override manually

Safety is **deny-by-default** (`src/policy.ts` → `SafetyPolicy.decide()`). Every `call_tencent_api` is classified before it reaches Tencent Cloud. **IAM/CAM on the Tencent side still applies** — the policy below is an extra guardrail, not a replacement for least-privilege CAM.

## Decision order

1. **Readonly prefix match** → `allow: true (readonly)`.
2. **Dangerous prefix match** → `blocked`.
3. **Exact `service:Action` in allowlist** → `allow: true (mutation)`.
4. **Otherwise** → `blocked` (`deny-by-default`).

Inspect live config: tool `get_audit_policy` or `policy.configSummary()`.

## 1. Already in scope (no override needed)

### A. Readonly actions — ALWAYS allowed

Any action whose name **starts with** (case-insensitive) one of:

```
Describe, Get, List, Head, Query, InquiryPrice, Check, Preview, Count, Search, Statistic, Export, Download, multipartList, selectObjectContent
```

Examples that work out-of-the-box: `cvm:DescribeInstances`, `cos:getBucket`, `cls:GetLog`, `tke:ListClusters`, `cam:GetRole`, `sts:GetCallerIdentity`, `wedata:ListProjects`, `dlc:DescribeDataEngines`. Also covers `cos:putBucketACL`? No — `put` is not a readonly prefix, so blocked.

Override key: `TENCENT_MCP_READONLY_PREFIXES` (CSV). Only add prefixes you truly need.

### B. Allowlisted mutations — ALREADY allowed

These non-readonly mutations are pre-approved because they are needed for DLC/WeData/EMR/TKE normal operation:

```
dlc:StartRayCluster
dlc:StartLab
dlc:SwitchDataEngine
dlc:CreateTask
dlc:CreateTasks
dlc:CreateSparkSessionBatchSQL
wedata:CreateTriggerWorkflowRun
emr:StartJobs
emr:StartSparkSubmitTask
emr:RunJobFlow
tke:StartKubeedgeGateway
tke:StartService
```

Plus the compose default extends this with WeData authoring (harmless without IAM):

```
wedata:CreateWorkflow, wedata:CreateWorkflowFolder, wedata:CreateTask, wedata:CreateTriggerTask,
wedata:UpdateTriggerTask, wedata:CreateTriggerWorkflow, wedata:CreateCodeFile, wedata:CreateCodeFolder,
wedata:CreateTaskFolder
```

Compose sets `TENCENT_MCP_ALLOW_MUTATIONS` to the union above. If you use `docker run` without compose, only the 12 defaults are active.

### C. SQL guard (DLC)

`run_dlc_sql` / `dlc:CreateTasks` with SQL: auto-allowed if `classifySql` says `safe` (`SELECT/SHOW/DESCRIBE/DESC/EXPLAIN/USE/LIST/WITH`). `INSERT/UPDATE/DELETE/TRUNCATE/DROP/ALTER/CREATE/...` requires human Basic-Auth at `/approvals/:id` (`TENCENT_MCP_APPROVAL_USER/PASSWORD`, 5-min TTL). No override can bypass this — set approval creds.

## 2. Blocked by default — MUST override manually if you want it

### D. Dangerous prefixes — ALWAYS blocked unless explicitly allowlisted

Any action starting with:

```
Delete, Destroy, Terminate, Drop, Remove, Release, Reset, Purge, Stop, Kill, Cancel, Modify, Renew, Recover, Restart
```

Examples: `cvm:TerminateInstances`, `cos:deleteBucket`, `tke:DeleteCluster`, `cbs:DeleteDisks`. **Adding a prefix is not supported — you must allowlist each exact `service:Action`.** Wildcard `service:*` is allowed but discouraged.

### E. Other mutations (not readonly, not allowlisted)

E.g., `cos:putBucket`, `cos:putObject`, `cvm:RunInstances`, `vpc:CreateVpc`, `cam:CreateRole`. All blocked with hint: `Add 'service:Action' to TENCENT_MCP_ALLOW_MUTATIONS if intended.`

## How to override (manual step)

Edit `.env` or `docker-compose.yml` environment:

```bash
# single action
TENCENT_MCP_ALLOW_MUTATIONS=cos:putObject

# multiple — comma, no spaces needed
TENCENT_MCP_ALLOW_MUTATIONS=cos:putObject,cos:putBucket,cvm:RunInstances

# wildcard (all actions for a service) — use sparingly
TENCENT_MCP_ALLOW_MUTATIONS=cos:*

# combine: keep defaults + add yours (compose already does this)
TENCENT_MCP_ALLOW_MUTATIONS=wedata:CreateTriggerWorkflowRun,cos:putObject,cos:getObject

# tighten readonly / deny sets (rare)
TENCENT_MCP_READONLY_PREFIXES=Describe,Get,List,Query
TENCENT_MCP_DENY_PREFIXES=Delete,Destroy,Terminate,Drop,Remove,Release,Reset,Purge,Stop,Kill,Cancel
```

Then `docker compose up -d` (policy is read from env at startup).

## Permissions you must still grant in CAM

The MCP policy does NOT grant Tencent permissions. Your `secretId`'s CAM role must have the actual API permissions (e.g., `QcloudCOSDataWrite`, `QcloudCVMReadOnlyAccess`). If CAM denies, the call fails with `AuthFailure/UnauthorizedOperation` after passing the MCP guard. Audit records show `outcome: error` vs `blocked` (policy).

## Audit

Every call → `auditCall` with `allowed`, `readonly`, `reason`, `outcome: success|error|blocked`, params redacted. Sinks: Loki (`http://loki:3100`), optional ES/Logstash, `TENCENT_MCP_AUDIT_FILE`.

## Workflow extras

* `run_wedata_workflow` needs `wedata:CreateTriggerWorkflowRun` (pre-allowlisted) + reads `wedata:List*`/`GetTaskInstanceLog` (readonly).
* `run_dlc_sql` needs DLC read + `dlc:CreateTasks` + `dlc:DescribeDataEngines`/`DescribeTasks`/`QueryResult`.
