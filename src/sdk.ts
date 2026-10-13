// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Tencent MCP Contributors

import { createRequire } from "node:module";
import { readFile, stat } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname } from "node:path";
import * as path from "node:path";

const require = createRequire(import.meta.url);
const tencentcloud = require("tencentcloud-sdk-nodejs");

let COS: any;
try {
  COS = require("cos-nodejs-sdk-v5");
} catch {
  COS = null;
}

export interface TencentCredentials {
  secretId?: string;
  secretKey?: string;
  token?: string;
}

export interface ServiceVersion {
  name: string;
  version: string;
  actions: string[];
}

const COS_METHODS = [
  "getService",
  "putBucket",
  "headBucket",
  "getBucket",
  "deleteBucket",
  "putBucketAcl",
  "putBucketACL",
  "getBucketAcl",
  "getBucketACL",
  "putBucketCors",
  "putBucketCORS",
  "getBucketCors",
  "getBucketCORS",
  "deleteBucketCors",
  "deleteBucketCORS",
  "getBucketLocation",
  "getBucketPolicy",
  "putBucketPolicy",
  "deleteBucketPolicy",
  "putBucketTagging",
  "getBucketTagging",
  "deleteBucketTagging",
  "putBucketLifecycle",
  "getBucketLifecycle",
  "deleteBucketLifecycle",
  "putBucketVersioning",
  "getBucketVersioning",
  "putBucketReplication",
  "getBucketReplication",
  "deleteBucketReplication",
  "putBucketWebsite",
  "getBucketWebsite",
  "deleteBucketWebsite",
  "putBucketReferer",
  "getBucketReferer",
  "putBucketDomain",
  "getBucketDomain",
  "deleteBucketDomain",
  "putBucketOrigin",
  "getBucketOrigin",
  "deleteBucketOrigin",
  "putBucketLogging",
  "getBucketLogging",
  "putBucketInventory",
  "getBucketInventory",
  "listBucketInventory",
  "deleteBucketInventory",
  "putBucketAccelerate",
  "getBucketAccelerate",
  "putBucketEncryption",
  "getBucketEncryption",
  "deleteBucketEncryption",
  "getObject",
  "getObjectStream",
  "headObject",
  "listObjectVersions",
  "putObject",
  "deleteObject",
  "getObjectAcl",
  "getObjectACL",
  "putObjectAcl",
  "putObjectACL",
  "optionsObject",
  "putObjectCopy",
  "deleteMultipleObject",
  "restoreObject",
  "putObjectTagging",
  "getObjectTagging",
  "deleteObjectTagging",
  "selectObjectContent",
  "selectObjectContentStream",
  "appendObject",
  "uploadPartCopy",
  "multipartInit",
  "multipartUpload",
  "multipartComplete",
  "multipartList",
  "multipartListPart",
  "multipartAbort",
  "getObjectUrl",
  "getAuth",
  "getV4Auth",
  "sliceUploadFile",
  "abortUploadTask",
  "uploadFile",
  "uploadFiles",
  "sliceCopyFile",
  "downloadFile",
];

export async function resolveCredentials(): Promise<TencentCredentials> {
  const fileCreds = await readCredFile(resolvedCredFile());
  return fileCreds ?? {};
}

// --- Rotating credential file (TENCENT_MCP_CRED_FILE) -----------------------
// A mounted JSON file, re-read on every call (cached by file mtime) so short
// lived / rotating credentials are picked up WITHOUT a container restart.
// Format: { "SecretId": "...", "SecretKey": "...", "Token": "..." }

let CRED_FILE_META: { path: string; mtimeMs: number; creds: TencentCredentials } | null = null;

// Default credential file: relative to the SERVER's own location (project root),
// not process.cwd(), so it works no matter which directory spawned the process.
const PROJECT_ROOT = path.resolve(dirname(fileURLToPath(import.meta.url)), "..");

function defaultCredFileCandidates(): string[] {
  return [path.join(PROJECT_ROOT, "creds", "credentials.json"), path.join(PROJECT_ROOT, "creds", "credential.json")];
}

export function resolvedCredFile(): string {
  return process.env.TENCENT_MCP_CRED_FILE || defaultCredFileCandidates().find((p) => fileExistsSync(p)) || "";
}

function fileExistsSync(p: string): boolean {
  try {
    const { statSync } = require("node:fs");
    return statSync(p).isFile();
  } catch {
    return false;
  }
}

function str(v: unknown): string | undefined {
  return typeof v === "string" && v !== "" ? v : undefined;
}

async function readCredFile(pathName: string): Promise<TencentCredentials | null> {
  if (!pathName) return null;
  try {
    const st = await stat(pathName);
    if (CRED_FILE_META && CRED_FILE_META.path === pathName && CRED_FILE_META.mtimeMs === st.mtimeMs) {
      return CRED_FILE_META.creds;
    }
    const raw = await readFile(pathName, "utf8");
    const obj = JSON.parse(raw) as Record<string, unknown>;
    const creds: TencentCredentials = {
      secretId: str(obj.SecretId ?? obj.secretId),
      secretKey: str(obj.SecretKey ?? obj.secretKey),
      token: str(obj.Token ?? obj.token ?? obj.SessionToken ?? obj.sessionToken ?? obj.securityToken),
    };
    if (!creds.secretId || !creds.secretKey) return null;
    CRED_FILE_META = { path: pathName, mtimeMs: st.mtimeMs, creds };
    return creds;
  } catch {
    return null;
  }
}

export function defaultRegion(): string {
  return process.env.TENCENTCLOUD_REGION || "ap-singapore";
}

export function listServices(): string[] {
  const services = Object.keys(tencentcloud).filter((s) => {
    const svc = tencentcloud[s];
    return svc && typeof svc === "object" && Object.keys(svc).some((k) => k.startsWith("v2") || /^v\d{6,}/.test(k));
  });
  if (COS) services.push("cos");
  return services;
}

export function listVersions(service: string): string[] {
  const svc = tencentcloud[service];
  if (!svc || typeof svc !== "object") return [];
  return Object.keys(svc).filter((k) => /^v\d+$/.test(k));
}

export function resolveService(service: string): ServiceVersion | null {
  if (service === "cos") {
    return { name: "cos", version: "xml-rest", actions: COS_METHODS };
  }
  const svc = tencentcloud[service];
  if (!svc || typeof svc !== "object") return null;
  const versions = Object.keys(svc).filter((k) => /^v\d+$/.test(k));
  if (versions.length === 0) return null;
  const version = versions.sort((a, b) => (b > a ? 1 : -1))[0];
  const mod = svc[version];
  const Client = mod?.Client;
  if (!Client) return null;
  const actions = Object.getOwnPropertyNames(Client.prototype).filter(
    (m) => m !== "constructor" && m !== "request" && /^[A-Z]/.test(m),
  );
  return { name: service, version, actions };
}

export interface CallResult {
  service: string;
  version: string;
  action: string;
  response: unknown;
}

async function resolveCredentialCandidates(): Promise<TencentCredentials[]> {
  const fileCreds = await readCredFile(resolvedCredFile());
  if (!fileCreds || !fileCreds.secretId || !fileCreds.secretKey) return [];
  return [{ ...fileCreds }];
}

export async function callTencentApi(
  service: string,
  action: string,
  params: Record<string, unknown>,
  region?: string,
  profile?: { httpTimeout?: number },
): Promise<CallResult> {
  const resolved = resolveService(service);
  if (!resolved) throw new Error(`Unknown service: '${service}'. Use list_tencent_services to discover services.`);

  const candidates = await resolveCredentialCandidates();
  if (candidates.length === 0) {
    throw new Error(
      "Missing Tencent Cloud credentials. Provide creds/credentials.json at TENCENT_MCP_CRED_FILE (/app/creds/credentials.json) with {secretId, secretKey, token}. Env vars and tccli are disabled.",
    );
  }

  let lastError: unknown = new Error("no credentials available");
  for (const creds of candidates) {
    if (!creds.secretId || !creds.secretKey) continue;
    try {
      return await performCall(service, action, params, region, profile, resolved, creds);
    } catch (err) {
      const msg = String(err instanceof Error ? err.message : err);
      lastError = err;
      if (!looksLikeAuthFailure(msg)) throw err;
      // auth failed for this credential set; try the next candidate
    }
  }
  throw lastError;
}

function looksLikeAuthFailure(msg: string): boolean {
  const lower = msg.toLowerCase();
  return (
    lower.includes("access key id") ||
    lower.includes("secretid") ||
    lower.includes("authfailure") ||
    lower.includes("authentication") ||
    lower.includes("credential") ||
    lower.includes("signature") ||
    lower.includes("unauthorizedoperation")
  );
}

async function performCall(
  service: string,
  action: string,
  params: Record<string, unknown>,
  region: string | undefined,
  profile: { httpTimeout?: number } | undefined,
  resolved: ServiceVersion,
  creds: TencentCredentials,
): Promise<CallResult> {
  if (service === "cos") {
    if (!COS) {
      throw new Error("COS support requires the 'cos-nodejs-sdk-v5' package (npm install cos-nodejs-sdk-v5).");
    }
    if (!COS_METHODS.includes(action)) {
      throw new Error(`Unknown COS action '${action}'. Available actions: ${COS_METHODS.join(", ")}`);
    }
    const cos = new COS({
      SecretId: creds.secretId,
      SecretKey: creds.secretKey,
      SecurityToken: creds.token,
    });
    const cosParams: Record<string, unknown> = { ...(params ?? {}) };
    if (region) cosParams.Region = region;
    else if (!cosParams.Region) cosParams.Region = defaultRegion();
    const response = await cos[action](cosParams);
    return { service, version: "xml-rest", action, response };
  }

  const mod = tencentcloud[service][resolved.version];
  const regionValue = region && region.trim() !== "" ? region : defaultRegion();
  const client = new mod.Client({
    credential: creds,
    region: regionValue,
    profile: { httpProfile: { reqTimeout: profile?.httpTimeout ?? 60 } },
  });
  if (typeof client[action] !== "function") {
    const available = resolved.actions.join(", ");
    throw new Error(
      `Unknown action '${action}' for service '${service}' (${resolved.version}). Available actions: ${available}`,
    );
  }
  const response = await client[action](params ?? {});
  return { service, version: resolved.version, action, response };
}
