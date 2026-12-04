import type { PublishedAgentDefinition } from './definitions.js';
import type { JsonObject, JsonValue, MessageType } from './common.js';
import type { MessageEnvelope } from './execution.js';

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
}
export interface RuntimeExecutor {
  id: string;
  kind: 'test_demo' | 'external';
  /** Safe means reexecution cannot repeat an uncertain external side effect. */
  replaySafety: 'safe' | 'uncertain';
  execute(input: RuntimeInvocation): Promise<RuntimeResult>;
}
