import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export type StepRisk = 'safe' | 'consequential';

export type SupportedUltronCapability =
  | 'grounded_search'
  | 'document_analysis'
  | 'code_synthesis'
  | 'reasoning_synthesis'
  | 'canvas_generation'
  | 'study_pack_generation'
  | 'memory_mutation'
  | 'settings_mutation'
  | 'thread_export_or_share'
  | 'data_write'
  | 'data_delete'
  | 'external_communication'
  | 'unsupported_external';

export type TaskStepStatus =
  | 'pending'
  | 'running'
  | 'waiting_approval'
  | 'paused'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'unknown_outcome';

export type TaskPlanStatus =
  | 'planning'
  | 'running'
  | 'waiting_approval'
  | 'paused'
  | 'completed'
  | 'failed'
  | 'cancelled';

export interface CapabilityBadge {
  intent: string;
  capability: SupportedUltronCapability;
  toolsUsed: string[];
  risk: StepRisk;
  timestamp: number;
}

export interface TaskStep {
  id: string;
  title: string;
  description: string;
  actionType: string;
  capability: SupportedUltronCapability;
  params: Record<string, unknown>;
  risk: StepRisk;
  status: TaskStepStatus;
  retryCount: number;
  maxRetries: number;
  dependsOn?: string[];
  result?: string;
  error?: string;
  approvalToken?: string;
  approvalExpiresAt?: number;
  approvalParamsHash?: string;
  dispatchedAttemptId?: string;
  dispatchedAt?: number;
  completedAt?: number;
  executionReceipt?: string;
  reconciledBy?: 'server_ledger' | 'state_probe' | 'manual_failure_ack';
}

export interface TaskCompletionReport {
  accomplished: string[];
  outputsProduced: string[];
  failures: string[];
  remainingWork: string[];
  completedAt: number;
}

export interface TaskPlan {
  taskId: string;
  callerKey: string;
  threadId: string;
  goal: string;
  detectedIntent: string;
  capabilityBadges: CapabilityBadge[];
  planVersion: number;
  status: TaskPlanStatus;
  steps: TaskStep[];
  currentStepIndex: number;
  createdAt: number;
  updatedAt: number;
  batchTimeoutMs: number;
  pauseReason?: string;
  completionReport?: TaskCompletionReport;
  checksum?: string;
}

export interface ApprovalTicket {
  approvalToken: string;
  taskId: string;
  callerKey: string;
  threadId: string;
  planVersion: number;
  stepId: string;
  actionType: string;
  paramsHash: string;
  issuedAt: number;
  expiresAt: number;
}

export interface ConsequentialExecutionRecord {
  key: string; // `${taskId}:${stepId}`
  taskId: string;
  stepId: string;
  callerKey: string;
  threadId: string;
  attemptId: string;
  actionType: string;
  paramsHash: string;
  status: 'dispatched' | 'confirmed' | 'failed';
  receipt?: string;
  dispatchedAt: number;
  confirmedAt?: number;
}

export class TaskValidationError extends Error {
  readonly code: string;
  readonly httpStatus: number;

  constructor(code: string, message: string, httpStatus = 400) {
    super(message);
    this.name = 'TaskValidationError';
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

export class TaskAccessDeniedError extends TaskValidationError {
  constructor(message = 'Access denied: task does not belong to this caller or thread.') {
    super('TASK_ACCESS_DENIED', message, 403);
    this.name = 'TaskAccessDeniedError';
  }
}

export class TaskStateTransitionError extends TaskValidationError {
  constructor(entity: 'task' | 'step', fromState: string, toState: string) {
    super(
      'INVALID_STATE_TRANSITION',
      `Invalid ${entity} state transition from "${fromState}" to "${toState}".`,
      409,
    );
    this.name = 'TaskStateTransitionError';
  }
}

export const MAX_TASK_STEPS = 12;
export const MAX_SAFE_STEP_RETRIES = 2;
export const DEFAULT_BATCH_TIMEOUT_MS = 45_000;
export const APPROVAL_TTL_MS = 15 * 60 * 1000; // 15 minutes
export const CHECKPOINT_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const MAX_STORED_TASKS = 500;

let taskCheckpointDir = path.resolve(process.cwd(), '.ultron-task-checkpoints');

const taskStore = new Map<string, TaskPlan>();
const activeApprovals = new Map<string, ApprovalTicket>();
const executionLedger = new Map<string, ConsequentialExecutionRecord>();
let isLoadedFromDisk = false;

const SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{3,128}$/;

function ensureCheckpointDir(): void {
  if (!fs.existsSync(taskCheckpointDir)) {
    fs.mkdirSync(taskCheckpointDir, { recursive: true });
  }
}

function canonicalizeValue(val: unknown): unknown {
  if (Array.isArray(val)) {
    return val.map(canonicalizeValue);
  }
  if (val && typeof val === 'object') {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(val as Record<string, unknown>).sort()) {
      sorted[key] = canonicalizeValue((val as Record<string, unknown>)[key]);
    }
    return sorted;
  }
  return val;
}

export function createHash(data: unknown): string {
  const canonical = JSON.stringify(canonicalizeValue(data ?? {}));
  return crypto.createHash('sha256').update(canonical).digest('hex');
}

function computePlanChecksum(plan: Omit<TaskPlan, 'checksum'>): string {
  const payload = {
    taskId: plan.taskId,
    callerKey: plan.callerKey,
    threadId: plan.threadId,
    goal: plan.goal,
    planVersion: plan.planVersion,
    status: plan.status,
    steps: plan.steps.map((s) => ({
      id: s.id,
      title: s.title,
      actionType: s.actionType,
      risk: s.risk,
      status: s.status,
      paramsHash: createHash(s.params),
      result: s.result,
      executionReceipt: s.executionReceipt,
    })),
  };
  return createHash(payload);
}

function getTaskFilePath(taskId: string): string | null {
  if (!SAFE_ID_REGEX.test(taskId)) return null;
  ensureCheckpointDir();
  const fullPath = path.resolve(taskCheckpointDir, `${taskId}.task.json`);
  if (!fullPath.startsWith(taskCheckpointDir + path.sep)) return null;
  return fullPath;
}

function getApprovalsFilePath(): string {
  ensureCheckpointDir();
  return path.resolve(taskCheckpointDir, '_approvals.json');
}

function getLedgerFilePath(): string {
  ensureCheckpointDir();
  return path.resolve(taskCheckpointDir, '_execution_ledger.json');
}

function atomicWriteJson(targetPath: string, data: unknown): void {
  try {
    ensureCheckpointDir();
    const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
    fs.renameSync(tmpPath, targetPath);
  } catch {
    // Non-fatal in read-only sandboxes
  }
}

function persistApprovalsToDisk(): void {
  const list = Array.from(activeApprovals.values());
  atomicWriteJson(getApprovalsFilePath(), list);
}

function persistLedgerToDisk(): void {
  const list = Array.from(executionLedger.values());
  atomicWriteJson(getLedgerFilePath(), list);
}

function persistTaskPlanToDisk(plan: TaskPlan): void {
  const filePath = getTaskFilePath(plan.taskId);
  if (!filePath) return;
  const copy: TaskPlan = { ...plan };
  delete copy.checksum;
  copy.checksum = computePlanChecksum(copy);
  plan.checksum = copy.checksum;
  atomicWriteJson(filePath, copy);
}

function validateLoadedPlan(raw: unknown, nowMs = Date.now()): TaskPlan | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (
    typeof obj.taskId !== 'string' ||
    !SAFE_ID_REGEX.test(obj.taskId) ||
    typeof obj.callerKey !== 'string' ||
    !obj.callerKey.trim() ||
    typeof obj.threadId !== 'string' ||
    !obj.threadId.trim() ||
    typeof obj.goal !== 'string' ||
    typeof obj.planVersion !== 'number' ||
    !Number.isInteger(obj.planVersion) ||
    obj.planVersion < 1 ||
    typeof obj.createdAt !== 'number' ||
    typeof obj.updatedAt !== 'number' ||
    !Array.isArray(obj.steps) ||
    obj.steps.length === 0 ||
    obj.steps.length > MAX_TASK_STEPS
  ) {
    return null;
  }

  // Check TTL expiration (24 hours)
  if (nowMs - obj.updatedAt > CHECKPOINT_TTL_MS) {
    return null;
  }

  const storedChecksum = typeof obj.checksum === 'string' ? obj.checksum : '';
  if (!storedChecksum) return null;

  const cloneForVerify = { ...(obj as unknown as TaskPlan) };
  delete cloneForVerify.checksum;
  const expectedChecksum = computePlanChecksum(cloneForVerify);
  if (storedChecksum !== expectedChecksum) {
    return null;
  }

  // Reconcile any interrupted steps that were left in 'running' state during an ungraceful server restart
  let mutated = false;
  for (const step of cloneForVerify.steps) {
    if (step.status === 'running') {
      if (step.risk === 'consequential') {
        step.status = 'unknown_outcome';
        step.error =
          'Server restarted while consequential action was in progress; outcome requires verification.';
        cloneForVerify.status = 'paused';
        cloneForVerify.pauseReason = 'interrupted_consequential_step';
      } else {
        step.status = 'paused';
        cloneForVerify.status = 'paused';
        cloneForVerify.pauseReason = 'server_restart_recovery';
      }
      mutated = true;
    }
  }
  cloneForVerify.checksum = computePlanChecksum(cloneForVerify);
  if (mutated) {
    persistTaskPlanToDisk(cloneForVerify);
  }
  return cloneForVerify;
}

export function reloadTaskStoreFromDisk(nowMs = Date.now()): void {
  taskStore.clear();
  activeApprovals.clear();
  executionLedger.clear();
  isLoadedFromDisk = true;

  try {
    ensureCheckpointDir();
    const files = fs.readdirSync(taskCheckpointDir);
    for (const file of files) {
      if (file === '_approvals.json') {
        try {
          const raw = JSON.parse(
            fs.readFileSync(path.resolve(taskCheckpointDir, file), 'utf8'),
          );
          if (Array.isArray(raw)) {
            for (const item of raw) {
              if (
                item &&
                typeof item === 'object' &&
                typeof item.approvalToken === 'string' &&
                typeof item.expiresAt === 'number' &&
                item.expiresAt > nowMs
              ) {
                activeApprovals.set(item.approvalToken, item as ApprovalTicket);
              }
            }
          }
        } catch {
          // Ignore corrupted approvals file and start clean
        }
        continue;
      }

      if (file === '_execution_ledger.json') {
        try {
          const raw = JSON.parse(
            fs.readFileSync(path.resolve(taskCheckpointDir, file), 'utf8'),
          );
          if (Array.isArray(raw)) {
            for (const item of raw) {
              if (item && typeof item === 'object' && typeof item.key === 'string') {
                executionLedger.set(item.key, item as ConsequentialExecutionRecord);
              }
            }
          }
        } catch {
          // Ignore corrupted ledger file
        }
        continue;
      }

      if (!file.endsWith('.task.json')) continue;
      const fullPath = path.resolve(taskCheckpointDir, file);
      try {
        const raw = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
        const validated = validateLoadedPlan(raw, nowMs);
        if (validated) {
          taskStore.set(validated.taskId, validated);
        } else {
          // Remove corrupted or expired checkpoint file
          try {
            fs.unlinkSync(fullPath);
          } catch {
            // ignore
          }
        }
      } catch {
        // Corrupted JSON on disk -> remove safely
        try {
          fs.unlinkSync(fullPath);
        } catch {
          // ignore
        }
      }
    }
  } catch {
    // Non-fatal if directory doesn't exist yet
  }
}

function ensureStoreInitialized(): void {
  if (!isLoadedFromDisk) {
    reloadTaskStoreFromDisk();
  }
}

export function configureTaskStoreDirForTesting(customDir?: string): void {
  taskCheckpointDir = customDir
    ? path.resolve(customDir)
    : path.resolve(process.cwd(), '.ultron-task-checkpoints');
  isLoadedFromDisk = false;
}

// ============================================================================
// DETERMINISTIC, CONSERVATIVE RISK & CAPABILITY CLASSIFICATION
// ============================================================================

const SAFE_ACTION_ALLOWLIST = new Set<string>([
  'read',
  'search',
  'grounding',
  'grounded_search',
  'summarize',
  'analyze',
  'document_analysis',
  'synthesize',
  'reasoning_synthesis',
  'code_synthesis',
  'canvas_generation',
  'study_pack_generation',
  'classify',
  'review',
  'plan',
  'validate',
  'calculate',
  'compare',
]);

const CONSEQUENTIAL_ACTION_TYPES = new Set<string>([
  'write',
  'overwrite',
  'update',
  'modify',
  'edit',
  'save',
  'store',
  'persist',
  'create',
  'insert',
  'delete',
  'remove',
  'drop',
  'destroy',
  'purge',
  'clear',
  'reset',
  'wipe',
  'truncate',
  'publish',
  'share',
  'export',
  'post',
  'put',
  'patch',
  'send',
  'email',
  'message',
  'notify',
  'webhook',
  'upload',
  'deploy',
  'release',
  'purchase',
  'buy',
  'pay',
  'billing',
  'transfer',
  'auth',
  'settings',
  'config',
  'memory_mutation',
  'settings_mutation',
  'thread_export_or_share',
  'data_write',
  'data_delete',
  'external_communication',
  'unsupported_external',
  'action',
  'execute',
  'shell',
  'command',
]);

const CONSEQUENTIAL_TEXT_PATTERN =
  /\b(delete|remove|erase|purge|drop|destroy|wipe|truncate|clear|reset|overwrite|write|save|persist|mutate|modify|edit|update|insert|create\s+(?:a\s+|new\s+)?(?:record|user|account|file|table|entry|token|key|secret|webhook|resource|branch|deployment)|alter\s+table|migration|publish|broadcast|public\s+share|share\s+link|export\s+thread|send|email|smtp|sms|twilio|post\s+to|webhook|external\s+api|external\s+request|http\s+post|http\s+put|http\s+delete|http\s+patch|curl|wget|purchase|buy|checkout|payment|billing|charge|credit\s+card|bank\s+transfer|wire\s+money|withdraw|deposit|deploy|release|push\s+to|commit\s+to|revoke|grant|permission|role|api\s*key|secret|credential|password|shell|bash|sh\s+-c|exec|execute|eval|spawn|sudo|rm\s+-rf|unlink|rmdir|chmod|chown|kill|terminate|shutdown|reboot)\b/i;

const UNSUPPORTED_EXTERNAL_PATTERN =
  /\b(purchase|buy\s+now|checkout|payment|credit\s+card|bank\s+transfer|wire\s+money|send\s+email|smtp|send\s+sms|twilio|execute\s+shell|run\s+bash|rm\s+-rf|sudo\s+|deploy\s+to\s+aws|deploy\s+to\s+gcp)\b/i;

const CONSEQUENTIAL_PARAM_KEYS = new Set<string>([
  'overwrite',
  'delete',
  'destroy',
  'purge',
  'mutates',
  'mutation',
  'publish',
  'externalurl',
  'webhook',
  'webhookurl',
  'recipient',
  'email',
  'amount',
  'payment',
  'purchase',
  'command',
  'shell',
  'script',
  'sql',
  'password',
  'secret',
  'apikey',
  'token',
  'permission',
  'role',
]);

function hasConsequentialParamContent(value: unknown, depth = 0): boolean {
  if (depth > 5 || value === null || value === undefined) return false;
  if (typeof value === 'string') {
    return CONSEQUENTIAL_TEXT_PATTERN.test(value);
  }
  if (Array.isArray(value)) {
    return value.some((item) => hasConsequentialParamContent(item, depth + 1));
  }
  if (typeof value === 'object') {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (CONSEQUENTIAL_PARAM_KEYS.has(k.toLowerCase()) && Boolean(v)) {
        return true;
      }
      if (hasConsequentialParamContent(v, depth + 1)) {
        return true;
      }
    }
  }
  return false;
}

export function mapStepToCapability(
  actionType: string,
  title: string,
  description: string,
): SupportedUltronCapability {
  const normAction = (actionType || '').trim().toLowerCase();
  const combined = `${normAction} ${title || ''} ${description || ''}`.toLowerCase();

  if (UNSUPPORTED_EXTERNAL_PATTERN.test(combined)) {
    return 'unsupported_external';
  }
  if (/\b(delete|remove|erase|purge|drop|destroy|wipe|truncate|unlink|rmdir)\b/.test(combined)) {
    return 'data_delete';
  }
  if (/\b(publish|public\s+share|share\s+link|export\s+thread)\b/.test(combined)) {
    return 'thread_export_or_share';
  }
  if (/\b(setting|config|preference|account|password|theme\s+save|permission|role|grant|revoke)\b/.test(combined)) {
    return 'settings_mutation';
  }
  if (/\b(memory|remember|pin\s+memory|consolidate\s+memory)\b/.test(combined)) {
    return 'memory_mutation';
  }
  if (/\b(send|post|webhook|notify|external|message|upload|broadcast)\b/.test(combined)) {
    return 'external_communication';
  }
  if (/\b(write|overwrite|save|persist|update|insert|modify|edit|patch|put|reset|clear)\b/.test(combined)) {
    return 'data_write';
  }
  if (normAction === 'grounded_search' || normAction === 'search' || normAction === 'grounding' || /\b(web\s+search|search\s+sources|grounding|verify\s+citations|fetch\s+evidence)\b/.test(combined)) {
    return 'grounded_search';
  }
  if (normAction === 'canvas_generation' || /\b(interactive\s+canvas|live\s+preview|html\s+widget|svg\s+diagram)\b/.test(combined)) {
    return 'canvas_generation';
  }
  if (normAction === 'study_pack_generation' || /\b(study\s+pack|flashcard|mcq|revision\s+notes)\b/.test(combined)) {
    return 'study_pack_generation';
  }
  if (normAction === 'code_synthesis' || /\b(code|typescript|javascript|python|refactor|algorithm|function|component|schema|test)\b/.test(combined)) {
    return 'code_synthesis';
  }
  if (normAction === 'document_analysis' || /\b(document|attachment|pdf|docx|image|extract)\b/.test(combined)) {
    return 'document_analysis';
  }
  return 'reasoning_synthesis';
}

/**
 * Deterministic, conservative risk classification.
 * - Any unknown, missing, or ambiguous actionType defaults to 'consequential'.
 * - Only explicitly allowlisted read/synthesis actionTypes with zero consequential markers
 *   in their title, description, or parameters can be classified as 'safe'.
 */
export function classifyStepRisk(
  actionType: string,
  description: string,
  title = '',
  params?: Record<string, unknown>,
): StepRisk {
  const normAction = (actionType || '').trim().toLowerCase();
  if (!normAction || CONSEQUENTIAL_ACTION_TYPES.has(normAction)) {
    return 'consequential';
  }
  if (!SAFE_ACTION_ALLOWLIST.has(normAction)) {
    // Unknown or ambiguous operation -> conservatively require explicit approval
    return 'consequential';
  }

  const cleanDesc = (description || '').trim();
  const cleanTitle = (title || '').trim();
  // Ambiguous step with neither description nor title cannot be trusted as safe
  if (!cleanDesc && !cleanTitle) {
    return 'consequential';
  }

  const combinedText = `${normAction} ${cleanTitle} ${cleanDesc}`;
  if (CONSEQUENTIAL_TEXT_PATTERN.test(combinedText)) {
    return 'consequential';
  }

  if (params && hasConsequentialParamContent(params)) {
    return 'consequential';
  }

  const capability = mapStepToCapability(normAction, cleanTitle, cleanDesc);
  if (
    capability === 'data_delete' ||
    capability === 'data_write' ||
    capability === 'external_communication' ||
    capability === 'memory_mutation' ||
    capability === 'settings_mutation' ||
    capability === 'thread_export_or_share' ||
    capability === 'unsupported_external'
  ) {
    return 'consequential';
  }

  return 'safe';
}

// ============================================================================
// STATE TRANSITION ENFORCEMENT
// ============================================================================

const VALID_STEP_TRANSITIONS: Record<TaskStepStatus, ReadonlySet<TaskStepStatus>> = {
  pending: new Set(['running', 'waiting_approval', 'paused', 'cancelled', 'failed']),
  waiting_approval: new Set(['running', 'paused', 'cancelled', 'failed']),
  running: new Set(['completed', 'failed', 'paused', 'cancelled', 'unknown_outcome']),
  paused: new Set(['pending', 'running', 'waiting_approval', 'cancelled', 'failed']),
  unknown_outcome: new Set(['completed', 'failed', 'cancelled']),
  failed: new Set(['pending', 'running', 'cancelled']),
  completed: new Set([]), // Terminal: completed steps can never re-run
  cancelled: new Set([]), // Terminal: cancelled steps can never re-run
};

const VALID_TASK_TRANSITIONS: Record<TaskPlanStatus, ReadonlySet<TaskPlanStatus>> = {
  planning: new Set(['running', 'waiting_approval', 'paused', 'cancelled', 'failed', 'completed']),
  running: new Set(['waiting_approval', 'paused', 'completed', 'failed', 'cancelled']),
  waiting_approval: new Set(['running', 'paused', 'cancelled', 'failed']),
  paused: new Set(['running', 'waiting_approval', 'cancelled', 'failed']),
  failed: new Set(['running', 'paused', 'cancelled']),
  completed: new Set([]), // Terminal
  cancelled: new Set([]), // Terminal
};

export function assertValidStepTransition(from: TaskStepStatus, to: TaskStepStatus): void {
  if (from === to) return;
  const allowed = VALID_STEP_TRANSITIONS[from];
  if (!allowed || !allowed.has(to)) {
    throw new TaskStateTransitionError('step', from, to);
  }
}

export function assertValidTaskTransition(from: TaskPlanStatus, to: TaskPlanStatus): void {
  if (from === to) return;
  const allowed = VALID_TASK_TRANSITIONS[from];
  if (!allowed || !allowed.has(to)) {
    throw new TaskStateTransitionError('task', from, to);
  }
}

// ============================================================================
// TASK PLAN CREATION & RETRIEVAL
// ============================================================================

export interface RawTaskStepInput {
  title: string;
  description: string;
  actionType?: string;
  params?: Record<string, unknown>;
  dependsOn?: string[];
}

export interface GenerateTaskPlanOptions {
  callerKey?: string;
  detectedIntent?: string;
  batchTimeoutMs?: number;
  nowMs?: number;
}

export function generateTaskPlan(
  threadId: string,
  goal: string,
  rawSteps: RawTaskStepInput[],
  options: GenerateTaskPlanOptions = {},
): TaskPlan {
  ensureStoreInitialized();

  const cleanThreadId = (threadId || '').trim();
  if (!cleanThreadId) {
    throw new TaskValidationError('INVALID_THREAD_ID', 'A valid threadId is required.', 400);
  }
  const cleanGoal = (goal || '').trim();
  if (!cleanGoal) {
    throw new TaskValidationError('INVALID_GOAL', 'Task goal cannot be empty.', 400);
  }
  if (!Array.isArray(rawSteps) || rawSteps.length === 0) {
    throw new TaskValidationError('EMPTY_STEPS', 'Task plan must contain at least 1 step.', 400);
  }
  if (rawSteps.length > MAX_TASK_STEPS) {
    throw new TaskValidationError(
      'MAX_STEPS_EXCEEDED',
      `Task plan cannot exceed ${MAX_TASK_STEPS} steps (received ${rawSteps.length}).`,
      400,
    );
  }

  const callerKey = (options.callerKey || 'default_caller').trim();
  const now = options.nowMs ?? Date.now();
  const taskId = `task_${crypto.randomUUID().replace(/-/g, '')}`;

  const badgesMap = new Map<SupportedUltronCapability, CapabilityBadge>();

  const steps: TaskStep[] = rawSteps.map((s, idx) => {
    // Default actionType to 'read' only if omitted; explicit empty or unknown string is preserved for conservative check
    const rawAction = s.actionType === undefined ? 'read' : s.actionType;
    const actionType = rawAction.trim() || 'unknown';
    const title = (s.title || `Step ${idx + 1}`).trim();
    const description = (s.description || '').trim();
    const params = s.params && typeof s.params === 'object' ? { ...s.params } : {};
    const risk = classifyStepRisk(actionType, description, title, params);
    const capability = mapStepToCapability(actionType, title, description);

    if (!badgesMap.has(capability)) {
      badgesMap.set(capability, {
        intent: options.detectedIntent || capability.replace(/_/g, ' '),
        capability,
        toolsUsed:
          capability === 'grounded_search'
            ? ['ModelRouter', 'WebGrounding']
            : capability === 'canvas_generation'
              ? ['ModelRouter', 'InteractiveCanvas']
              : capability === 'document_analysis'
                ? ['ModelRouter', 'AttachmentIngestion']
                : ['ModelRouter', 'IntelligenceOrchestrator'],
        risk,
        timestamp: now,
      });
    }

    return {
      id: `step_${idx + 1}_${crypto.randomUUID().slice(0, 6)}`,
      title,
      description,
      actionType,
      capability,
      params,
      risk,
      status: 'pending',
      retryCount: 0,
      maxRetries: risk === 'safe' ? MAX_SAFE_STEP_RETRIES : 0,
      ...(Array.isArray(s.dependsOn) && s.dependsOn.length > 0 ? { dependsOn: s.dependsOn } : {}),
    };
  });

  const plan: TaskPlan = {
    taskId,
    callerKey,
    threadId: cleanThreadId,
    goal: cleanGoal,
    detectedIntent: options.detectedIntent || 'multi_step_task',
    capabilityBadges: Array.from(badgesMap.values()),
    planVersion: 1,
    status: 'planning',
    steps,
    currentStepIndex: 0,
    createdAt: now,
    updatedAt: now,
    batchTimeoutMs: options.batchTimeoutMs ?? DEFAULT_BATCH_TIMEOUT_MS,
  };

  // Bound total stored plans
  if (taskStore.size >= MAX_STORED_TASKS) {
    const oldest = Array.from(taskStore.values()).sort((a, b) => a.updatedAt - b.updatedAt)[0];
    if (oldest) {
      taskStore.delete(oldest.taskId);
      const oldPath = getTaskFilePath(oldest.taskId);
      if (oldPath && fs.existsSync(oldPath)) {
        try {
          fs.unlinkSync(oldPath);
        } catch {
          // ignore
        }
      }
    }
  }

  taskStore.set(taskId, plan);
  persistTaskPlanToDisk(plan);
  return plan;
}

export function getTaskPlan(
  taskId: string,
  threadId?: string,
  callerKey?: string,
  nowMs = Date.now(),
): TaskPlan | null {
  ensureStoreInitialized();
  const cleanId = (taskId || '').trim();
  if (!SAFE_ID_REGEX.test(cleanId)) return null;

  let plan = taskStore.get(cleanId) ?? null;
  if (!plan) {
    const filePath = getTaskFilePath(cleanId);
    if (filePath && fs.existsSync(filePath)) {
      try {
        const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        const validated = validateLoadedPlan(raw, nowMs);
        if (validated) {
          taskStore.set(validated.taskId, validated);
          plan = validated;
        }
      } catch {
        return null;
      }
    }
  }

  if (!plan) return null;

  if (nowMs - plan.updatedAt > CHECKPOINT_TTL_MS) {
    taskStore.delete(cleanId);
    return null;
  }

  if (threadId && plan.threadId !== threadId) {
    return null;
  }
  const effectiveCaller = (callerKey || 'default_caller').trim();
  if (plan.callerKey !== effectiveCaller) {
    return null;
  }
  return plan;
}

export function listThreadTaskPlans(
  threadId: string,
  callerKey = 'default_caller',
  nowMs = Date.now(),
): TaskPlan[] {
  ensureStoreInitialized();
  const effectiveCaller = (callerKey || 'default_caller').trim();
  const results: TaskPlan[] = [];
  for (const plan of taskStore.values()) {
    if (nowMs - plan.updatedAt > CHECKPOINT_TTL_MS) continue;
    if (plan.threadId !== threadId) continue;
    if (plan.callerKey !== effectiveCaller) continue;
    results.push(plan);
  }
  return results.sort((a, b) => b.updatedAt - a.updatedAt);
}

export function updateTaskPlan(plan: TaskPlan, nowMs = Date.now()): TaskPlan {
  ensureStoreInitialized();
  plan.updatedAt = nowMs;
  taskStore.set(plan.taskId, plan);
  persistTaskPlanToDisk(plan);
  return plan;
}

export function invalidateApprovalsForTask(taskId: string, stepId?: string): void {
  let deleted = false;
  for (const [token, ticket] of activeApprovals.entries()) {
    if (ticket.taskId === taskId && (!stepId || ticket.stepId === stepId)) {
      activeApprovals.delete(token);
      deleted = true;
    }
  }
  if (deleted) {
    persistApprovalsToDisk();
  }
}

export function modifyTaskPlan(
  taskId: string,
  updates: {
    goal?: string;
    stepUpdates?: Array<{
      stepId: string;
      title?: string;
      description?: string;
      actionType?: string;
      params?: Record<string, unknown>;
    }>;
  },
  auth?: { threadId?: string; callerKey?: string },
): TaskPlan {
  ensureStoreInitialized();
  const plan = getTaskPlan(taskId, auth?.threadId, auth?.callerKey);
  if (!plan) {
    throw new TaskAccessDeniedError();
  }
  if (plan.status === 'completed' || plan.status === 'cancelled') {
    throw new TaskStateTransitionError('task', plan.status, 'planning');
  }

  if (typeof updates.goal === 'string' && updates.goal.trim()) {
    plan.goal = updates.goal.trim();
  }

  if (Array.isArray(updates.stepUpdates)) {
    for (const upd of updates.stepUpdates) {
      const step = plan.steps.find((s) => s.id === upd.stepId);
      if (!step) continue;
      if (step.status === 'completed' || step.status === 'running') {
        throw new TaskValidationError(
          'STEP_IMMUTABLE',
          `Cannot modify step "${step.id}" while in "${step.status}" status.`,
          409,
        );
      }
      if (typeof upd.title === 'string' && upd.title.trim()) step.title = upd.title.trim();
      if (typeof upd.description === 'string') step.description = upd.description.trim();
      if (typeof upd.actionType === 'string') step.actionType = upd.actionType.trim() || 'unknown';
      if (upd.params && typeof upd.params === 'object') step.params = { ...upd.params };

      // Re-classify risk & capability deterministically after modification
      step.risk = classifyStepRisk(step.actionType, step.description, step.title, step.params);
      step.capability = mapStepToCapability(step.actionType, step.title, step.description);
      step.maxRetries = step.risk === 'safe' ? MAX_SAFE_STEP_RETRIES : 0;
      delete step.approvalToken;
      delete step.approvalExpiresAt;
      delete step.approvalParamsHash;
      if (step.status === 'waiting_approval') {
        step.status = 'pending';
      }
    }
  }

  // Increment planVersion and invalidate all prior approvals
  plan.planVersion += 1;
  invalidateApprovalsForTask(taskId);
  return updateTaskPlan(plan);
}

// ============================================================================
// SERVER-AUTHORITATIVE SINGLE-USE APPROVAL TICKETS
// ============================================================================

export interface ApprovalAuthOptions {
  callerKey?: string;
  threadId?: string;
  ttlMs?: number;
  nowMs?: number;
}

export function issueApprovalTicket(
  taskId: string,
  stepId: string,
  actionType: string,
  params: unknown,
  options: ApprovalAuthOptions = {},
): { approvalToken: string; expiresAt: number; planVersion: number } {
  ensureStoreInitialized();
  const plan = getTaskPlan(taskId, options.threadId, options.callerKey);
  if (!plan) {
    throw new TaskAccessDeniedError('Task plan not found or access denied.');
  }
  if (plan.status === 'cancelled' || plan.status === 'completed') {
    throw new TaskStateTransitionError('task', plan.status, 'waiting_approval');
  }

  const step = plan.steps.find((s) => s.id === stepId);
  if (!step) {
    throw new TaskValidationError('STEP_NOT_FOUND', 'Step not found in task plan.', 404);
  }
  if (step.status === 'completed' || step.status === 'cancelled') {
    throw new TaskStateTransitionError('step', step.status, 'waiting_approval');
  }

  // Invalidate any previous tokens for this step
  invalidateApprovalsForTask(taskId, stepId);

  const now = options.nowMs ?? Date.now();
  const ttl = options.ttlMs ?? APPROVAL_TTL_MS;
  const planVersion = plan.planVersion;
  const effectiveActionType = (actionType || step.actionType || 'action').trim();
  const effectiveParams = params !== undefined ? params : step.params;
  const paramsHash = createHash(effectiveParams);
  const approvalToken = `appr_${crypto.randomUUID().replace(/-/g, '')}`;
  const expiresAt = now + ttl;

  const ticket: ApprovalTicket = {
    approvalToken,
    taskId,
    callerKey: plan.callerKey,
    threadId: plan.threadId,
    planVersion,
    stepId,
    actionType: effectiveActionType,
    paramsHash,
    issuedAt: now,
    expiresAt,
  };

  activeApprovals.set(approvalToken, ticket);
  persistApprovalsToDisk();

  step.approvalToken = approvalToken;
  step.approvalExpiresAt = expiresAt;
  step.approvalParamsHash = paramsHash;
  step.status = 'waiting_approval';
  plan.status = 'waiting_approval';
  updateTaskPlan(plan, now);

  return { approvalToken, expiresAt, planVersion };
}

export function verifyAndConsumeApprovalTicket(
  taskId: string,
  stepId: string,
  actionType: string,
  params: unknown,
  approvalToken: string,
  options: ApprovalAuthOptions = {},
): boolean {
  ensureStoreInitialized();
  const cleanToken = (approvalToken || '').trim();
  // Reject empty or non-server-issued token formats (e.g. passing step.id by mistake)
  if (!cleanToken || !cleanToken.startsWith('appr_')) {
    return false;
  }

  const ticket = activeApprovals.get(cleanToken);
  if (!ticket) return false;

  const now = options.nowMs ?? Date.now();
  if (ticket.expiresAt <= now) {
    activeApprovals.delete(cleanToken);
    persistApprovalsToDisk();
    return false;
  }

  const plan = getTaskPlan(taskId, options.threadId, options.callerKey, now);
  if (!plan) return false;

  const step = plan.steps.find((s) => s.id === stepId);
  if (!step) return false;

  // Prevent duplicate execution of already completed or unknown_outcome consequential step
  if (step.status === 'completed' || step.status === 'cancelled' || step.status === 'unknown_outcome') {
    return false;
  }
  const ledgerKey = `${taskId}:${stepId}`;
  const existingLedger = executionLedger.get(ledgerKey);
  if (existingLedger && existingLedger.status === 'confirmed') {
    return false;
  }

  const effectiveActionType = (actionType || step.actionType || 'action').trim();
  const effectiveParams = params !== undefined ? params : step.params;

  if (
    ticket.taskId !== taskId ||
    ticket.stepId !== stepId ||
    ticket.planVersion !== plan.planVersion ||
    ticket.actionType !== effectiveActionType ||
    ticket.paramsHash !== createHash(effectiveParams) ||
    step.approvalToken !== cleanToken
  ) {
    return false;
  }

  const effectiveCaller = (options.callerKey || 'default_caller').trim();
  if (ticket.callerKey !== effectiveCaller) {
    return false;
  }
  if (options.threadId && ticket.threadId !== options.threadId) {
    return false;
  }

  // Consume single-use ticket immediately
  activeApprovals.delete(cleanToken);
  persistApprovalsToDisk();
  delete step.approvalToken;
  updateTaskPlan(plan, now);
  return true;
}

export function requestFreshApproval(
  taskId: string,
  stepId: string,
  actionType: string,
  params: unknown,
  options: ApprovalAuthOptions = {},
): { approvalToken: string; expiresAt: number; planVersion: number } {
  ensureStoreInitialized();
  const plan = getTaskPlan(taskId, options.threadId, options.callerKey);
  if (!plan) {
    throw new TaskAccessDeniedError('Task plan not found or access denied.');
  }
  // Increment planVersion to invalidate any stale parameters or prior tickets
  plan.planVersion += 1;
  invalidateApprovalsForTask(taskId, stepId);
  updateTaskPlan(plan, options.nowMs);
  return issueApprovalTicket(taskId, stepId, actionType, params, options);
}

// ============================================================================
// IDEMPOTENT CONSEQUENTIAL EXECUTION LEDGER & UNKNOWN_OUTCOME RECONCILIATION
// ============================================================================

export function recordConsequentialStepDispatch(
  taskId: string,
  stepId: string,
  options: { callerKey?: string; threadId?: string; nowMs?: number } = {},
): string {
  ensureStoreInitialized();
  const plan = getTaskPlan(taskId, options.threadId, options.callerKey);
  if (!plan) throw new TaskAccessDeniedError();
  const step = plan.steps.find((s) => s.id === stepId);
  if (!step) throw new TaskValidationError('STEP_NOT_FOUND', 'Step not found.', 404);

  const ledgerKey = `${taskId}:${stepId}`;
  const existing = executionLedger.get(ledgerKey);
  if (existing && existing.status === 'confirmed') {
    throw new TaskValidationError(
      'DUPLICATE_CONSEQUENTIAL_EXECUTION',
      `Consequential step "${stepId}" has already been executed and confirmed (receipt: ${existing.receipt}).`,
      409,
    );
  }
  if (step.status === 'unknown_outcome') {
    throw new TaskValidationError(
      'STEP_UNKNOWN_OUTCOME_UNRECONCILED',
      `Consequential step "${stepId}" has an unknown outcome and cannot be re-dispatched before reconciliation.`,
      409,
    );
  }

  const now = options.nowMs ?? Date.now();
  const attemptId = `att_${crypto.randomUUID().replace(/-/g, '')}`;
  const record: ConsequentialExecutionRecord = {
    key: ledgerKey,
    taskId,
    stepId,
    callerKey: plan.callerKey,
    threadId: plan.threadId,
    attemptId,
    actionType: step.actionType,
    paramsHash: createHash(step.params),
    status: 'dispatched',
    dispatchedAt: now,
  };
  executionLedger.set(ledgerKey, record);
  persistLedgerToDisk();

  step.dispatchedAttemptId = attemptId;
  step.dispatchedAt = now;
  step.status = 'running';
  updateTaskPlan(plan, now);
  return attemptId;
}

export function confirmConsequentialStepExecution(
  taskId: string,
  stepId: string,
  attemptId: string,
  resultText: string,
  options: { nowMs?: number } = {},
): string {
  ensureStoreInitialized();
  const plan = taskStore.get(taskId);
  if (!plan) throw new TaskAccessDeniedError();
  const step = plan.steps.find((s) => s.id === stepId);
  if (!step) throw new TaskValidationError('STEP_NOT_FOUND', 'Step not found.', 404);

  const now = options.nowMs ?? Date.now();
  const receipt = `rcpt_${crypto
    .createHash('sha256')
    .update(`${taskId}:${stepId}:${attemptId}:${now}`)
    .digest('hex')
    .slice(0, 20)}`;

  const ledgerKey = `${taskId}:${stepId}`;
  executionLedger.set(ledgerKey, {
    key: ledgerKey,
    taskId,
    stepId,
    callerKey: plan.callerKey,
    threadId: plan.threadId,
    attemptId,
    actionType: step.actionType,
    paramsHash: createHash(step.params),
    status: 'confirmed',
    receipt,
    dispatchedAt: step.dispatchedAt ?? now,
    confirmedAt: now,
  });
  persistLedgerToDisk();

  step.status = 'completed';
  step.result = resultText;
  step.completedAt = now;
  step.executionReceipt = receipt;
  delete step.error;
  updateTaskPlan(plan, now);
  return receipt;
}

export function hasConfirmedConsequentialExecution(taskId: string, stepId: string): boolean {
  ensureStoreInitialized();
  const rec = executionLedger.get(`${taskId}:${stepId}`);
  return Boolean(rec && rec.status === 'confirmed');
}

export function setStepUnknownOutcome(
  taskId: string,
  stepId: string,
  errorMsg: string,
  options: { callerKey?: string; threadId?: string; nowMs?: number } = {},
): TaskPlan | null {
  ensureStoreInitialized();
  const plan = getTaskPlan(taskId, options.threadId, options.callerKey);
  if (!plan) return null;
  const step = plan.steps.find((s) => s.id === stepId);
  if (!step) return null;

  step.status = 'unknown_outcome';
  step.error = errorMsg;
  plan.status = 'paused';
  plan.pauseReason = 'unknown_outcome_requires_reconciliation';
  return updateTaskPlan(plan, options.nowMs);
}

export interface OutcomeVerificationEvidence {
  /** Server-side verification probe or execution receipt confirming actual completion. */
  verificationProbe?: (step: TaskStep, plan: TaskPlan) => {
    verified: boolean;
    outcome: 'success' | 'failed';
    receipt?: string;
    details?: string;
  };
  /** Execution receipt previously issued by the server ledger. */
  executionReceipt?: string;
  callerKey?: string;
  threadId?: string;
  nowMs?: number;
}

/**
 * Reconciles an interrupted consequential step in `unknown_outcome` state.
 *
 * CRITICAL SAFETY INVARIANT:
 * Never accepts an unverified claim that a consequential operation succeeded.
 * To transition `unknown_outcome -> completed`, the server must verify EITHER:
 * 1. A confirmed execution record in the server's `executionLedger` matching the step, OR
 * 2. A server-side `verificationProbe` returning `{ verified: true, outcome: 'success' }`.
 *
 * If a caller requests `outcome === 'success'` without server-verified evidence,
 * this function throws a `TaskValidationError` ('UNVERIFIED_OUTCOME_SUCCESS', 409)
 * and refuses to fabricate completion.
 */
export function reconcileUnknownOutcome(
  taskId: string,
  stepId: string,
  outcome: 'success' | 'failed',
  details?: string,
  evidence: OutcomeVerificationEvidence = {},
): TaskPlan | null {
  ensureStoreInitialized();
  const plan = getTaskPlan(taskId, evidence.threadId, evidence.callerKey);
  if (!plan) return null;
  const step = plan.steps.find((s) => s.id === stepId);
  if (!step || step.status !== 'unknown_outcome') return null;

  const now = evidence.nowMs ?? Date.now();
  const ledgerKey = `${taskId}:${stepId}`;
  const ledgerEntry = executionLedger.get(ledgerKey);

  if (outcome === 'success') {
    const ledgerConfirmed = Boolean(
      ledgerEntry &&
        ledgerEntry.status === 'confirmed' &&
        (!evidence.executionReceipt || ledgerEntry.receipt === evidence.executionReceipt),
    );
    const probeResult = evidence.verificationProbe
      ? evidence.verificationProbe(step, plan)
      : null;
    const probeConfirmed = Boolean(
      probeResult && probeResult.verified === true && probeResult.outcome === 'success',
    );

    if (!ledgerConfirmed && !probeConfirmed) {
      throw new TaskValidationError(
        'UNVERIFIED_OUTCOME_SUCCESS',
        'Cannot reconcile unknown_outcome step as completed without verifiable server-side execution evidence.',
        409,
      );
    }

    assertValidStepTransition(step.status, 'completed');
    const receipt =
      ledgerEntry?.receipt ||
      probeResult?.receipt ||
      `rcpt_verified_${crypto.randomUUID().slice(0, 12)}`;

    executionLedger.set(ledgerKey, {
      key: ledgerKey,
      taskId,
      stepId,
      callerKey: plan.callerKey,
      threadId: plan.threadId,
      attemptId: step.dispatchedAttemptId || 'reconciled_attempt',
      actionType: step.actionType,
      paramsHash: createHash(step.params),
      status: 'confirmed',
      receipt,
      dispatchedAt: step.dispatchedAt ?? now,
      confirmedAt: now,
    });
    persistLedgerToDisk();

    step.status = 'completed';
    step.result =
      probeResult?.details ||
      details ||
      `Verified and reconciled via ${ledgerConfirmed ? 'server execution ledger' : 'state verification probe'}.`;
    step.completedAt = now;
    step.executionReceipt = receipt;
    step.reconciledBy = ledgerConfirmed ? 'server_ledger' : 'state_probe';
    delete step.error;
  } else {
    assertValidStepTransition(step.status, 'failed');
    if (ledgerEntry) {
      ledgerEntry.status = 'failed';
      persistLedgerToDisk();
    }
    step.status = 'failed';
    step.error =
      details || 'Consequential operation outcome could not be verified and was marked failed.';
    step.reconciledBy = 'manual_failure_ack';
  }

  delete plan.pauseReason;
  const allCompleted = plan.steps.every((s) => s.status === 'completed');
  plan.status = allCompleted ? 'completed' : outcome === 'failed' ? 'paused' : 'running';
  return updateTaskPlan(plan, now);
}

export function buildTaskCompletionReport(plan: TaskPlan, nowMs = Date.now()): TaskCompletionReport {
  const accomplished = plan.steps
    .filter((s) => s.status === 'completed')
    .map((s) => `${s.title}${s.result ? `: ${s.result.slice(0, 160)}` : ''}`);
  const outputsProduced = plan.steps
    .filter((s) => s.status === 'completed' && s.result)
    .map((s) => s.result!.slice(0, 240));
  const failures = plan.steps
    .filter((s) => s.status === 'failed' || s.status === 'unknown_outcome')
    .map((s) => `${s.title} (${s.status}): ${s.error || 'Failed'}`);
  const remainingWork = plan.steps
    .filter((s) => s.status === 'pending' || s.status === 'waiting_approval' || s.status === 'paused')
    .map((s) => `${s.title} (${s.status})`);

  return {
    accomplished,
    outputsProduced,
    failures,
    remainingWork,
    completedAt: nowMs,
  };
}

export function resetTaskStoreForTesting(options?: { keepDiskFiles?: boolean }): void {
  taskStore.clear();
  activeApprovals.clear();
  executionLedger.clear();

  if (!options?.keepDiskFiles) {
    try {
      if (fs.existsSync(taskCheckpointDir)) {
        for (const file of fs.readdirSync(taskCheckpointDir)) {
          if (
            file.endsWith('.task.json') ||
            file === '_approvals.json' ||
            file === '_execution_ledger.json'
          ) {
            try {
              fs.unlinkSync(path.resolve(taskCheckpointDir, file));
            } catch {
              // ignore
            }
          }
        }
      }
    } catch {
      // ignore
    }
  }
  isLoadedFromDisk = true;
}
