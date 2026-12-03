import React, { useState } from 'react';
import type { CapabilityBadgeUI, TaskPlanUI, TaskStepUI } from '../types/ultron';

export type { CapabilityBadgeUI, TaskPlanUI, TaskStepUI };

export interface TaskExecutionPanelProps {
  plan: TaskPlanUI;
  capabilityBadges?: CapabilityBadgeUI[];
  onApproveStep: (
    taskId: string,
    stepId: string,
    actionType: string,
    params: Record<string, unknown>,
    token: string,
  ) => Promise<void>;
  onRequestFreshApproval: (
    taskId: string,
    stepId: string,
    actionType: string,
    params: Record<string, unknown>,
  ) => Promise<void>;
  onReconcile: (
    taskId: string,
    stepId: string,
    outcome: 'success' | 'failed',
    details?: string,
    evidence?: { executionReceipt?: string; verificationProbe?: boolean },
  ) => Promise<void>;
  onCancelTask: (taskId: string) => Promise<void> | void;
  onPauseTask?: (taskId: string) => Promise<void>;
  onResumeTask?: (taskId: string) => Promise<void>;
  onModifyStep?: (
    taskId: string,
    stepId: string,
    updates: {
      title?: string;
      description?: string;
      actionType?: string;
      params?: Record<string, unknown>;
    },
  ) => Promise<void>;
}

export const TaskExecutionPanel: React.FC<TaskExecutionPanelProps> = ({
  plan,
  capabilityBadges,
  onApproveStep,
  onRequestFreshApproval,
  onReconcile,
  onCancelTask,
  onPauseTask,
  onResumeTask,
  onModifyStep,
}) => {
  const [busyStepId, setBusyStepId] = useState<string | null>(null);
  const [busyPlanAction, setBusyPlanAction] = useState<string | null>(null);
  const [panelError, setPanelError] = useState<string | null>(null);
  const [editingStepId, setEditingStepId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editDescription, setEditDescription] = useState('');

  const badges = capabilityBadges ?? plan.capabilityBadges ?? [];
  const isTerminal =
    plan.status === 'completed' || plan.status === 'failed' || plan.status === 'cancelled';

  const getStatusColor = (status: TaskStepUI['status'] | TaskPlanUI['status']) => {
    switch (status) {
      case 'completed':
        return 'text-emerald-400 border-emerald-500/30 bg-emerald-500/10';
      case 'running':
        return 'text-sky-400 border-sky-500/30 bg-sky-500/10 animate-pulse';
      case 'waiting_approval':
        return 'text-amber-400 border-amber-500/30 bg-amber-500/10';
      case 'unknown_outcome':
        return 'text-rose-400 border-rose-500/30 bg-rose-500/10';
      case 'failed':
        return 'text-red-400 border-red-500/30 bg-red-500/10';
      case 'paused':
        return 'text-yellow-400 border-yellow-500/30 bg-yellow-500/10';
      case 'cancelled':
        return 'text-slate-400 border-slate-500/30 bg-slate-500/10';
      default:
        return 'text-slate-400 border-slate-700 bg-slate-800/40';
    }
  };

  const handlePlanAction = async (label: string, fn: () => Promise<void> | void) => {
    setPanelError(null);
    setBusyPlanAction(label);
    try {
      await fn();
    } catch (err) {
      setPanelError(err instanceof Error ? err.message : 'Task operation failed.');
    } finally {
      setBusyPlanAction(null);
    }
  };

  const handleStepAction = async (stepId: string, fn: () => Promise<void>) => {
    setPanelError(null);
    setBusyStepId(stepId);
    try {
      await fn();
    } catch (err) {
      setPanelError(err instanceof Error ? err.message : 'Step operation failed.');
    } finally {
      setBusyStepId(null);
    }
  };

  return (
    <div
      data-testid="task-execution-panel"
      className="my-4 rounded-xl border border-slate-800 bg-slate-900/85 p-4 text-slate-100 shadow-xl backdrop-blur-md"
    >
      {/* Header & Lifecycle Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-rose-500">
              Adaptive Task Execution
            </span>
            {typeof plan.planVersion === 'number' && (
              <span className="text-[10px] font-mono text-slate-500">v{plan.planVersion}</span>
            )}
          </div>
          <h3 className="mt-0.5 text-sm font-medium text-slate-200 truncate">{plan.goal}</h3>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span
            className={`text-xs px-2.5 py-0.5 rounded-full border font-mono ${getStatusColor(
              plan.status,
            )}`}
          >
            {plan.status.replace('_', ' ')}
          </span>

          {onPauseTask && (plan.status === 'running' || plan.status === 'planning') && (
            <button
              type="button"
              disabled={Boolean(busyPlanAction)}
              onClick={() => void handlePlanAction('pause', () => onPauseTask(plan.taskId))}
              className="text-xs text-yellow-300 hover:text-yellow-200 transition-colors px-2.5 py-1 rounded bg-yellow-500/10 border border-yellow-500/30 hover:bg-yellow-500/20 disabled:opacity-50 cursor-pointer"
            >
              Pause
            </button>
          )}

          {onResumeTask && plan.status === 'paused' && (
            <button
              type="button"
              disabled={Boolean(busyPlanAction)}
              onClick={() => void handlePlanAction('resume', () => onResumeTask(plan.taskId))}
              className="text-xs text-emerald-300 hover:text-emerald-200 transition-colors px-2.5 py-1 rounded bg-emerald-500/15 border border-emerald-500/30 hover:bg-emerald-500/25 disabled:opacity-50 cursor-pointer"
            >
              Resume
            </button>
          )}

          {!isTerminal && (
            <button
              type="button"
              disabled={Boolean(busyPlanAction)}
              onClick={() => void handlePlanAction('cancel', () => onCancelTask(plan.taskId))}
              className="text-xs text-slate-400 hover:text-red-400 transition-colors px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-50 cursor-pointer"
            >
              Cancel
            </button>
          )}
        </div>
      </div>

      {/* Active Capability Badges */}
      {badges.length > 0 && (
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          {badges.map((b) => (
            <span
              key={b.capability}
              title={b.reason || b.label}
              className={`text-[10.5px] px-2 py-0.5 rounded-md border font-medium ${
                !b.supported
                  ? 'border-red-500/30 bg-red-950/30 text-red-300'
                  : b.active
                    ? 'border-sky-500/30 bg-sky-950/30 text-sky-300'
                    : 'border-slate-800 bg-slate-900 text-slate-400'
              }`}
            >
              {b.label}
              {!b.supported ? ' (Unsupported)' : ''}
            </span>
          ))}
        </div>
      )}

      {plan.pauseReason && plan.status === 'paused' && (
        <div className="mt-2.5 rounded-lg border border-yellow-500/30 bg-yellow-950/20 px-3 py-2 text-xs text-yellow-300">
          Paused: {plan.pauseReason}
        </div>
      )}

      {panelError && (
        <div className="mt-2.5 flex items-center justify-between gap-2 rounded-lg border border-red-500/30 bg-red-950/30 px-3 py-2 text-xs text-red-300">
          <span>{panelError}</span>
          <button
            type="button"
            onClick={() => setPanelError(null)}
            className="text-[11px] underline hover:text-red-200 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Steps List */}
      <div className="mt-4 space-y-3">
        {plan.steps.map((step, idx) => {
          const isStepBusy = busyStepId === step.id;
          const isEditing = editingStepId === step.id;
          const canModify =
            Boolean(onModifyStep) &&
            !isTerminal &&
            (step.status === 'pending' ||
              step.status === 'waiting_approval' ||
              step.status === 'paused');
          const hasValidToken =
            typeof step.approvalToken === 'string' && step.approvalToken.startsWith('appr_');

          return (
            <div
              key={step.id}
              className={`rounded-lg border p-3 transition-all ${
                step.status === 'running'
                  ? 'border-sky-500/50 bg-sky-950/20'
                  : step.status === 'waiting_approval'
                    ? 'border-amber-500/50 bg-amber-950/20'
                    : step.status === 'unknown_outcome'
                      ? 'border-rose-500/50 bg-rose-950/20'
                      : 'border-slate-800 bg-slate-950/40'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-xs font-mono text-slate-500">
                    {String(idx + 1).padStart(2, '0')}
                  </span>
                  <span className="text-sm font-medium text-slate-200">{step.title}</span>
                  <span
                    className={`text-[10px] px-1.5 py-0.5 rounded uppercase font-mono tracking-wider ${
                      step.risk === 'consequential'
                        ? 'bg-amber-500/10 text-amber-400 border border-amber-500/20'
                        : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    {step.risk}
                  </span>
                  {step.actionType && (
                    <span className="text-[10px] font-mono text-slate-500">
                      [{step.actionType}]
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  {canModify && !isEditing && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingStepId(step.id);
                        setEditTitle(step.title);
                        setEditDescription(step.description);
                      }}
                      className="text-[11px] px-2 py-0.5 rounded border border-slate-700 bg-slate-800/80 text-slate-300 hover:bg-slate-700 cursor-pointer"
                    >
                      Modify
                    </button>
                  )}
                  <span
                    className={`text-xs px-2 py-0.5 rounded border font-mono ${getStatusColor(
                      step.status,
                    )}`}
                  >
                    {step.status.replace('_', ' ')}
                  </span>
                </div>
              </div>

              {isEditing && onModifyStep ? (
                <div className="mt-2.5 space-y-2 rounded-lg border border-slate-700 bg-slate-900/90 p-2.5">
                  <input
                    type="text"
                    value={editTitle}
                    onChange={(e) => setEditTitle(e.target.value)}
                    placeholder="Step title"
                    className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs text-slate-100"
                  />
                  <textarea
                    rows={2}
                    value={editDescription}
                    onChange={(e) => setEditDescription(e.target.value)}
                    placeholder="Step description"
                    className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs text-slate-100"
                  />
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingStepId(null)}
                      className="px-2.5 py-1 rounded text-xs text-slate-400 hover:text-slate-200 cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={isStepBusy || !editTitle.trim()}
                      onClick={() =>
                        void handleStepAction(step.id, async () => {
                          await onModifyStep(plan.taskId, step.id, {
                            title: editTitle.trim(),
                            description: editDescription.trim(),
                          });
                          setEditingStepId(null);
                        })
                      }
                      className="px-3 py-1 rounded bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white disabled:opacity-50 cursor-pointer"
                    >
                      Save Step (Bumps Plan Version)
                    </button>
                  </div>
                </div>
              ) : (
                <p className="mt-1.5 text-xs text-slate-400">{step.description}</p>
              )}

              {step.error && (
                <div className="mt-2 text-xs text-red-400 bg-red-950/30 border border-red-500/20 p-2 rounded">
                  Error: {step.error}
                </div>
              )}

              {step.result && (
                <div className="mt-2 text-xs text-emerald-400 bg-emerald-950/30 border border-emerald-500/20 p-2 rounded font-mono whitespace-pre-wrap">
                  {step.result}
                </div>
              )}

              {/* Server-Authoritative Consequential Step Approval Gate */}
              {step.status === 'waiting_approval' && (
                <div className="mt-3 flex flex-wrap items-center gap-2 pt-2 border-t border-amber-500/20">
                  <span className="text-xs text-amber-300">
                    Consequential action ({step.actionType || 'action'}) requires explicit server-verified approval.
                  </span>
                  <div className="ml-auto flex items-center gap-2">
                    {hasValidToken && (
                      <button
                        type="button"
                        disabled={isStepBusy}
                        onClick={() =>
                          void handleStepAction(step.id, async () => {
                            await onApproveStep(
                              plan.taskId,
                              step.id,
                              step.actionType || 'action',
                              step.params ?? {},
                              step.approvalToken!,
                            );
                          })
                        }
                        className="px-3 py-1 bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs rounded transition-colors disabled:opacity-50 cursor-pointer"
                      >
                        {isStepBusy ? 'Executing…' : 'Approve & Execute'}
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={isStepBusy}
                      onClick={() =>
                        void handleStepAction(step.id, async () => {
                          await onRequestFreshApproval(
                            plan.taskId,
                            step.id,
                            step.actionType || 'action',
                            step.params ?? {},
                          );
                        })
                      }
                      className="px-3 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs rounded transition-colors disabled:opacity-50 cursor-pointer"
                    >
                      {hasValidToken ? 'Refresh Approval' : 'Request Approval Token'}
                    </button>
                  </div>
                </div>
              )}

              {/* Unknown Outcome Truthful Reconciliation Gate */}
              {step.status === 'unknown_outcome' && (
                <div className="mt-3 flex flex-wrap items-center gap-2 pt-2 border-t border-rose-500/20">
                  <span className="text-xs text-rose-300">
                    Interrupted consequential step — outcome unknown. Verify server receipt or mark failed:
                  </span>
                  <div className="ml-auto flex items-center gap-2">
                    <button
                      type="button"
                      disabled={isStepBusy}
                      onClick={() =>
                        void handleStepAction(step.id, async () => {
                          await onReconcile(
                            plan.taskId,
                            step.id,
                            'success',
                            'Reconciled via server execution receipt check',
                            step.executionReceipt
                              ? { executionReceipt: step.executionReceipt }
                              : undefined,
                          );
                        })
                      }
                      className="px-3 py-1 bg-emerald-600 hover:bg-emerald-500 text-white text-xs rounded disabled:opacity-50 cursor-pointer"
                      title="Requires a verified server execution receipt in the ledger; rejects unverified success claims"
                    >
                      Verify Server Receipt
                    </button>
                    <button
                      type="button"
                      disabled={isStepBusy}
                      onClick={() =>
                        void handleStepAction(step.id, async () => {
                          await onReconcile(
                            plan.taskId,
                            step.id,
                            'failed',
                            'Marked failed after interrupted execution',
                          );
                        })
                      }
                      className="px-3 py-1 bg-red-600 hover:bg-red-500 text-white text-xs rounded disabled:opacity-50 cursor-pointer"
                    >
                      Mark Failed
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Structured Completion Report */}
      {plan.completionReport && (
        <div className="mt-4 rounded-lg border border-slate-800 bg-slate-950/60 p-3 text-xs text-slate-300">
          <div className="flex items-center justify-between font-semibold text-slate-200">
            <span>Task Execution Summary</span>
            <span className="font-mono text-[11px] text-slate-400">
              {plan.completionReport.completedSteps}/{plan.completionReport.totalSteps} completed
            </span>
          </div>
          <p className="mt-1 text-slate-400">{plan.completionReport.summary}</p>
        </div>
      )}
    </div>
  );
};

