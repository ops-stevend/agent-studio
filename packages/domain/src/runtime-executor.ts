import type { PublishedAgentDefinition } from './definitions.js';
import type { JsonObject, JsonValue, MessageType } from './common.js';
import type { MessageEnvelope, Task } from './execution.js';
import type { OrchestrationAction } from './orchestration-actions.js';

/** Minimal execution boundary for SWARM-009; adapters are expanded in SWARM-011. */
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
}
export interface ProposedRuntimeMessage {
  recipientNodeId: string;
  type: MessageType;
  payload: JsonValue;
}
export interface RuntimeResult {
  outputs: JsonObject;
  messages?: ProposedRuntimeMessage[];
  completion: 'completed' | 'waiting_for_input';
  actions?: OrchestrationAction[];
}
export interface RuntimeExecutor {
  id: string;
  kind: 'test_demo' | 'external';
  /** Safe means reexecution cannot repeat an uncertain external side effect. */
  replaySafety: 'safe' | 'uncertain';
  execute(input: RuntimeInvocation): Promise<RuntimeResult>;
}
