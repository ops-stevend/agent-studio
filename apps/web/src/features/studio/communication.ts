import {
  CommunicationChannelSchema,
  type CommunicationChannel,
  type PublishedAgentDefinition,
  type SwarmDefinition,
} from '@swarm-studio/domain';
import type { StudioStore } from './store.js';

export function communicationParticipants(
  value: SwarmDefinition,
  agents: PublishedAgentDefinition[],
) {
  return value.agentNodes.map((node) => ({
    id: node.id,
    name:
      node.overrides.name ??
      agents.find(
        (agent) =>
          agent.id === node.definition.definitionId &&
          agent.versionId === node.definition.versionId,
      )?.name ??
      node.id,
  }));
}
export function makeCommunicationChannel(
  value: SwarmDefinition,
  senderId: string,
  recipientId: string,
): CommunicationChannel {
  if (![senderId, recipientId].every((id) => value.agentNodes.some((node) => node.id === id)))
    throw new Error('Communication endpoints must reference agent instances.');
  const existing = value.communicationChannels.find(
    (channel) => channel.senderId === senderId && channel.recipientId === recipientId,
  );
  return (
    existing ??
    CommunicationChannelSchema.parse({
      id: crypto.randomUUID(),
      senderId,
      recipientId,
      allowedMessageTypes: ['conversation'],
    })
  );
}
export function setDirectionalPermission(
  value: SwarmDefinition,
  senderId: string,
  recipientId: string,
  enabled: boolean,
): SwarmDefinition {
  const existing = value.communicationChannels.find(
    (channel) => channel.senderId === senderId && channel.recipientId === recipientId,
  );
  if (!existing && !enabled) return value;
  const channel = { ...makeCommunicationChannel(value, senderId, recipientId), enabled };
  return {
    ...value,
    communicationChannels: existing
      ? value.communicationChannels.map((item) => (item.id === existing.id ? channel : item))
      : [...value.communicationChannels, channel],
  };
}
export function selectCommunicationChannel(
  store: StudioStore,
  id: string,
  onSelectChannel?: (id: string) => void,
) {
  store.getState().select([], id);
  onSelectChannel?.(id);
}
