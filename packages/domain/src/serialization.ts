import { z } from 'zod';

import { JsonValueSchema } from './common.js';
import {
  AgentDefinitionSchema,
  PublishedAgentDefinitionSchema,
  PublishedSwarmDefinitionSchema,
  SwarmDefinitionSchema,
  type PublishedAgentDefinition,
  type PublishedSwarmDefinition,
} from './definitions.js';
import {
  AgentSessionSchema,
  AgentTurnSchema,
  ApprovalRequestSchema,
  ArtifactSchema,
  ExecutionEventSchema,
  MessageEnvelopeSchema,
  SwarmRunSchema,
  TaskSchema,
  ToolInvocationSchema,
  UsageRecordSchema,
} from './execution.js';
import { checkJsonBounds, validatePayload } from './schema-contracts.js';

export const EntitySchemas = {
  agent_definition: AgentDefinitionSchema,
  swarm_definition: SwarmDefinitionSchema,
  swarm_run: SwarmRunSchema,
  agent_session: AgentSessionSchema,
  agent_turn: AgentTurnSchema,
  task: TaskSchema,
  message: MessageEnvelopeSchema,
  artifact: ArtifactSchema,
  approval: ApprovalRequestSchema,
  tool_invocation: ToolInvocationSchema,
  execution_event: ExecutionEventSchema,
  usage_record: UsageRecordSchema,
} as const;
export type EntityKind = keyof typeof EntitySchemas;
export type EntityByKind = { [K in EntityKind]: z.infer<(typeof EntitySchemas)[K]> };
export type DeepReadonly<T> = T extends readonly (infer V)[]
  ? readonly DeepReadonly<V>[]
  : T extends object
    ? { readonly [K in keyof T]: DeepReadonly<T[K]> }
    : T;

export function deepFreeze<T>(value: T): DeepReadonly<T> {
  if (value !== null && typeof value === 'object') {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value as DeepReadonly<T>;
}

export function parseEntity<K extends EntityKind>(kind: K, value: unknown): EntityByKind[K] {
  const issues = checkJsonBounds(value, 4_194_304);
  if (issues.length) throw new Error(issues.map((issue) => issue.message).join('; '));
  const parsed = EntitySchemas[kind].parse(value) as EntityByKind[K];
  const expandedIssues = checkJsonBounds(parsed, 4_194_304);
  if (expandedIssues.length)
    throw new Error(expandedIssues.map((issue) => issue.message).join('; '));
  return parsed;
}

const EnvelopeSchema = z.strictObject({
  format: z.literal('swarm-studio'),
  formatVersion: z.literal(1),
  kind: z.enum(Object.keys(EntitySchemas) as [EntityKind, ...EntityKind[]]),
  value: JsonValueSchema,
});

export function serializeEntity<K extends EntityKind>(kind: K, value: unknown): string {
  const envelope = {
    format: 'swarm-studio',
    formatVersion: 1,
    kind,
    value: parseEntity(kind, value),
  };
  const issues = checkJsonBounds(envelope, 4_194_304);
  if (issues.length) throw new Error(issues.map((issue) => issue.message).join('; '));
  return JSON.stringify(envelope);
}

export function deserializeEntity<K extends EntityKind>(kind: K, text: string): EntityByKind[K] {
  if (text.length > 4_194_304) throw new Error('Serialized entity exceeds size limit');
  const value: unknown = JSON.parse(text);
  const issues = checkJsonBounds(value, 4_194_304);
  if (issues.length) throw new Error(issues.map((issue) => issue.message).join('; '));
  const envelope = EnvelopeSchema.parse(value);
  if (envelope.kind !== kind) throw new Error(`Expected entity kind ${kind}`);
  return parseEntity(kind, envelope.value);
}

export interface PublishedRunSnapshot {
  swarm: PublishedSwarmDefinition;
  agents: PublishedAgentDefinition[];
}

/** Parse fresh copies and freeze every nested value; editing sources cannot alter a run. */
export function createRunSnapshot(
  swarm: unknown,
  agents: readonly unknown[],
): DeepReadonly<PublishedRunSnapshot> {
  const issues = checkJsonBounds({ swarm, agents }, 4_194_304);
  if (issues.length) throw new Error(issues.map((issue) => issue.message).join('; '));
  const parsedSwarm = PublishedSwarmDefinitionSchema.parse(parseEntity('swarm_definition', swarm));
  const parsedAgents = agents.map((agent) =>
    PublishedAgentDefinitionSchema.parse(parseEntity('agent_definition', agent)),
  );
  const byReference = new Map(
    parsedAgents.map((agent) => [JSON.stringify([agent.id, agent.versionId]), agent]),
  );
  if (byReference.size !== parsedAgents.length)
    throw new Error('Duplicate published agent version in snapshot');
  const used = new Set<string>();
  for (const node of parsedSwarm.agentNodes) {
    const reference = JSON.stringify([node.definition.definitionId, node.definition.versionId]);
    const agent = byReference.get(reference);
    if (!agent) throw new Error(`Missing published agent version for node ${node.id}`);
    used.add(reference);
    for (const [portId, value] of Object.entries(node.overrides.inputDefaults)) {
      const port = agent.inputPorts.find((port) => port.id === portId);
      if (!port || validatePayload(port.schema, value).length)
        throw new Error(`Invalid input default for node ${node.id}, port ${portId}`);
    }
    for (const [key, value] of Object.entries(node.overrides.limits ?? {})) {
      const original = agent.limits[key as keyof typeof agent.limits];
      if (key === 'costAccounting') {
        if (original === 'required' && value !== 'required')
          throw new Error(`Cannot weaken cost accounting for node ${node.id}`);
      } else if (typeof original === 'number' && (typeof value !== 'number' || value > original)) {
        throw new Error(`Cannot increase execution limit ${key} for node ${node.id}`);
      }
    }
  }
  if (used.size !== byReference.size) throw new Error('Snapshot contains unrelated agent versions');
  const snapshot = { swarm: parsedSwarm, agents: parsedAgents };
  const expandedIssues = checkJsonBounds(snapshot, 4_194_304);
  if (expandedIssues.length)
    throw new Error(expandedIssues.map((issue) => issue.message).join('; '));
  return deepFreeze(snapshot);
}

export function serializeRunSnapshot(snapshot: DeepReadonly<PublishedRunSnapshot>): string {
  const validated = createRunSnapshot(snapshot.swarm, snapshot.agents);
  const envelope = { format: 'swarm-studio-run-snapshot', formatVersion: 1, ...validated };
  const issues = checkJsonBounds(envelope, 4_194_304);
  if (issues.length) throw new Error(issues.map((issue) => issue.message).join('; '));
  return JSON.stringify(envelope);
}

export function deserializeRunSnapshot(text: string): DeepReadonly<PublishedRunSnapshot> {
  if (text.length > 4_194_304) throw new Error('Serialized snapshot exceeds size limit');
  const input: unknown = JSON.parse(text);
  const issues = checkJsonBounds(input, 4_194_304);
  if (issues.length) throw new Error(issues.map((issue) => issue.message).join('; '));
  const envelope = z
    .strictObject({
      format: z.literal('swarm-studio-run-snapshot'),
      formatVersion: z.literal(1),
      swarm: z.unknown(),
      agents: z.array(z.unknown()),
    })
    .parse(input);
  return createRunSnapshot(envelope.swarm, envelope.agents);
}
