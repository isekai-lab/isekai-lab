import { createHash } from "node:crypto";
import { lstat, readFile, realpath } from "node:fs/promises";
import { relative, resolve, sep } from "node:path";

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const nonEmpty = (value, name) => {
  if (typeof value !== "string" || !value.trim()) throw new Error(`hd2d:continuous: policy ${name} must be a non-empty string`);
  return value.trim();
};

function validateProtectedFile(value, name) {
  if (!isObject(value)) throw new Error(`hd2d:continuous: policy ${name} must be an object`);
  const path = nonEmpty(value.path, `${name}.path`);
  const parts = path.split("/");
  if (path.startsWith("/") || path.includes("\\") || parts.some((part) => !part || part === "." || part === "..")) throw new Error(`hd2d:continuous: policy ${name}.path must be repository-relative`);
  const sha256 = nonEmpty(value.sha256, `${name}.sha256`);
  if (!/^[a-f0-9]{64}$/.test(sha256)) throw new Error(`hd2d:continuous: policy ${name}.sha256 must be a SHA-256 hex digest`);
  return { path, sha256 };
}

export const POLICY_FILE = "hd-2d/visual-loop/cave-loop-policy.json";

export async function readContinuousPolicy(repoRoot) {
  const file = resolve(repoRoot, POLICY_FILE);
  let raw;
  try { raw = await readFile(file, "utf8"); } catch (error) { if (error?.code === "ENOENT") return null; throw error; }
  const policy = JSON.parse(raw);
  if (!isObject(policy) || policy.schemaVersion !== 1) throw new Error("hd2d:continuous: policy schemaVersion must be 1");
  nonEmpty(policy.policyId, "policyId");
  if (!isObject(policy.target)) throw new Error("hd2d:continuous: policy target must be an object");
  validateProtectedFile(policy.target, "target");
  nonEmpty(policy.initialReport, "initialReport");
  if (!Number.isInteger(policy.firstIntervalSequence) || policy.firstIntervalSequence < 1) throw new Error("hd2d:continuous: policy firstIntervalSequence must be positive");
  if (!Number.isInteger(policy.reviewEvery) || policy.reviewEvery < 1) throw new Error("hd2d:continuous: policy reviewEvery must be positive");
  if (!Number.isInteger(policy.stagnationWindow) || policy.stagnationWindow < 1) throw new Error("hd2d:continuous: policy stagnationWindow must be positive");
  if (policy.frozenFiles !== undefined) {
    if (!Array.isArray(policy.frozenFiles)) throw new Error("hd2d:continuous: policy frozenFiles must be an array");
    const paths = new Set();
    for (const [index, file] of policy.frozenFiles.entries()) {
      const protectedFile = validateProtectedFile(file, `frozenFiles[${index}]`);
      if (paths.has(protectedFile.path)) throw new Error(`hd2d:continuous: policy frozenFiles contains duplicate path: ${protectedFile.path}`);
      paths.add(protectedFile.path);
    }
  }
  if (policy.maxConsecutiveUnimproved !== undefined && (!Number.isInteger(policy.maxConsecutiveUnimproved) || policy.maxConsecutiveUnimproved < 1)) throw new Error("hd2d:continuous: policy maxConsecutiveUnimproved must be positive");
  return policy;
}

async function verifyProtectedFile(repoRoot, protectedFile, kind) {
  const target = resolve(repoRoot, protectedFile.path);
  const rel = relative(repoRoot, target);
  if (!rel || rel.startsWith(`..${sep}`) || rel === "..") throw new Error(`hd2d:continuous: policy ${kind} escapes repository`);
  const info = await lstat(target).catch(() => null);
  if (!info?.isFile() || info.isSymbolicLink()) throw new Error(`hd2d:continuous: policy ${kind} is not a regular file: ${protectedFile.path}`);
  const actual = await realpath(target);
  const actualRepoRoot = await realpath(repoRoot);
  const actualRel = relative(actualRepoRoot, actual);
  if (!actualRel || actualRel.startsWith(`..${sep}`) || actualRel === "..") throw new Error(`hd2d:continuous: policy ${kind} resolves outside repository: ${protectedFile.path}`);
  const sha256 = createHash("sha256").update(await readFile(target)).digest("hex");
  if (sha256 !== protectedFile.sha256) throw new Error(`hd2d:continuous: policy ${kind} hash drifted: ${protectedFile.path}`);
  return { path: protectedFile.path, sha256 };
}

export async function verifyPolicyTarget(repoRoot, policy) {
  return verifyProtectedFile(repoRoot, policy.target, "target");
}

export async function verifyPolicyFrozenFiles(repoRoot, policy) {
  const verified = [];
  for (const file of policy.frozenFiles || []) verified.push(await verifyProtectedFile(repoRoot, file, "frozen file"));
  return verified;
}

export function completedPolicyReceipts(receipts, policy) {
  return receipts
    .filter(({ receipt }) => receipt?.status === "completed" && receipt?.result?.controllerOutcome === "completed" && receipt.policyId === policy.policyId && Number.isInteger(receipt.artIntervalNumber))
    .sort((a, b) => a.receipt.artIntervalNumber - b.receipt.artIntervalNumber);
}

export function trailingPolicyUnimproved(receipts, policy) {
  const completed = completedPolicyReceipts(receipts, policy);
  let count = 0;
  for (let index = completed.length - 1; index >= 0 && completed[index].receipt.result.artOutcome !== "improved"; index -= 1) count += 1;
  return count;
}

export function policyIntervalContext({ policy, receipts = [], sequence, nextAction = null }) {
  if (sequence < policy.firstIntervalSequence) throw new Error(`hd2d:continuous: policy ${policy.policyId} starts at interval sequence ${policy.firstIntervalSequence}`);
  const completed = completedPolicyReceipts(receipts, policy);
  const outcomes = completed.map(({ receipt }) => ({ artIntervalNumber: receipt.artIntervalNumber, artOutcome: receipt.result.artOutcome, summary: receipt.result.summary, nextAction: receipt.result.nextAction }));
  const recent = outcomes.slice(-policy.stagnationWindow);
  const noImprovementWindow = recent.length === policy.stagnationWindow && recent.every((item) => item.artOutcome !== "improved");
  const artIntervalNumber = completed.length + 1;
  return {
    policy,
    artIntervalNumber,
    reviewDue: artIntervalNumber % policy.reviewEvery === 0,
    noImprovementWindow,
    researchRequired: noImprovementWindow,
    recentOutcomes: outcomes.slice(-Math.max(policy.stagnationWindow, policy.reviewEvery)),
    nextAction: typeof nextAction === "string" ? nextAction : null,
  };
}
