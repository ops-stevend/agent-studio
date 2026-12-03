import {
  DraftSwarmDefinitionSchema,
  serializeEntity,
  type SwarmDefinition,
  type AgentInstance,
  type ControlNode,
  type PublishedAgentDefinition,
} from '@swarm-studio/domain';
export type DraftSwarm = Extract<SwarmDefinition, { state: 'draft' }>;
export type GraphClipboard = Pick<
  SwarmDefinition,
  'agentNodes' | 'controlNodes' | 'dataConnections' | 'communicationChannels' | 'canvas'
>;
export function emptySwarm(): DraftSwarm {
  const now = new Date().toISOString();
  return DraftSwarmDefinitionSchema.parse({
    id: crypto.randomUUID(),
    name: 'Untitled swarm',
    state: 'draft',
    metadata: { createdAt: now, updatedAt: now },
  });
}
export function addAgent(
  value: SwarmDefinition,
  agent: PublishedAgentDefinition,
  position: { x: number; y: number },
): SwarmDefinition {
  const node: AgentInstance = {
    kind: 'agent',
    id: crypto.randomUUID(),
    definition: { definitionId: agent.id, versionId: agent.versionId },
    overrides: { inputDefaults: {} },
  };
  return {
    ...value,
    agentNodes: [...value.agentNodes, node],
    canvas: { ...value.canvas, nodes: { ...value.canvas.nodes, [node.id]: position } },
  };
}
export function addControl(
  value: SwarmDefinition,
  kind: ControlNode['kind'],
  position: { x: number; y: number },
): SwarmDefinition {
  const input = {
    id: crypto.randomUUID(),
    name: 'input',
    description: '',
    direction: 'input' as const,
    schema: {},
    required: true,
    cardinality: 'one' as const,
    sensitivity: 'internal' as const,
  };
  const output = {
    ...input,
    id: crypto.randomUUID(),
    name: 'output',
    direction: 'output' as const,
  };
  const base = {
    id: crypto.randomUUID(),
    name: kind.replaceAll('_', ' '),
    inputPorts: kind === 'swarm_input' ? [] : [input],
    outputPorts: kind === 'end' || kind === 'swarm_output' ? [] : [output],
  };
  const node: ControlNode =
    kind === 'router'
      ? {
          ...base,
          kind,
          routes: [{ outputPortId: output.id, condition: { op: 'exists', path: '' } }],
        }
      : kind === 'join'
        ? { ...base, kind, correlation: 'same_correlation', timeoutMs: 60000, onTimeout: 'fail' }
        : kind === 'transform'
          ? { ...base, kind, mapping: { kind: 'identity' } }
          : kind === 'human_approval'
            ? {
                ...base,
                kind,
                prompt: 'Review this operation before continuing.',
                timeoutMs: 300000,
                onTimeout: 'reject',
              }
            : kind === 'end'
              ? { ...base, kind, outcome: 'completed' }
              : { ...base, kind };
  return {
    ...value,
    controlNodes: [...value.controlNodes, node],
    canvas: { ...value.canvas, nodes: { ...value.canvas.nodes, [node.id]: position } },
  };
}
export function removeNodes(value: SwarmDefinition, ids: string[]): SwarmDefinition {
  const selected = new Set(ids);
  return {
    ...value,
    agentNodes: value.agentNodes.filter((node) => !selected.has(node.id)),
    controlNodes: value.controlNodes.filter((node) => !selected.has(node.id)),
    dataConnections: value.dataConnections.filter(
      (edge) => !selected.has(edge.source.nodeId) && !selected.has(edge.target.nodeId),
    ),
    communicationChannels: value.communicationChannels.filter(
      (edge) => !selected.has(edge.senderId) && !selected.has(edge.recipientId),
    ),
    inputs: value.inputs
      .map((binding) => ({
        ...binding,
        targets: binding.targets.filter((target) => !selected.has(target.nodeId)),
      }))
      .filter((binding) => binding.targets.length > 0),
    outputs: value.outputs.filter((binding) => !selected.has(binding.source.nodeId)),
    canvas: {
      ...value.canvas,
      nodes: Object.fromEntries(
        Object.entries(value.canvas.nodes).filter(([id]) => !selected.has(id)),
      ),
    },
  };
}
export function copyNodes(value: SwarmDefinition, ids: string[]): GraphClipboard {
  const selected = new Set(ids);
  return structuredClone({
    agentNodes: value.agentNodes.filter((node) => selected.has(node.id)),
    controlNodes: value.controlNodes.filter((node) => selected.has(node.id)),
    dataConnections: value.dataConnections.filter(
      (edge) => selected.has(edge.source.nodeId) && selected.has(edge.target.nodeId),
    ),
    communicationChannels: value.communicationChannels.filter(
      (edge) => selected.has(edge.senderId) && selected.has(edge.recipientId),
    ),
    canvas: {
      nodes: Object.fromEntries(
        Object.entries(value.canvas.nodes).filter(([id]) => selected.has(id)),
      ),
    },
  });
}
export function pasteNodes(
  value: SwarmDefinition,
  clipboard: GraphClipboard,
  offset = 40,
): { value: SwarmDefinition; ids: string[] } {
  const mapping = new Map(
    [...clipboard.agentNodes, ...clipboard.controlNodes].map((node) => [
      node.id,
      crypto.randomUUID(),
    ]),
  );
  const id = (old: string) => mapping.get(old)!;
  return {
    ids: [...mapping.values()],
    value: {
      ...value,
      agentNodes: [
        ...value.agentNodes,
        ...clipboard.agentNodes.map((node) => ({ ...structuredClone(node), id: id(node.id) })),
      ],
      controlNodes: [
        ...value.controlNodes,
        ...clipboard.controlNodes.map((node) => ({ ...structuredClone(node), id: id(node.id) })),
      ],
      dataConnections: [
        ...value.dataConnections,
        ...clipboard.dataConnections.map((edge) => ({
          ...structuredClone(edge),
          id: crypto.randomUUID(),
          source: { ...edge.source, nodeId: id(edge.source.nodeId) },
          target: { ...edge.target, nodeId: id(edge.target.nodeId) },
        })),
      ],
      communicationChannels: [
        ...value.communicationChannels,
        ...clipboard.communicationChannels.map((edge) => ({
          ...structuredClone(edge),
          id: crypto.randomUUID(),
          senderId: id(edge.senderId),
          recipientId: id(edge.recipientId),
        })),
      ],
      canvas: {
        ...value.canvas,
        nodes: {
          ...value.canvas.nodes,
          ...Object.fromEntries(
            [...mapping].map(([old, next]) => {
              const position = clipboard.canvas.nodes[old] ?? { x: 0, y: 0 };
              return [next, { ...position, x: position.x + offset, y: position.y + offset }];
            }),
          ),
        },
      },
    },
  };
}
export function updateInstance(
  value: SwarmDefinition,
  id: string,
  overrides: AgentInstance['overrides'],
): SwarmDefinition {
  return {
    ...value,
    agentNodes: value.agentNodes.map((node) => (node.id === id ? { ...node, overrides } : node)),
  };
}
export function upgradeProblems(
  value: SwarmDefinition,
  node: AgentInstance,
  next: PublishedAgentDefinition,
): string[] {
  const issues: string[] = [];
  const inputIds = new Set(next.inputPorts.map((port) => port.id));
  const outputIds = new Set(next.outputPorts.map((port) => port.id));
  if (Object.keys(node.overrides.inputDefaults ?? {}).some((id) => !inputIds.has(id)))
    issues.push('Remove input defaults for ports absent from the selected version.');
  if (
    value.dataConnections.some(
      (edge) =>
        (edge.source.nodeId === node.id && !outputIds.has(edge.source.portId)) ||
        (edge.target.nodeId === node.id && !inputIds.has(edge.target.portId)),
    )
  )
    issues.push(
      'The selected version removes connected ports. Remove affected connections before upgrading.',
    );
  if (
    value.inputs.some((binding) =>
      binding.targets.some((target) => target.nodeId === node.id && !inputIds.has(target.portId)),
    ) ||
    value.outputs.some(
      (binding) => binding.source.nodeId === node.id && !outputIds.has(binding.source.portId),
    )
  )
    issues.push(
      'The selected version removes exposed ports. Update swarm bindings before upgrading.',
    );
  return issues;
}

export function serializeLocalSwarm(value: SwarmDefinition): string {
  return serializeEntity('swarm_definition', value);
}

// Slashes cannot occur in domain port IDs, so conversation handles cannot collide.
export const conversationHandles = {
  input: '/communication/in',
  output: '/communication/out',
} as const;

/** Keep toolbar additions visibly offset; explicit drop coordinates remain untouched. */
export function freeCascadePosition(
  value: SwarmDefinition,
  origin: { x: number; y: number },
): { x: number; y: number } {
  const occupied = [...value.agentNodes, ...value.controlNodes]
    .map((node) => value.canvas.nodes[node.id])
    .filter((position): position is { x: number; y: number } => Boolean(position));
  for (let step = 0; step <= occupied.length * 2; step++) {
    const candidate = { x: origin.x + step * 40, y: origin.y + step * 40 };
    if (
      !occupied.some(
        (position) =>
          Math.abs(position.x - candidate.x) < 30 && Math.abs(position.y - candidate.y) < 30,
      )
    )
      return candidate;
  }
  return {
    x: origin.x + (occupied.length * 2 + 1) * 40,
    y: origin.y + (occupied.length * 2 + 1) * 40,
  };
}
