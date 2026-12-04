import { z } from 'zod';
import {
  SwarmDefinitionSchema,
  DraftSwarmDefinitionSchema,
  PublishedSwarmDefinitionSchema,
  PublishedAgentDefinitionSchema,
  IdSchema,
  UtcTimestampSchema,
  checkJsonBounds,
  validatePayload,
  mappedSchemaCompatibility,
  analyzeDataCycles,
  type PublishedAgentDefinition,
  type PortDefinition,
} from '@swarm-studio/domain';
import { agentSchemaDiagnostics, type AgentCatalog } from './agent-api.js';
import { validateSwarmReadiness } from './swarm-validation.js';

const RevisionSchema = z.number().int().nonnegative();
export const SwarmResourceSchema = z.strictObject({
  value: SwarmDefinitionSchema,
  revision: RevisionSchema,
  archivedAt: UtcTimestampSchema.nullable(),
});
export const SwarmListResponseSchema = z.strictObject({
  items: z.array(SwarmResourceSchema),
  nextCursor: z.string().nullable(),
});
export const SwarmVersionsResponseSchema = z.strictObject({
  items: z.array(PublishedSwarmDefinitionSchema),
  nextCursor: z.string().nullable(),
});
export const SwarmDiagnosticSchema = z.strictObject({
  severity: z.enum(['error', 'warning']),
  code: z.string(),
  path: z.string(),
  message: z.string(),
  nodeId: IdSchema.optional(),
  connectionId: IdSchema.optional(),
  channelId: IdSchema.optional(),
  portId: IdSchema.optional(),
  bindingId: IdSchema.optional(),
  nodeIds: z.array(IdSchema).optional(),
  connectionIds: z.array(IdSchema).optional(),
});
export const SwarmValidationResponseSchema = z.strictObject({
  valid: z.boolean(),
  diagnostics: z.array(SwarmDiagnosticSchema),
});
const referenceKey = (id: string, versionId: string): string => JSON.stringify([id, versionId]);
export const SwarmEditorResponseSchema = z
  .strictObject({
    resource: SwarmResourceSchema,
    agents: z.array(PublishedAgentDefinitionSchema),
    diagnostics: z.array(SwarmDiagnosticSchema),
  })
  .superRefine((editor, ctx) => {
    const required = new Set(
      editor.resource.value.agentNodes.map((node) =>
        referenceKey(node.definition.definitionId, node.definition.versionId),
      ),
    );
    const seen = new Set<string>();
    editor.agents.forEach((agent, index) => {
      const key = referenceKey(agent.id, agent.versionId);
      if (!required.has(key) || seen.has(key))
        ctx.addIssue({
          code: 'custom',
          path: ['agents', index],
          message: 'Editor agents must contain unique exact referenced published versions',
        });
      seen.add(key);
    });
  });
export const CreateSwarmRequestSchema = z.strictObject({ value: DraftSwarmDefinitionSchema });
export const UpdateSwarmRequestSchema = z.strictObject({
  value: DraftSwarmDefinitionSchema,
  expectedRevision: RevisionSchema,
});
export const SwarmRevisionRequestSchema = z.strictObject({ expectedRevision: RevisionSchema });
export const SwarmDraftFromVersionRequestSchema = z.strictObject({
  versionId: IdSchema,
  expectedRevision: RevisionSchema,
});
export const SwarmImportRequestSchema = z.strictObject({ serialized: z.string().max(4_194_304) });
export const ValidateSwarmRequestSchema = z.strictObject({ value: z.unknown() });
export type SwarmResource = z.infer<typeof SwarmResourceSchema>;
export type SwarmListResponse = z.infer<typeof SwarmListResponseSchema>;
export type SwarmVersionsResponse = z.infer<typeof SwarmVersionsResponseSchema>;
export type SwarmEditorResponse = z.infer<typeof SwarmEditorResponseSchema>;
export type SwarmDiagnostic = z.infer<typeof SwarmDiagnosticSchema>;
export type SwarmValidationResponse = z.infer<typeof SwarmValidationResponseSchema>;

/** Sanitize arbitrary messages and retain actionable, known structural invariants. */
export function swarmSchemaDiagnostics(error: z.ZodError, swarm?: unknown): SwarmDiagnostic[] {
  const diagnostics = agentSchemaDiagnostics(error).map((diagnostic, index) => {
    const original = error.issues[index]!;
    if (original.code !== 'custom') return { ...diagnostic, code: 'swarm.invalid' };
    for (const label of [
      'node identifier',
      'connection identifier',
      'directional data connection',
      'directional communication channel',
      'route output',
    ]) {
      if (original.message.startsWith(`Duplicate ${label}:`))
        return { ...diagnostic, code: 'swarm.duplicate', message: `Duplicate ${label}` };
    }
    return { ...diagnostic, code: 'swarm.invalid' };
  });
  if (!swarm || typeof swarm !== 'object') return diagnostics;
  const raw = swarm as Record<string, unknown>;
  return diagnostics.map((diagnostic, index) => {
    const [field, offset] = error.issues[index]!.path;
    if (typeof field !== 'string' || typeof offset !== 'number') return diagnostic;
    let values = raw[field];
    if (field === 'nodes')
      values = [
        ...(Array.isArray(raw.agentNodes) ? raw.agentNodes : []),
        ...(Array.isArray(raw.controlNodes) ? raw.controlNodes : []),
      ];
    if (field === 'connections')
      values = [
        ...(Array.isArray(raw.dataConnections) ? raw.dataConnections : []),
        ...(Array.isArray(raw.communicationChannels) ? raw.communicationChannels : []),
      ];
    const entity: unknown = Array.isArray(values) ? values[offset] : undefined;
    if (!entity || typeof entity !== 'object') return diagnostic;
    if (
      (field === 'inputs' || field === 'outputs') &&
      'port' in entity &&
      entity.port &&
      typeof entity.port === 'object' &&
      'id' in entity.port
    ) {
      const bindingId = IdSchema.safeParse(entity.port.id);
      if (bindingId.success) return { ...diagnostic, bindingId: bindingId.data };
    }
    const id = IdSchema.safeParse('id' in entity ? entity.id : undefined);
    if (!id.success) return diagnostic;
    if (field === 'agentNodes' || field === 'controlNodes' || field === 'nodes')
      return { ...diagnostic, nodeId: id.data };
    if (field === 'communicationChannels')
      return { ...diagnostic, channelId: id.data, connectionId: id.data };
    if (field === 'dataConnections' || field === 'connections')
      return { ...diagnostic, connectionId: id.data };
    return diagnostic;
  });
}

/** Definition validation; runtime execution readiness is checked separately before runs. */
export function validateSwarmDesign(
  swarm: unknown,
  agents: readonly unknown[],
  options: { catalog?: AgentCatalog } = {},
): SwarmDiagnostic[] {
  const bounds = checkJsonBounds({ swarm, agents }, 4_194_304);
  if (bounds.length) return bounds;
  const parsed = SwarmDefinitionSchema.safeParse(swarm);
  if (!parsed.success) return swarmSchemaDiagnostics(parsed.error, swarm);
  const value = parsed.data;
  const diagnostics: SwarmDiagnostic[] = [];
  const add = (
    code: string,
    path: string,
    message: string,
    context: Pick<
      SwarmDiagnostic,
      'nodeId' | 'connectionId' | 'channelId' | 'portId' | 'bindingId'
    > = {},
    severity: 'error' | 'warning' = 'error',
  ) => diagnostics.push({ severity, code, path, message, ...context });
  const byReference = new Map<string, PublishedAgentDefinition>();
  agents.forEach((raw, index) => {
    const agent = PublishedAgentDefinitionSchema.safeParse(raw);
    if (!agent.success) {
      add('agent.invalid', `/agents/${index}`, 'Expected a valid published agent definition');
      return;
    }
    const key = referenceKey(agent.data.id, agent.data.versionId);
    if (byReference.has(key))
      add('agent.duplicate_version', `/agents/${index}`, 'Duplicate resolved agent version');
    else byReference.set(key, agent.data);
  });
  const ports = new Map<string, { inputs: PortDefinition[]; outputs: PortDefinition[] }>();
  const nodeIds = new Set([...value.agentNodes, ...value.controlNodes].map((node) => node.id));
  value.agentNodes.forEach((node, index) => {
    const base = `/agentNodes/${index}`;
    const agent = byReference.get(
      referenceKey(node.definition.definitionId, node.definition.versionId),
    );
    if (!agent) {
      add(
        'agent.unresolved_version',
        `${base}/definition`,
        'Exact published agent version is unavailable',
        { nodeId: node.id },
      );
      return;
    }
    ports.set(node.id, { inputs: agent.inputPorts, outputs: agent.outputPorts });
    for (const [portId, payload] of Object.entries(node.overrides.inputDefaults)) {
      const port = agent.inputPorts.find((entry) => entry.id === portId);
      if (!port || validatePayload(port.schema, payload).length)
        add(
          'override.input_default',
          `${base}/overrides/inputDefaults`,
          'Input override must reference an input port and match its schema',
          { nodeId: node.id },
        );
    }
    for (const [key, override] of Object.entries(node.overrides.limits ?? {})) {
      const original = agent.limits[key as keyof typeof agent.limits];
      if (key === 'costAccounting') {
        if (original === 'required' && override !== 'required')
          add(
            'override.cost_accounting',
            `${base}/overrides/limits/costAccounting`,
            'Required cost accounting cannot be weakened',
            { nodeId: node.id },
          );
      } else if (
        typeof original === 'number' &&
        (typeof override !== 'number' || override > original)
      ) {
        add(
          'override.limit',
          `${base}/overrides/limits/${key}`,
          'Instance limits may only reduce the published agent limits',
          { nodeId: node.id },
        );
      }
    }
  });
  value.controlNodes.forEach((node) => {
    ports.set(node.id, { inputs: node.inputPorts, outputs: node.outputPorts });
  });
  const endpoint = (
    address: { nodeId: string; portId: string },
    direction: 'inputs' | 'outputs',
    path: string,
    connectionId?: string,
    bindingId?: string,
  ) => {
    const context = {
      nodeId: address.nodeId,
      portId: address.portId,
      ...(connectionId ? { connectionId } : {}),
      ...(bindingId ? { bindingId } : {}),
    };
    if (!nodeIds.has(address.nodeId))
      add('connection.node_missing', path, 'Endpoint node does not exist', context);
    else {
      const nodePorts = ports.get(address.nodeId);
      // An unresolved version already has a precise diagnostic; no guessed port metadata.
      if (nodePorts && !nodePorts[direction].some((port) => port.id === address.portId))
        add(
          'connection.port_missing',
          path,
          `Endpoint must reference an ${direction === 'inputs' ? 'input' : 'output'} port`,
          context,
        );
    }
  };
  value.dataConnections.forEach((connection, index) => {
    endpoint(connection.source, 'outputs', `/dataConnections/${index}/source`, connection.id);
    endpoint(connection.target, 'inputs', `/dataConnections/${index}/target`, connection.id);
    if (!connection.enabled) return;
    const source = ports
      .get(connection.source.nodeId)
      ?.outputs.find((port) => port.id === connection.source.portId);
    const target = ports
      .get(connection.target.nodeId)
      ?.inputs.find((port) => port.id === connection.target.portId);
    if (!source || !target) return;
    const compatibility = mappedSchemaCompatibility(
      source.schema,
      target.schema,
      connection.mapping,
    );
    const context = { connectionId: connection.id };
    const path = `/dataConnections/${index}/validationMode`;
    if (compatibility.status === 'incompatible')
      add(
        'connection.incompatible',
        path,
        'Mapped output schema is incompatible with the target input schema',
        context,
      );
    else if (compatibility.status === 'unknown') {
      const allowed =
        connection.validationMode === 'dynamic' || connection.mapping.kind !== 'identity';
      add(
        allowed ? 'connection.dynamic_validation' : 'connection.validation_required',
        path,
        allowed
          ? 'Compatibility is undetermined; every delivered payload must be validated against the target schema at runtime'
          : 'Compatibility is undetermined; choose dynamic validation or an explicit mapping',
        context,
        allowed ? 'warning' : 'error',
      );
    }
  });
  value.communicationChannels.forEach((channel, index) => {
    for (const field of ['senderId', 'recipientId'] as const)
      if (!value.agentNodes.some((node) => node.id === channel[field]))
        add(
          'communication.node_missing',
          `/communicationChannels/${index}/${field}`,
          'Communication endpoint must reference an agent instance',
          { nodeId: channel[field], connectionId: channel.id, channelId: channel.id },
        );
  });
  value.inputs.forEach((binding, index) =>
    binding.targets.forEach((target, targetIndex) =>
      endpoint(
        target,
        'inputs',
        `/inputs/${index}/targets/${targetIndex}`,
        undefined,
        binding.port.id,
      ),
    ),
  );
  value.outputs.forEach((binding, index) =>
    endpoint(binding.source, 'outputs', `/outputs/${index}/source`, undefined, binding.port.id),
  );
  for (const id of Object.keys(value.canvas.nodes))
    if (!nodeIds.has(id))
      add('layout.node_missing', '/canvas/nodes', 'Layout entry must reference an existing node', {
        nodeId: id,
      });
  for (const id of nodeIds)
    if (!Object.hasOwn(value.canvas.nodes, id))
      add(
        'layout.position_missing',
        '/canvas/nodes',
        'Node has no saved layout position',
        { nodeId: id },
        'warning',
      );
  const cycles = analyzeDataCycles(value);
  if (cycles.components.length && value.executionPolicy.completion === 'all_terminal')
    add(
      'cycle.bounded',
      '/executionPolicy',
      'Feedback cycles have finite activation/time bounds; bounds do not prove successful completion',
      {},
      'warning',
    );
  const reachable = (starts: string[], destinations: Set<string>): boolean => {
    const seen = new Set<string>();
    const pending = [...starts];
    while (pending.length) {
      const next = pending.pop()!;
      if (destinations.has(next)) return true;
      if (seen.has(next)) continue;
      seen.add(next);
      for (const edge of value.dataConnections)
        if (edge.enabled && edge.source.nodeId === next && !seen.has(edge.target.nodeId))
          pending.push(edge.target.nodeId);
    }
    return false;
  };
  if (value.executionPolicy.completion === 'end_node') {
    const ends = new Set(
      value.controlNodes.filter((node) => node.kind === 'end').map((node) => node.id),
    );
    if (!ends.size)
      add(
        'completion.end_missing',
        '/executionPolicy/completion',
        'End-node completion requires an End control',
      );
    else {
      const otherNodes = [...nodeIds].filter((id) => !ends.has(id));
      if (otherNodes.length && !reachable(otherNodes, ends))
        add(
          'completion.end_unreachable',
          '/executionPolicy/completion',
          'End-node completion requires an enabled data path to an End control',
        );
      for (const component of cycles.components)
        if (!reachable(component, ends))
          add(
            'cycle.end_unreachable',
            '/executionPolicy/completion',
            'Feedback component has no enabled data path to an End control',
            { nodeId: component[0]! },
          );
    }
  }
  if (value.executionPolicy.completion === 'outputs_ready') {
    const outputs = new Set(value.outputs.map((binding) => binding.source.nodeId));
    if (!outputs.size)
      add(
        'completion.outputs_missing',
        '/executionPolicy/completion',
        'Output completion requires at least one exposed output',
      );
    else
      for (const component of cycles.components)
        if (!reachable(component, outputs))
          add(
            'cycle.output_unreachable',
            '/executionPolicy/completion',
            'Feedback component has no enabled data path to an exposed output',
            { nodeId: component[0]! },
          );
  }
  diagnostics.push(...validateSwarmReadiness(value, byReference, options.catalog));
  return diagnostics;
}
