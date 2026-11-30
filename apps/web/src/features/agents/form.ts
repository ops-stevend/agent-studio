import {
  DraftAgentDefinitionSchema,
  type AgentDefinition,
  type PortDefinition,
} from '@swarm-studio/domain';
export type DraftAgent = Extract<AgentDefinition, { state: 'draft' }>;
export function emptyAgent(): DraftAgent {
  const now = new Date().toISOString();
  const base = DraftAgentDefinitionSchema.parse({
    id: crypto.randomUUID(),
    name: 'Untitled',
    systemInstructions: 'Instructions',
    runtime: { runtimeId: 'custom' },
    state: 'draft',
    metadata: { createdAt: now, updatedAt: now },
  });
  return { ...base, name: '', systemInstructions: '' };
}
export function newPort(direction: 'input' | 'output', existing: PortDefinition[]): PortDefinition {
  let index = 1;
  while (existing.some((port) => port.name === `${direction}_${index}`)) index++;
  return {
    id: crypto.randomUUID(),
    name: `${direction}_${index}`,
    description: '',
    direction,
    schema: { type: 'string' },
    required: true,
    cardinality: 'one',
    sensitivity: 'internal',
  };
}
export function movePort(ports: PortDefinition[], index: number, offset: number): PortDefinition[] {
  const next = [...ports];
  const target = index + offset;
  if (target < 0 || target >= next.length) return next;
  [next[index], next[target]] = [next[target]!, next[index]!];
  return next;
}
