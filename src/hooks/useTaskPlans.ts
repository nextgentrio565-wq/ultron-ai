import { useCallback, useState } from 'react';
import type { User } from 'firebase/auth';
import { normalizeTaskPlan } from '../lib/debateSse';
import type { TaskPlanUI } from '../types/ultron';
import { buildAuthApiHeaders } from '../lib/storage';

export interface UseTaskPlansParams {
  user: User | null;
  activeThreadId: string | null;
  onSyncStreamingTaskPlan?: (plan: TaskPlanUI) => void;
}

export function useTaskPlans({
  user,
  activeThreadId,
  onSyncStreamingTaskPlan,
}: UseTaskPlansParams) {
  const [enableTaskPlanning, setEnableTaskPlanning] = useState<boolean>(false);
  const [taskPlansById, setTaskPlansById] = useState<Record<string, TaskPlanUI>>({});

  const syncUpdatedTaskPlan = useCallback(
    (updatedRaw: unknown) => {
      const normalized = normalizeTaskPlan(updatedRaw);
      if (!normalized) return;
      setTaskPlansById((prev) => ({
        ...prev,
        [normalized.taskId]: normalized,
      }));
      onSyncStreamingTaskPlan?.(normalized);
    },
    [onSyncStreamingTaskPlan],
  );

  const resolveTaskThreadId = useCallback(
    (taskId: string): string => {
      const existing = taskPlansById[taskId];
      if (existing?.threadId) return existing.threadId;
      return activeThreadId || 'default_thread';
    },
    [taskPlansById, activeThreadId],
  );

  const handleApproveTaskStep = useCallback(
    async (
      taskId: string,
      stepId: string,
      actionType: string,
      params: Record<string, unknown>,
      approvalToken: string,
    ) => {
      const threadId = resolveTaskThreadId(taskId);
      const authHeaders = await buildAuthApiHeaders(user);
      const res = await fetch(`/api/tasks/${encodeURIComponent(taskId)}/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          threadId,
          stepId,
          actionType,
          params,
          approvalToken,
          autoResume: true,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok) {
        if (data.taskPlan) syncUpdatedTaskPlan(data.taskPlan);
        throw new Error(typeof data.error === 'string' ? data.error : 'Approval failed.');
      }
      if (data.taskPlan) syncUpdatedTaskPlan(data.taskPlan);
    },
    [resolveTaskThreadId, user, syncUpdatedTaskPlan],
  );

  const handleRequestFreshTaskApproval = useCallback(
    async (
      taskId: string,
      stepId: string,
      actionType: string,
      params: Record<string, unknown>,
    ) => {
      const threadId = resolveTaskThreadId(taskId);
      const authHeaders = await buildAuthApiHeaders(user);
      const res = await fetch(`/api/tasks/${encodeURIComponent(taskId)}/refresh-approval`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          threadId,
          stepId,
          actionType,
          params,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok) {
        throw new Error(
          typeof data.error === 'string' ? data.error : 'Could not refresh approval token.',
        );
      }
      if (data.taskPlan) syncUpdatedTaskPlan(data.taskPlan);
    },
    [resolveTaskThreadId, user, syncUpdatedTaskPlan],
  );

  const handleReconcileTaskStep = useCallback(
    async (
      taskId: string,
      stepId: string,
      outcome: 'success' | 'failed',
      details?: string,
      evidence?: { executionReceipt?: string; verificationProbe?: boolean },
    ) => {
      const threadId = resolveTaskThreadId(taskId);
      const authHeaders = await buildAuthApiHeaders(user);
      const res = await fetch(`/api/tasks/${encodeURIComponent(taskId)}/reconcile`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          threadId,
          stepId,
          outcome,
          details,
          ...(evidence?.executionReceipt ? { executionReceipt: evidence.executionReceipt } : {}),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok) {
        throw new Error(
          typeof data.error === 'string' ? data.error : 'Outcome reconciliation rejected.',
        );
      }
      if (data.taskPlan) syncUpdatedTaskPlan(data.taskPlan);
    },
    [resolveTaskThreadId, user, syncUpdatedTaskPlan],
  );

  const handleCancelTask = useCallback(
    async (taskId: string) => {
      const threadId = resolveTaskThreadId(taskId);
      const authHeaders = await buildAuthApiHeaders(user);
      const res = await fetch(`/api/tasks/${encodeURIComponent(taskId)}/cancel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({ threadId, reason: 'Cancelled by user' }),
      });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok) {
        throw new Error(typeof data.error === 'string' ? data.error : 'Could not cancel task.');
      }
      if (data.taskPlan) syncUpdatedTaskPlan(data.taskPlan);
    },
    [resolveTaskThreadId, user, syncUpdatedTaskPlan],
  );

  const handlePauseTask = useCallback(
    async (taskId: string) => {
      const threadId = resolveTaskThreadId(taskId);
      const authHeaders = await buildAuthApiHeaders(user);
      const res = await fetch(`/api/tasks/${encodeURIComponent(taskId)}/pause`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({ threadId, reason: 'Paused by user' }),
      });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok) {
        throw new Error(typeof data.error === 'string' ? data.error : 'Could not pause task.');
      }
      if (data.taskPlan) syncUpdatedTaskPlan(data.taskPlan);
    },
    [resolveTaskThreadId, user, syncUpdatedTaskPlan],
  );

  const handleResumeTask = useCallback(
    async (taskId: string) => {
      const threadId = resolveTaskThreadId(taskId);
      const authHeaders = await buildAuthApiHeaders(user);
      const res = await fetch(`/api/tasks/${encodeURIComponent(taskId)}/resume`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({ threadId, autoExecute: true }),
      });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok) {
        throw new Error(typeof data.error === 'string' ? data.error : 'Could not resume task.');
      }
      if (data.taskPlan) syncUpdatedTaskPlan(data.taskPlan);
    },
    [resolveTaskThreadId, user, syncUpdatedTaskPlan],
  );

  const handleModifyTaskStep = useCallback(
    async (
      taskId: string,
      stepId: string,
      updates: {
        title?: string;
        description?: string;
        actionType?: string;
        params?: Record<string, unknown>;
      },
    ) => {
      const threadId = resolveTaskThreadId(taskId);
      const authHeaders = await buildAuthApiHeaders(user);
      const res = await fetch(`/api/tasks/${encodeURIComponent(taskId)}/modify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          threadId,
          stepId,
          ...updates,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok) {
        throw new Error(typeof data.error === 'string' ? data.error : 'Could not modify step.');
      }
      if (data.taskPlan) syncUpdatedTaskPlan(data.taskPlan);
    },
    [resolveTaskThreadId, user, syncUpdatedTaskPlan],
  );

  return {
    enableTaskPlanning,
    setEnableTaskPlanning,
    taskPlansById,
    setTaskPlansById,
    syncUpdatedTaskPlan,
    handleApproveTaskStep,
    handleRequestFreshTaskApproval,
    handleReconcileTaskStep,
    handleCancelTask,
    handlePauseTask,
    handleResumeTask,
    handleModifyTaskStep,
  };
}
