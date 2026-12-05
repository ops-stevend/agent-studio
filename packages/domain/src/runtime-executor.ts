import type { PublishedAgentDefinition } from './definitions.js';
import type { ExecutionLimits, JsonObject, JsonValue, MessageType } from './common.js';
import type { MessageEnvelope, Task } from './execution.js';
import type { OrchestrationAction } from './orchestration-actions.js';
import type {
  RuntimeAllowedTool,
  RuntimeCommunicationDestination,
  RuntimeManagedSession,
  RuntimeResultMetadata,
  RuntimeWorkspaceContext,
} from './runtime-contracts.js';

/** Immutable and authorized invocation context assembled by the execution engine. */
export interface RuntimeInvocation {
  runId: string;
  sessionId: string;
  turnId: string;
  correlationId: string;
  agent: PublishedAgentDefinition;
  inputs: JsonObject;
  messages: MessageEnvelope[];
  attempt: number;
  turnIndex: number;
  signal: AbortSignal;
  currentTask: Readonly<Task> | null;
  inbox: { message: MessageEnvelope; taskId: string | null }[];
  limits: Readonly<ExecutionLimits>;
  allowedTools: readonly RuntimeAllowedTool[];
  destinations: readonly RuntimeCommunicationDestination[];
  workspace: Readonly<RuntimeWorkspaceContext> | null;
  managedSession: Readonly<RuntimeManagedSession>;
}
export interface ProposedRuntimeMessage {
  recipientNodeId: string;
  type: MessageType;
  payload: JsonValue;
}
export interface RuntimeResult extends RuntimeResultMetadata {
  outputs: JsonObject;
  messages?: ProposedRuntimeMessage[] | undefined;
  completion: 'completed' | 'waiting_for_input';
  actions?: OrchestrationAction[] | undefined;
}
/** Legacy minimal boundary for explicit test helpers, never production registration. */
export interface RuntimeExecutor {
  id: string;
  kind: 'test_demo' | 'external';
  /** Safe means reexecution cannot repeat an uncertain external side effect. */
  replaySafety: 'safe' | 'uncertain';
  execute(input: RuntimeInvocation): Promise<RuntimeResult>;
}

export type MinimalRuntimeExecutor = RuntimeExecutor;
