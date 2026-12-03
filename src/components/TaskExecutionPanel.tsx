import React, { useState } from 'react';

export interface TaskStepUI {
  id: string;
  title: string;
  description: string;
  risk: 'safe' | 'consequential';
  status: 'pending' | 'running' | 'waiting_approval' | 'paused' | 'completed' | 'failed' | 'cancelled' | 'unknown_outcome';
  result?: string;
  error?: string;
}

export interface TaskPlanUI {
  taskId: string;
  goal: string;
  status: 'planning' | 'running' | 'waiting_approval' | 'paused' | 'completed' | 'failed' | 'cancelled';
  steps: TaskStepUI[];
  currentStepIndex: number;
}

interface TaskExecutionPanelProps {
  plan: TaskPlanUI;
  onApproveStep: (taskId: string, stepId: string, actionType: string, params: unknown, token: string) => Promise<void>;
  onRequestFreshApproval: (taskId: string, stepId: string, actionType: string, params: unknown) => Promise<void>;
  onReconcile: (taskId: string, stepId: string, outcome: 'success' | 'failed', details?: string) => Promise<void>;
  onCancelTask: (taskId: string) => void;
}

export const TaskExecutionPanel: React.FC<TaskExecutionPanelProps> = ({
  plan,
  onApproveStep,
  onRequestFreshApproval,
  onReconcile,
  onCancelTask,
}) => {
  const [busyStepId, setBusyStepId] = useState<string | null>(null);

  const getStatusColor = (status: TaskStepUI['status']) => {
    switch (status) {
      case 'completed':
        return 'text-emerald-500 border-emerald-500/30 bg-emerald-500/10';
      case 'running':
        return 'text-sky-500 border-sky-500/30 bg-sky-500/10 animate-pulse';
      case 'waiting_approval':
        return 'text-amber-500 border-amber-500/30 bg-amber-500/10';
      case 'unknown_outcome':
        return 'text-rose-500 border-rose-500/30 bg-rose-500/10';
      case 'failed':
        return 'text-red-500 border-red-500/30 bg-red-500/10';
      case 'paused':
        return 'text-yellow-500 border-yellow-500/30 bg-yellow-500/10';
      case 'cancelled':
        return 'text-slate-400 border-slate-500/30 bg-slate-500/10';
      default:
        return 'text-slate-500 border-slate-700 bg-slate-800/40';
    }
  };

  return (
    <div className="my-4 rounded-xl border border-slate-800 bg-slate-900/80 p-4 text-slate-100 shadow-xl backdrop-blur-md">
      <div className="flex items-center justify-between border-b border-slate-800 pb-3">
        <div>
          <span className="text-xs font-semibold uppercase tracking-wider text-red-500">
            Adaptive Task Execution
          </span>
          <h3 className="text-sm font-medium text-slate-200 mt-0.5">{plan.goal}</h3>
        </div>
        <div className="flex items-center gap-2">
          <span className={`text-xs px-2 py-0.5 rounded-full border ${getStatusColor(plan.status as any)}`}>
            {plan.status.replace('_', ' ')}
          </span>
          <button
            onClick={() => onCancelTask(plan.taskId)}
            className="text-xs text-slate-400 hover:text-red-400 transition-colors px-2 py-1 rounded bg-slate-800 hover:bg-slate-700"
          >
            Cancel
          </button>
        </div>
      </div>

      <div className="mt-4 space-y-3">
        {plan.steps.map((step, idx) => (
          <div
            key={step.id}
            className={`rounded-lg border p-3 transition-all ${
              step.status === 'running'
                ? 'border-sky-500/50 bg-sky-950/20'
                : step.status === 'waiting_approval'
                  ? 'border-amber-500/50 bg-amber-950/20'
                  : 'border-slate-800 bg-slate-950/40'
            }`}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="text-xs font-mono text-slate-500">0{idx + 1}</span>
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
              </div>
              <span className={`text-xs px-2 py-0.5 rounded border font-mono ${getStatusColor(step.status)}`}>
                {step.status.replace('_', ' ')}
              </span>
            </div>

            <p className="mt-1.5 text-xs text-slate-400">{step.description}</p>

            {step.error && (
              <div className="mt-2 text-xs text-red-400 bg-red-950/30 border border-red-500/20 p-2 rounded">
                Error: {step.error}
              </div>
            )}

            {step.result && (
              <div className="mt-2 text-xs text-emerald-400 bg-emerald-950/30 border border-emerald-500/20 p-2 rounded font-mono">
                {step.result}
              </div>
            )}

            {step.status === 'waiting_approval' && (
              <div className="mt-3 flex items-center gap-2 pt-2 border-t border-amber-500/20">
                <span className="text-xs text-amber-300">Consequential action requires explicit approval.</span>
                <button
                  disabled={busyStepId === step.id}
                  onClick={async () => {
                    setBusyStepId(step.id);
                    try {
                      await onApproveStep(plan.taskId, step.id, 'action', {}, step.id);
                    } finally {
                      setBusyStepId(null);
                    }
                  }}
                  className="ml-auto px-3 py-1 bg-amber-600 hover:bg-amber-500 text-slate-950 font-semibold text-xs rounded transition-colors disabled:opacity-50"
                >
                  Approve & Execute
                </button>
                <button
                  disabled={busyStepId === step.id}
                  onClick={async () => {
                    setBusyStepId(step.id);
                    try {
                      await onRequestFreshApproval(plan.taskId, step.id, 'action', {});
                    } finally {
                      setBusyStepId(null);
                    }
                  }}
                  className="px-3 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs rounded transition-colors"
                >
                  Refresh Approval
                </button>
              </div>
            )}

            {step.status === 'unknown_outcome' && (
              <div className="mt-3 flex items-center gap-2 pt-2 border-t border-rose-500/20">
                <span className="text-xs text-rose-300">Interrupted operation — outcome unknown. Reconcile state:</span>
                <button
                  onClick={() => onReconcile(plan.taskId, step.id, 'success', 'Manually reconciled as successful')}
                  className="ml-auto px-3 py-1 bg-emerald-600 hover:bg-emerald-500 text-white text-xs rounded"
                >
                  Mark Success
                </button>
                <button
                  onClick={() => onReconcile(plan.taskId, step.id, 'failed', 'Manually reconciled as failed')}
                  className="px-3 py-1 bg-red-600 hover:bg-red-500 text-white text-xs rounded"
                >
                  Mark Failed
                </button>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};
