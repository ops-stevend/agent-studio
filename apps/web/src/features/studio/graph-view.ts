import type { SwarmDefinition } from '@swarm-studio/domain';
import type { SwarmDiagnostic } from '@swarm-studio/shared/swarm-api';
import { conversationHandles } from './graph.js';
export type GraphMode = 'data' | 'communication' | 'combined';
export type GraphConnection = {
  source: string;
  target: string;
  sourceHandle?: string | null;
  targetHandle?: string | null;
};
export const isCommunicationConnection = (edge: GraphConnection) =>
  edge.sourceHandle === conversationHandles.output ||
  edge.targetHandle === conversationHandles.input;
export function communicationConnectionProblem(
  value: SwarmDefinition,
  edge: GraphConnection,
): string | null {
  if (
    edge.sourceHandle !== conversationHandles.output ||
    edge.targetHandle !== conversationHandles.input
  )
    return 'Connect a conversation output to a conversation input.';
  if (
    !value.agentNodes.some((node) => node.id === edge.source) ||
    !value.agentNodes.some((node) => node.id === edge.target)
  )
    return 'Only agent instances can have conversation permissions.';
  if (
    value.communicationChannels.some(
      (channel) =>
        channel.senderId === edge.source && channel.recipientId === edge.target && channel.enabled,
    )
  )
    return 'This directional conversation permission already exists.';
  return null;
}
export function diagnosticSelection(
  value: SwarmDefinition,
  issue: SwarmDiagnostic,
): { nodes: string[]; edge: string | null } {
  const ids = new Set([...value.agentNodes, ...value.controlNodes].map((node) => node.id));
  const edgeId = issue.channelId ?? issue.connectionId ?? issue.connectionIds?.[0] ?? null;
  const data = value.dataConnections.find((edge) => edge.id === edgeId);
  const channel = value.communicationChannels.find((edge) => edge.id === edgeId);
  const bindingNodes = issue.bindingId
    ? [
        ...value.inputs
          .filter((binding) => binding.port.id === issue.bindingId)
          .flatMap((binding) => binding.targets.map((target) => target.nodeId)),
        ...value.outputs
          .filter((binding) => binding.port.id === issue.bindingId)
          .map((binding) => binding.source.nodeId),
      ]
    : [];
  const nodes = [
    ...new Set([
      ...(issue.nodeId ? [issue.nodeId] : []),
      ...(issue.nodeIds ?? []),
      ...bindingNodes,
      ...(data ? [data.source.nodeId, data.target.nodeId] : []),
      ...(channel ? [channel.senderId, channel.recipientId] : []),
    ]),
  ].filter((id) => ids.has(id));
  return { nodes, edge: data?.id ?? channel?.id ?? null };
}
