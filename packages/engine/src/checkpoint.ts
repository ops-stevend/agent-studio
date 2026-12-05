import { checkJsonBounds, type JsonObject, type JsonValue } from '@swarm-studio/domain';

export interface PendingInput {
  id: string;
  nodeId: string;
  portId: string;
  correlationId: string;
  taskId?: string | null;
  value: JsonValue;
  trigger: boolean;
  required: boolean;
  createdAtMs: number;
}
export interface NodeExecution {
  nodeId: string;
  sessionId: string | null;
  activations: number;
  completed: boolean;
  skipped: boolean;
  waiting: boolean;
}
export interface EngineDiagnostic {
  code: string;
  message: string;
  nodeId?: string;
  portIds?: string[];
  correlationId?: string;
}
export interface EngineCheckpoint {
  version: 1;
  inputs: PendingInput[];
  nodes: NodeExecution[];
  triggers: {
    nodeId: string;
    correlationId: string;
    taskId?: string | null;
    explicit?: boolean;
    messageIds: string[];
  }[];
  outputValues: { nodeId: string; portId: string; value: JsonValue }[];
  end: 'completed' | 'failed' | 'cancelled' | null;
  diagnostics: EngineDiagnostic[];
  receipts: string[];
  channelUsage: { channelId: string; timestamps: number[] }[];
  approvals: {
    id: string;
    nodeId: string;
    correlationId: string;
    inputs: JsonObject;
    deadline: number;
    fingerprint: string;
    kind?: 'communication' | 'agent_request';
    taskId?: string | null;
    operation?: JsonObject;
  }[];
}
export function checkpointJson(state: EngineCheckpoint): JsonObject {
  const value = JSON.parse(JSON.stringify(state)) as JsonObject;
  const issues = checkJsonBounds(value, 4_194_304);
  if (issues.length) throw new Error('Execution checkpoint resource limit exceeded');
  return value;
}
export function readCheckpoint(value: JsonObject): EngineCheckpoint {
  if (value.version !== 1 || !Array.isArray(value.inputs) || !Array.isArray(value.nodes))
    throw new Error('Unsupported execution checkpoint');
  return JSON.parse(JSON.stringify(value)) as EngineCheckpoint;
}
