import { useStore } from 'zustand';
import type { PublishedAgentDefinition } from '@swarm-studio/domain';
import {
  communicationParticipants,
  selectCommunicationChannel,
  setDirectionalPermission,
} from '../communication.js';
import type { StudioStore } from '../store.js';
import '../communication.css';

export interface CommunicationViewProps {
  store: StudioStore;
  agents: PublishedAgentDefinition[];
  readOnly: boolean;
  onSelectChannel?: (id: string) => void;
}
export function CommunicationMatrix({
  store,
  agents,
  readOnly,
  onSelectChannel,
}: CommunicationViewProps) {
  const value = useStore(store, (state) => state.value);
  const participants = communicationParticipants(value, agents);
  return (
    <div className="studio-communication-matrix">
      <p className="agent-help">
        Rows send to columns. Unchecked permissions deny messages. Data connections grant no
        conversation permission.
      </p>
      {participants.length === 0 ? (
        <p>Add agent instances to configure communication.</p>
      ) : (
        <div className="studio-communication-table-scroll">
          <table>
            <caption>Directional communication permissions</caption>
            <thead>
              <tr>
                <th scope="col">Sender ↓ / Recipient →</th>
                {participants.map((recipient) => (
                  <th scope="col" key={recipient.id}>
                    {recipient.name}
                    <small>{recipient.id}</small>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {participants.map((sender) => (
                <tr key={sender.id}>
                  <th scope="row">
                    {sender.name}
                    <small>{sender.id}</small>
                  </th>
                  {participants.map((recipient) => {
                    const channel = value.communicationChannels.find(
                      (item) => item.senderId === sender.id && item.recipientId === recipient.id,
                    );
                    return (
                      <td key={recipient.id}>
                        <label>
                          <input
                            type="checkbox"
                            aria-label={`Allow ${sender.name} (${sender.id}) to send to ${recipient.name} (${recipient.id})`}
                            checked={channel?.enabled ?? false}
                            disabled={readOnly}
                            onChange={(event) =>
                              store
                                .getState()
                                .edit((current) =>
                                  setDirectionalPermission(
                                    current,
                                    sender.id,
                                    recipient.id,
                                    event.target.checked,
                                  ),
                                )
                            }
                          />
                          {channel?.enabled ? 'Allowed' : channel ? 'Disabled' : 'Denied'}
                        </label>
                        {channel && (
                          <button
                            className="agent-text-link"
                            onClick={() =>
                              selectCommunicationChannel(store, channel.id, onSelectChannel)
                            }
                          >
                            Configure{' '}
                            <span className="studio-sr">
                              {sender.name} to {recipient.name}
                            </span>
                          </button>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
