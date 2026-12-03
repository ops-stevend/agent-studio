import {
  DataConnectionSchema,
  mappedSchemaCompatibility,
  type DataConnection,
  type Mapping,
  type PortDefinition,
  type PublishedAgentDefinition,
  type SwarmDefinition,
} from '@swarm-studio/domain';
export type ConnectionEndpoints = {
  source: string;
  target: string;
  sourceHandle: string | null;
  targetHandle: string | null;
};
export type ResolvedNodePorts = {
  id: string;
  name: string;
  inputs: PortDefinition[];
  outputs: PortDefinition[];
};
export function resolvedNodePorts(
  value: SwarmDefinition,
  agents: PublishedAgentDefinition[],
): ResolvedNodePorts[] {
  return [
    ...value.agentNodes.map((node) => {
      const agent = agents.find(
        (item) =>
          item.id === node.definition.definitionId && item.versionId === node.definition.versionId,
      );
      return {
        id: node.id,
        name: node.overrides.name ?? agent?.name ?? 'Unresolved agent',
        inputs: agent?.inputPorts ?? [],
        outputs: agent?.outputPorts ?? [],
      };
    }),
    ...value.controlNodes.map((node) => ({
      id: node.id,
      name: node.name,
      inputs: node.inputPorts,
      outputs: node.outputPorts,
    })),
  ];
}
export type ConnectionAssessment = {
  status: 'compatible' | 'incompatible' | 'unknown' | 'invalid';
  message: string;
  sourcePort?: PortDefinition;
  targetPort?: PortDefinition;
};
export function assessConnection(
  value: SwarmDefinition,
  agents: PublishedAgentDefinition[],
  endpoints: ConnectionEndpoints,
  mapping: Mapping = { kind: 'identity' },
  ignoreEdgeId?: string,
): ConnectionAssessment {
  const nodes = resolvedNodePorts(value, agents);
  const source = nodes.find((node) => node.id === endpoints.source);
  const target = nodes.find((node) => node.id === endpoints.target);
  const sourcePort = source?.outputs.find((port) => port.id === endpoints.sourceHandle);
  const targetPort = target?.inputs.find((port) => port.id === endpoints.targetHandle);
  if (!sourcePort || !targetPort)
    return {
      status: 'invalid',
      message:
        'Choose a resolved output port and a resolved input port. Conversation handles do not grant data connections.',
    };
  if (
    value.dataConnections.some(
      (edge) =>
        edge.id !== ignoreEdgeId &&
        edge.source.nodeId === endpoints.source &&
        edge.source.portId === endpoints.sourceHandle &&
        edge.target.nodeId === endpoints.target &&
        edge.target.portId === endpoints.targetHandle,
    )
  )
    return { status: 'invalid', message: 'A connection between these exact ports already exists.' };
  const result = mappedSchemaCompatibility(sourcePort.schema, targetPort.schema, mapping);
  return {
    status: result.status,
    sourcePort,
    targetPort,
    message:
      result.status === 'compatible'
        ? 'Supported schemas are compatible. Every delivered payload must still be validated.'
        : result.status === 'incompatible'
          ? 'The mapped output is known to be incompatible with the target input. Choose another mapping or target.'
          : 'Static compatibility is unknown. Choose an explicit mapping or accept dynamic payload validation.',
  };
}
export function canCreateConnection(
  assessment: ConnectionAssessment,
  mapping: Mapping,
  mode: 'static' | 'dynamic',
): boolean {
  return (
    assessment.status === 'compatible' ||
    (assessment.status === 'unknown' && (mapping.kind !== 'identity' || mode === 'dynamic'))
  );
}
export function makeDataConnection(
  endpoints: ConnectionEndpoints,
  mapping: Mapping = { kind: 'identity' },
  validationMode: 'static' | 'dynamic' = 'static',
): DataConnection {
  return DataConnectionSchema.parse({
    id: crypto.randomUUID(),
    source: { nodeId: endpoints.source, portId: endpoints.sourceHandle },
    target: { nodeId: endpoints.target, portId: endpoints.targetHandle },
    mapping,
    validationMode,
  });
}
export function connectionLabel(edge: DataConnection, feedback: boolean): string {
  return [
    edge.delivery === 'on_completion' ? 'On completion' : 'On output',
    edge.condition ? 'conditional' : undefined,
    edge.mapping.kind !== 'identity' ? 'mapped' : undefined,
    edge.validationMode === 'dynamic' ? 'dynamic validation' : undefined,
    feedback ? 'feedback' : undefined,
    !edge.enabled ? 'disabled' : undefined,
  ]
    .filter(Boolean)
    .join(' · ');
}

/** Separate labels sharing a node pair, using stable IDs rather than graph array order. */
export function connectionLabelOffsets(
  edges: readonly Pick<DataConnection, 'id' | 'source' | 'target'>[],
): Map<string, number> {
  const groups = new Map<string, (typeof edges)[number][]>();
  for (const edge of edges) {
    const pair = [edge.source.nodeId, edge.target.nodeId].sort();
    const key = JSON.stringify(pair);
    const group = groups.get(key) ?? [];
    group.push(edge);
    groups.set(key, group);
  }
  const offsets = new Map<string, number>();
  const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  for (const group of groups.values()) {
    group.sort(
      (a, b) =>
        compare(a.source.nodeId, b.source.nodeId) ||
        compare(a.target.nodeId, b.target.nodeId) ||
        compare(a.id, b.id),
    );
    group.forEach((edge, index) => offsets.set(edge.id, (index - (group.length - 1) / 2) * 24));
  }
  return offsets;
}
