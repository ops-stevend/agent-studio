import { useStore } from 'zustand';
import {
  communicationParticipants,
  selectCommunicationChannel,
  setDirectionalPermission,
} from '../communication.js';
import type { CommunicationViewProps } from './CommunicationMatrix.js';
import '../communication.css';

export function AgentCommunicationInspector({
  store,
  agents,
  readOnly,
  instanceId,
  onSelectChannel,
}: CommunicationViewProps & { instanceId: string }) {
  const value = useStore(store, (state) => state.value);
  const participants = communicationParticipants(value, agents);
  return (
    <section className="studio-agent-communication" aria-label="Agent communication permissions">
      <h4>Communication permissions</h4>
      <p className="agent-help">
        Every direction is denied until explicitly enabled. Received messages cannot change these
        permissions.
      </p>
      {(['incoming', 'outgoing'] as const).map((direction) => (
        <div key={direction}>
          <h4>{direction === 'incoming' ? 'Incoming messages' : 'Outgoing messages'}</h4>
          <ul>
            {participants.map((other) => {
              const senderId = direction === 'incoming' ? other.id : instanceId;
              const recipientId = direction === 'incoming' ? instanceId : other.id;
              const channel = value.communicationChannels.find(
                (item) => item.senderId === senderId && item.recipientId === recipientId,
              );
              return (
                <li key={other.id}>
                  <label>
                    <input
                      type="checkbox"
                      checked={channel?.enabled ?? false}
                      disabled={readOnly}
                      aria-label={`${direction === 'incoming' ? 'Receive from' : 'Send to'} ${other.name} (${other.id})`}
                      onChange={(event) =>
                        store
                          .getState()
                          .edit((current) =>
                            setDirectionalPermission(
                              current,
                              senderId,
                              recipientId,
                              event.target.checked,
                            ),
                          )
                      }
                    />
                    {other.name} {other.id === instanceId ? '(self)' : ''}
                    <span>{channel?.enabled ? 'Allowed' : channel ? 'Disabled' : 'Denied'}</span>
                  </label>
                  {channel && (
                    <button
                      className="agent-text-link"
                      onClick={() => selectCommunicationChannel(store, channel.id, onSelectChannel)}
                    >
                      Configure{' '}
                      <span className="studio-sr">
                        {direction} {other.name}
                      </span>
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </section>
  );
}
