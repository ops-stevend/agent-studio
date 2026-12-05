import { z } from 'zod';

function freezeTransitions<S extends string>(
  table: Record<S, S[]>,
): Readonly<Record<S, readonly S[]>> {
  for (const transitions of Object.values(table)) Object.freeze(transitions);
  return Object.freeze(table);
}

export const RunStateSchema = z.enum([
  'created',
  'queued',
  'running',
  'pausing',
  'paused',
  'waiting_for_input',
  'waiting_for_approval',
  'cancelling',
  'cancelled',
  'completed',
  'failed',
  'interrupted',
]);
export type RunState = z.infer<typeof RunStateSchema>;
export const RUN_TRANSITIONS: Readonly<Record<RunState, readonly RunState[]>> =
  freezeTransitions<RunState>({
    created: ['queued', 'cancelled', 'failed'],
    queued: ['running', 'cancelling', 'failed', 'interrupted'],
    running: [
      'pausing',
      'waiting_for_input',
      'waiting_for_approval',
      'cancelling',
      'completed',
      'failed',
      'interrupted',
    ],
    pausing: ['paused', 'cancelling', 'failed', 'interrupted'],
    paused: ['queued', 'cancelling', 'failed'],
    waiting_for_input: ['queued', 'pausing', 'cancelling', 'failed', 'interrupted'],
    waiting_for_approval: ['queued', 'pausing', 'cancelling', 'failed', 'interrupted'],
    cancelling: ['cancelled', 'failed', 'interrupted'],
    cancelled: [],
    completed: [],
    failed: [],
    interrupted: ['queued', 'cancelling', 'failed'],
  });

/** A session persists across turns; a completed turn does not complete its session. */
export const AgentSessionStateSchema = z.enum([
  'created',
  'ready',
  'running',
  'waiting',
  'suspended',
  'completed',
  'failed',
  'cancelled',
  'interrupted',
]);
export type AgentSessionState = z.infer<typeof AgentSessionStateSchema>;
export const SESSION_TRANSITIONS: Readonly<
  Record<AgentSessionState, readonly AgentSessionState[]>
> = freezeTransitions<AgentSessionState>({
  created: ['ready', 'cancelled', 'failed'],
  ready: ['running', 'suspended', 'completed', 'cancelled', 'failed'],
  running: ['ready', 'waiting', 'suspended', 'completed', 'failed', 'cancelled', 'interrupted'],
  waiting: ['ready', 'suspended', 'completed', 'failed', 'cancelled', 'interrupted'],
  suspended: ['ready', 'completed', 'failed', 'cancelled'],
  interrupted: ['ready', 'failed', 'cancelled'],
  completed: [],
  failed: [],
  cancelled: [],
});

export const AgentTurnStateSchema = z.enum([
  'queued',
  'running',
  'waiting_for_approval',
  'completed',
  'failed',
  'cancelled',
  'interrupted',
]);
export type AgentTurnState = z.infer<typeof AgentTurnStateSchema>;
export const TURN_TRANSITIONS: Readonly<Record<AgentTurnState, readonly AgentTurnState[]>> =
  freezeTransitions<AgentTurnState>({
    queued: ['running', 'failed', 'cancelled'],
    running: ['waiting_for_approval', 'completed', 'failed', 'cancelled', 'interrupted'],
    waiting_for_approval: ['running', 'failed', 'cancelled', 'interrupted'],
    // Uncertain side effects must be reconciled before resolving an interrupted turn.
    interrupted: ['completed', 'failed', 'cancelled'],
    completed: [],
    failed: [],
    cancelled: [],
  });

function transition<State extends string>(
  matrix: Readonly<Record<State, readonly State[]>>,
  from: State,
  to: State,
  label: string,
): State {
  if (!matrix[from].includes(to)) throw new Error(`Illegal ${label} transition: ${from} -> ${to}`);
  return to;
}
export const TaskStateSchema = z.enum([
  'queued',
  'assigned',
  'acknowledged',
  'in_progress',
  'awaiting_review',
  'revision_requested',
  'blocked',
  'completed',
  'failed',
  'cancelled',
]);
export type TaskState = z.infer<typeof TaskStateSchema>;
export const TASK_TRANSITIONS = freezeTransitions<TaskState>({
  queued: ['assigned', 'failed', 'cancelled'],
  assigned: ['acknowledged', 'in_progress', 'awaiting_review', 'blocked', 'failed', 'cancelled'],
  acknowledged: ['in_progress', 'awaiting_review', 'blocked', 'failed', 'cancelled'],
  in_progress: ['awaiting_review', 'blocked', 'failed', 'cancelled'],
  awaiting_review: ['revision_requested', 'completed', 'blocked', 'failed', 'cancelled'],
  revision_requested: [
    'acknowledged',
    'in_progress',
    'awaiting_review',
    'blocked',
    'failed',
    'cancelled',
  ],
  blocked: [
    'assigned',
    'acknowledged',
    'in_progress',
    'awaiting_review',
    'revision_requested',
    'failed',
    'cancelled',
  ],
  completed: [],
  failed: [],
  cancelled: [],
});
export function transitionTaskState(from: TaskState, to: TaskState): TaskState {
  return transition(TASK_TRANSITIONS, from, to, 'task');
}
export function transitionRunState(from: RunState, to: RunState): RunState {
  return transition(RUN_TRANSITIONS, from, to, 'run');
}
export function transitionAgentSessionState(
  from: AgentSessionState,
  to: AgentSessionState,
): AgentSessionState {
  return transition(SESSION_TRANSITIONS, from, to, 'agent session');
}
export function transitionAgentTurnState(from: AgentTurnState, to: AgentTurnState): AgentTurnState {
  return transition(TURN_TRANSITIONS, from, to, 'agent turn');
}
