import {
  mappedSchemaCompatibility,
  validatePayload,
  type PublishedAgentDefinition,
  type SwarmDefinition,
  type PortDefinition,
} from '@swarm-studio/domain';
import { validateAgentConfiguration, type AgentCatalog } from './agent-api.js';
import type { SwarmDiagnostic } from './swarm-api.js';

const key = (id: string, version: string) => JSON.stringify([id, version]);
const addressKey = (node: string, port: string) => JSON.stringify([node, port]);

/** Checks definition readiness without claiming that provider executors exist. */
export function validateSwarmReadiness(
  swarm: SwarmDefinition,
  agents: ReadonlyMap<string, PublishedAgentDefinition>,
  catalog?: AgentCatalog,
): SwarmDiagnostic[] {
  const diagnostics: SwarmDiagnostic[] = [];
  const add = (
    code: string,
    path: string,
    message: string,
    context: Partial<SwarmDiagnostic> = {},
    severity: 'error' | 'warning' = 'error',
  ) => diagnostics.push({ code, path, message, severity, ...context });
  const ports = new Map<string, { inputs: PortDefinition[]; outputs: PortDefinition[] }>();
  const definitions = new Map<string, PublishedAgentDefinition>();
  swarm.agentNodes.forEach((node, index) => {
    const agent = agents.get(key(node.definition.definitionId, node.definition.versionId));
    if (!agent) return;
    definitions.set(node.id, agent);
    ports.set(node.id, { inputs: agent.inputPorts, outputs: agent.outputPorts });
    if (!catalog) return;
    const hardReferences = new Set([
      'runtime.unregistered',
      'runtime.credential_reference',
      'runtime.workspace_reference',
      'tool.unregistered',
    ]);
    for (const diagnostic of validateAgentConfiguration(agent, catalog))
      add(
        diagnostic.code,
        `/agentNodes/${index}/definition${diagnostic.path}`,
        diagnostic.message,
        { nodeId: node.id },
        hardReferences.has(diagnostic.code) ? 'error' : diagnostic.severity,
      );
    const descriptor = catalog.runtimes.find((runtime) => runtime.id === agent.runtime.runtimeId);
    if (descriptor && !descriptor.executionAvailable)
      add(
        'runtime.execution_unavailable',
        `/agentNodes/${index}/definition/runtime`,
        'Configuration metadata is valid; runtime execution is unavailable',
        { nodeId: node.id },
        'warning',
      );
    agent.tools.forEach((grant, grantIndex) => {
      const tool = catalog.tools.find(
        (entry) => entry.id === grant.toolId && entry.version === grant.version,
      );
      if (tool && !tool.executionAvailable)
        add(
          'tool.execution_unavailable',
          `/agentNodes/${index}/definition/tools/${grantIndex}`,
          'Tool metadata is registered; tool execution is unavailable',
          { nodeId: node.id },
          'warning',
        );
    });
  });
  swarm.controlNodes.forEach((node, index) => {
    ports.set(node.id, { inputs: node.inputPorts, outputs: node.outputPorts });
    if (node.kind !== 'swarm_input' && node.inputPorts.length === 0)
      add(
        'control.inputs_missing',
        `/controlNodes/${index}/inputPorts`,
        'This control requires at least one input port',
        { nodeId: node.id },
      );
    if (node.kind !== 'swarm_output' && node.kind !== 'end' && node.outputPorts.length === 0)
      add(
        'control.outputs_missing',
        `/controlNodes/${index}/outputPorts`,
        'This control requires at least one output port',
        { nodeId: node.id },
      );
    if (node.kind === 'transform')
      for (const input of node.inputPorts)
        for (const output of node.outputPorts) {
          const compatibility = mappedSchemaCompatibility(
            input.schema,
            output.schema,
            node.mapping,
          );
          if (compatibility.status !== 'compatible')
            add(
              compatibility.status === 'incompatible'
                ? 'control.mapping_incompatible'
                : 'control.mapping_dynamic',
              `/controlNodes/${index}/mapping`,
              compatibility.status === 'incompatible'
                ? 'Transform mapping is incompatible with its output contract'
                : 'Transform compatibility is undetermined; validate each produced payload at runtime',
              { nodeId: node.id, portId: output.id },
              compatibility.status === 'incompatible' ? 'error' : 'warning',
            );
        }
  });
  const incoming = new Map<string, string[]>();
  const publicInputs = new Set<string>();
  const defaultInputs = new Set<string>();
  for (const [nodeId, nodePorts] of ports) {
    const instance = swarm.agentNodes.find((node) => node.id === nodeId);
    for (const port of nodePorts.inputs) {
      const overrides = instance?.overrides.inputDefaults;
      const hasOverride = overrides !== undefined && Object.hasOwn(overrides, port.id);
      const hasDefault = hasOverride || Object.hasOwn(port, 'default');
      const value = hasOverride ? overrides[port.id] : port.default;
      if (hasDefault && validatePayload(port.schema, value).length === 0)
        defaultInputs.add(addressKey(nodeId, port.id));
    }
  }
  swarm.inputs.forEach((binding, index) => {
    binding.targets.forEach((target, targetIndex) => {
      const port = ports.get(target.nodeId)?.inputs.find((input) => input.id === target.portId);
      if (!port) return;
      const result = mappedSchemaCompatibility(binding.port.schema, port.schema, {
        kind: 'identity',
      });
      if (result.status === 'incompatible')
        add(
          'binding.input_incompatible',
          `/inputs/${index}/targets/${targetIndex}`,
          'Exposed input is incompatible with the target input contract',
          { nodeId: target.nodeId, portId: target.portId, bindingId: binding.port.id },
        );
      else {
        publicInputs.add(addressKey(target.nodeId, target.portId));
        if (result.status === 'unknown')
          add(
            'binding.input_dynamic',
            `/inputs/${index}/targets/${targetIndex}`,
            'Exposed input compatibility is undetermined; validate each supplied payload against the target contract',
            { nodeId: target.nodeId, portId: target.portId, bindingId: binding.port.id },
            'warning',
          );
      }
    });
  });
  swarm.outputs.forEach((binding, index) => {
    const port = ports
      .get(binding.source.nodeId)
      ?.outputs.find((output) => output.id === binding.source.portId);
    if (!port) return;
    const result = mappedSchemaCompatibility(port.schema, binding.port.schema, {
      kind: 'identity',
    });
    if (result.status !== 'compatible')
      add(
        result.status === 'incompatible' ? 'binding.output_incompatible' : 'binding.output_dynamic',
        `/outputs/${index}/source`,
        result.status === 'incompatible'
          ? 'Source output is incompatible with the exposed output contract'
          : 'Exposed output compatibility is undetermined; validate each produced payload against the exposed contract',
        {
          nodeId: binding.source.nodeId,
          portId: binding.source.portId,
          bindingId: binding.port.id,
        },
        result.status === 'incompatible' ? 'error' : 'warning',
      );
  });
  const arcs: { source: string; target: string; id: string }[] = [];
  for (const edge of swarm.dataConnections) {
    if (!edge.enabled) continue;
    const source = ports
      .get(edge.source.nodeId)
      ?.outputs.find((port) => port.id === edge.source.portId);
    const target = ports
      .get(edge.target.nodeId)
      ?.inputs.find((port) => port.id === edge.target.portId);
    if (!source || !target) continue;
    const result = mappedSchemaCompatibility(source.schema, target.schema, edge.mapping);
    if (
      result.status === 'incompatible' ||
      (result.status === 'unknown' &&
        edge.validationMode !== 'dynamic' &&
        edge.mapping.kind === 'identity')
    )
      continue;
    const address = addressKey(edge.target.nodeId, edge.target.portId);
    incoming.set(address, [...(incoming.get(address) ?? []), edge.source.nodeId]);
    if (edge.activation !== 'none')
      arcs.push({ source: edge.source.nodeId, target: edge.target.nodeId, id: edge.id });
  }
  for (const channel of swarm.communicationChannels)
    if (
      channel.enabled &&
      channel.activatesRecipient &&
      definitions.has(channel.senderId) &&
      definitions.has(channel.recipientId)
    )
      arcs.push({ source: channel.senderId, target: channel.recipientId, id: channel.id });
  for (const [nodeId, nodePorts] of ports) {
    for (const port of nodePorts.inputs) {
      const address = addressKey(nodeId, port.id);
      if (
        port.required &&
        !defaultInputs.has(address) &&
        !publicInputs.has(address) &&
        !incoming.has(address)
      )
        add(
          'input.unresolved',
          '/inputs',
          'Required input needs a valid default, public input binding, or enabled data connection',
          { nodeId, portId: port.id },
        );
    }
  }
  const ready = new Set<string>();
  const inputsReady = (nodeId: string) =>
    ports
      .get(nodeId)!
      .inputs.filter((port) => port.required)
      .every((port) => {
        const address = addressKey(nodeId, port.id);
        return (
          defaultInputs.has(address) ||
          publicInputs.has(address) ||
          incoming.get(address)?.some((source) => ready.has(source))
        );
      });
  // Publicly supplied inputs/defaults are external seeds. Incoming-only cycles cannot seed themselves.
  for (const [nodeId, nodePorts] of ports) {
    const definition = definitions.get(nodeId);
    const mode = definition?.activation.mode;
    const externalInputs = nodePorts.inputs.some(
      (port) =>
        defaultInputs.has(addressKey(nodeId, port.id)) ||
        publicInputs.has(addressKey(nodeId, port.id)),
    );
    const inputControl = swarm.controlNodes.some(
      (node) => node.id === nodeId && node.kind === 'swarm_input',
    );
    if (
      inputsReady(nodeId) &&
      (inputControl ||
        mode === 'manual' ||
        (mode !== 'message' &&
          (externalInputs ||
            (definition &&
              mode === 'required_inputs' &&
              nodePorts.inputs.every((port) => !port.required)))))
    )
      ready.add(nodeId);
  }
  let changed = true;
  while (changed) {
    changed = false;
    for (const arc of arcs)
      if (ready.has(arc.source) && !ready.has(arc.target) && inputsReady(arc.target)) {
        ready.add(arc.target);
        changed = true;
      }
  }
  if (ports.size === 0)
    add('entry.empty', '/agentNodes', 'A swarm requires at least one configured agent or control');
  else if (ready.size === 0)
    add(
      'entry.missing',
      '/inputs',
      'No node can start; supply required inputs or configure a valid input-free entry',
      { nodeIds: [...ports.keys()] },
    );
  if (swarm.executionPolicy.completion === 'end_node') {
    for (const node of swarm.controlNodes.filter((control) => control.kind === 'end'))
      if (!ready.has(node.id))
        add(
          'completion.end_inactive',
          '/executionPolicy/completion',
          'End control cannot activate from configured entry inputs and activation permissions',
          { nodeId: node.id, nodeIds: [node.id] },
        );
  }
  if (swarm.executionPolicy.completion === 'outputs_ready') {
    swarm.outputs.forEach((binding, index) => {
      if (ports.has(binding.source.nodeId) && !ready.has(binding.source.nodeId))
        add(
          'completion.output_inactive',
          `/outputs/${index}/source`,
          'Exposed output source cannot activate from configured entry inputs and activation permissions',
          {
            nodeId: binding.source.nodeId,
            portId: binding.source.portId,
            bindingId: binding.port.id,
          },
        );
    });
  }
  // Strongly connected activation components include both typed delivery and conversation activation.
  const forward = new Map([...ports.keys()].map((id) => [id, [] as string[]]));
  const reverse = new Map([...ports.keys()].map((id) => [id, [] as string[]]));
  for (const arc of arcs) {
    forward.get(arc.source)?.push(arc.target);
    reverse.get(arc.target)?.push(arc.source);
  }
  const visited = new Set<string>();
  const order: string[] = [];
  for (const id of ports.keys()) {
    const pending: { id: string; expanded: boolean }[] = [{ id, expanded: false }];
    while (pending.length) {
      const current = pending.pop()!;
      if (current.expanded) {
        order.push(current.id);
        continue;
      }
      if (visited.has(current.id)) continue;
      visited.add(current.id);
      pending.push({ id: current.id, expanded: true });
      for (const next of forward.get(current.id) ?? [])
        if (!visited.has(next)) pending.push({ id: next, expanded: false });
    }
  }
  visited.clear();
  for (const nodeId of order.reverse()) {
    if (visited.has(nodeId)) continue;
    const component: string[] = [];
    const pending = [nodeId];
    while (pending.length) {
      const id = pending.pop()!;
      if (visited.has(id)) continue;
      visited.add(id);
      component.push(id);
      for (const previous of reverse.get(id) ?? [])
        if (!visited.has(previous)) pending.push(previous);
    }
    const cyclic =
      component.length > 1 || arcs.some((arc) => arc.source === nodeId && arc.target === nodeId);
    if (!cyclic) continue;
    const connections = arcs
      .filter((arc) => component.includes(arc.source) && component.includes(arc.target))
      .map((arc) => arc.id);
    if (!component.some((id) => ready.has(id)))
      add(
        'entry.feedback_unseeded',
        '/executionPolicy',
        'Feedback needs an external input or valid default seed before it can activate',
        { nodeId, nodeIds: component, connectionIds: connections },
      );
    else if (
      connections.some((id) => swarm.communicationChannels.some((channel) => channel.id === id))
    )
      add(
        'communication.feedback_bounded',
        '/executionPolicy',
        'Communication feedback is bounded by run message, activation, and duration limits; limits do not prove successful completion',
        { nodeId, nodeIds: component, connectionIds: connections },
        'warning',
      );
  }
  return diagnostics;
}
