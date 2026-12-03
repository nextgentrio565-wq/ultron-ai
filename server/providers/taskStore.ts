import crypto from 'node:crypto';

export type StepRisk = 'safe' | 'consequential';

export type TaskStepStatus =
  | 'pending'
  | 'running'
  | 'waiting_approval'
  | 'paused'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'unknown_outcome';

export interface TaskStep {
  id: string;
  title: string;
  description: string;
  risk: StepRisk;
  status: TaskStepStatus;
  result?: string;
  error?: string;
  approvalToken?: string;
  approvalExpiresAt?: number;
  approvalParamsHash?: string;
}

export interface TaskPlan {
  taskId: string;
  threadId: string;
  goal: string;
  planVersion: number;
  status: 'planning' | 'running' | 'waiting_approval' | 'paused' | 'completed' | 'failed' | 'cancelled';
  steps: TaskStep[];
  currentStepIndex: number;
  createdAt: number;
  updatedAt: number;
  batchTimeoutMs: number;
}

interface ApprovalTicket {
  taskId: string;
  planVersion: number;
  stepId: string;
  actionType: string;
  paramsHash: string;
  expiresAt: number;
}

const APPROVAL_TTL_MS = 15 * 60 * 1000; // 15 minutes
const taskStore = new Map<string, TaskPlan>();
const activeApprovals = new Map<string, ApprovalTicket>();

export function createHash(data: unknown): string {
  return crypto.createHash('sha256').update(JSON.stringify(data || {})).digest('hex');
}

export function classifyStepRisk(actionType: string, description: string): StepRisk {
  const text = `${actionType} ${description}`.toLowerCase();
  if (
    /\b(delete|remove|drop|destroy|overwrite|write|save|publish|send|email|post|external|purchase|billing|auth|password|secret|config)\b/.test(
      text,
    )
  ) {
    return 'consequential';
  }
  return 'safe';
}

export function generateTaskPlan(
  threadId: string,
  goal: string,
  rawSteps: Array<{ title: string; description: string; actionType?: string }>,
): TaskPlan {
  const taskId = `task_${crypto.randomUUID()}`;
  const now = Date.now();
  const steps: TaskStep[] = rawSteps.map((s, idx) => {
    const risk = classifyStepRisk(s.actionType || 'read', s.description);
    return {
      id: `step_${idx + 1}_${crypto.randomUUID().slice(0, 6)}`,
      title: s.title,
      description: s.description,
      risk,
      status: 'pending',
    };
  });

  const plan: TaskPlan = {
    taskId,
    threadId,
    goal,
    planVersion: 1,
    status: 'planning',
    steps,
    currentStepIndex: 0,
    createdAt: now,
    updatedAt: now,
    batchTimeoutMs: 45_000,
  };

  taskStore.set(taskId, plan);
  return plan;
}

export function getTaskPlan(taskId: string, threadId?: string): TaskPlan | null {
  const plan = taskStore.get(taskId);
  if (!plan) return null;
  if (threadId && plan.threadId !== threadId) {
    // Cross-thread access security violation
    return null;
  }
  return plan;
}

export function updateTaskPlan(plan: TaskPlan): TaskPlan {
  plan.updatedAt = Date.now();
  taskStore.set(plan.taskId, plan);
  return plan;
}

export function issueApprovalTicket(
  taskId: string,
  stepId: string,
  actionType: string,
  params: unknown,
): { approvalToken: string; expiresAt: number } {
  const plan = taskStore.get(taskId);
  if (!plan) throw new Error('Task plan not found');

  const step = plan.steps.find((s) => s.id === stepId);
  if (!step) throw new Error('Step not found in plan');

  const planVersion = plan.planVersion;
  const paramsHash = createHash(params);
  const approvalToken = `appr_${crypto.randomUUID()}`;
  const expiresAt = Date.now() + APPROVAL_TTL_MS;

  const ticket: ApprovalTicket = {
    taskId,
    planVersion,
    stepId,
    actionType,
    paramsHash,
    expiresAt,
  };

  activeApprovals.set(approvalToken, ticket);

  step.approvalToken = approvalToken;
  step.approvalExpiresAt = expiresAt;
  step.approvalParamsHash = paramsHash;
  step.status = 'waiting_approval';
  updateTaskPlan(plan);

  return { approvalToken, expiresAt };
}

export function verifyAndConsumeApprovalTicket(
  taskId: string,
  stepId: string,
  actionType: string,
  params: unknown,
  approvalToken: string,
): boolean {
  const cleanToken = (approvalToken || '').trim();
  if (!cleanToken) return false;

  const ticket = activeApprovals.get(cleanToken);
  if (!ticket) return false;

  const now = Date.now();
  if (ticket.expiresAt < now) {
    activeApprovals.delete(cleanToken);
    return false;
  }

  const plan = taskStore.get(taskId);
  if (!plan) return false;

  if (
    ticket.taskId !== taskId ||
    ticket.stepId !== stepId ||
    ticket.planVersion !== plan.planVersion ||
    ticket.actionType !== actionType ||
    ticket.paramsHash !== createHash(params)
  ) {
    return false;
  }

  // Consume ticket so it cannot be replayed
  activeApprovals.delete(cleanToken);
  return true;
}

export function requestFreshApproval(
  taskId: string,
  stepId: string,
  actionType: string,
  params: unknown,
): { approvalToken: string; expiresAt: number } {
  const plan = taskStore.get(taskId);
  if (!plan) throw new Error('Task plan not found');
  // Increment plan version to invalidate any stale parameters or prior tickets
  plan.planVersion += 1;
  updateTaskPlan(plan);
  return issueApprovalTicket(taskId, stepId, actionType, params);
}

export function setStepUnknownOutcome(taskId: string, stepId: string, errorMsg: string): TaskPlan | null {
  const plan = taskStore.get(taskId);
  if (!plan) return null;
  const step = plan.steps.find((s) => s.id === stepId);
  if (!step) return null;

  step.status = 'unknown_outcome';
  step.error = errorMsg;
  plan.status = 'paused';
  return updateTaskPlan(plan);
}

export function reconcileUnknownOutcome(
  taskId: string,
  stepId: string,
  outcome: 'success' | 'failed',
  details?: string,
): TaskPlan | null {
  const plan = taskStore.get(taskId);
  if (!plan) return null;
  const step = plan.steps.find((s) => s.id === stepId);
  if (!step || step.status !== 'unknown_outcome') return null;

  if (outcome === 'success') {
    step.status = 'completed';
    step.result = details || 'Reconciled as successful';
    delete step.error;
  } else {
    step.status = 'failed';
    step.error = details || 'Reconciled as failed';
  }
  plan.status = 'running';
  return updateTaskPlan(plan);
}

export function resetTaskStoreForTesting(): void {
  taskStore.clear();
  activeApprovals.clear();
}
