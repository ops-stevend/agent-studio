import { useState } from 'react';
import { useStore } from 'zustand';
import {
  CommunicationChannelSchema,
  MessageTypeSchema,
  checkJsonBounds,
  type CommunicationChannel,
  type PublishedAgentDefinition,
} from '@swarm-studio/domain';
import { Button, ConfirmDialog } from '../../../components/ui/index.js';
import { CheckField, SelectField, TextField } from '../../agents/fields.js';
import { communicationParticipants } from '../communication.js';
import type { StudioStore } from '../store.js';
import '../communication.css';

function draftFor(channel: CommunicationChannel) {
  return {
    enabled: channel.enabled,
    allowedMessageTypes: channel.allowedMessageTypes,
    maxMessageBytes: String(channel.maxMessageBytes),
    maxMessages: channel.maxMessages === null ? '' : String(channel.maxMessages),
    rateCount: channel.rateLimit ? String(channel.rateLimit.count) : '',
    rateWindow: channel.rateLimit ? String(channel.rateLimit.windowMs) : '',
    approval: channel.approval,
    activatesRecipient: channel.activatesRecipient,
    payloadSchema:
      channel.payloadSchema === undefined ? '' : JSON.stringify(channel.payloadSchema, null, 2),
  };
}
interface CommunicationEditorProps {
  store: StudioStore;
  channel: CommunicationChannel;
  readOnly: boolean;
  agents?: PublishedAgentDefinition[];
}
export function CommunicationEditor(props: CommunicationEditorProps) {
  return <ChannelPolicyForm key={JSON.stringify(props.channel)} {...props} />;
}
function ChannelPolicyForm({
  store,
  channel,
  readOnly,
  agents = [],
}: {
  store: StudioStore;
  channel: CommunicationChannel;
  readOnly: boolean;
  agents?: PublishedAgentDefinition[];
}) {
  const value = useStore(store, (state) => state.value);
  const [draft, setDraft] = useState(() => draftFor(channel));
  const [error, setError] = useState('');
  const [remove, setRemove] = useState(false);
  const participants = communicationParticipants(value, agents);
  const name = (id: string) => participants.find((item) => item.id === id)?.name ?? id;
  function apply() {
    try {
      const payloadSchema: unknown = draft.payloadSchema.trim()
        ? JSON.parse(draft.payloadSchema)
        : undefined;
      if (payloadSchema !== undefined && checkJsonBounds(payloadSchema, 131072).length)
        throw new Error('Payload schema exceeds JSON size or nesting limits.');
      const parsed = CommunicationChannelSchema.safeParse({
        id: channel.id,
        senderId: channel.senderId,
        recipientId: channel.recipientId,
        enabled: draft.enabled,
        allowedMessageTypes: draft.allowedMessageTypes,
        maxMessageBytes: Number(draft.maxMessageBytes),
        maxMessages: draft.maxMessages.trim() ? Number(draft.maxMessages) : null,
        rateLimit:
          draft.rateCount.trim() || draft.rateWindow.trim()
            ? { count: Number(draft.rateCount), windowMs: Number(draft.rateWindow) }
            : null,
        approval: draft.approval,
        activatesRecipient: draft.activatesRecipient,
        ...(payloadSchema === undefined ? {} : { payloadSchema }),
      });
      if (!parsed.success)
        throw new Error(
          'Select at least one message type, use positive whole-number limits, and provide a valid optional JSON Schema. Both rate fields are required together.',
        );
      store.getState().edit((current) => ({
        ...current,
        communicationChannels: current.communicationChannels.map((item) =>
          item.id === channel.id ? parsed.data : item,
        ),
      }));
      setError('');
    } catch (cause) {
      setError(
        `${cause instanceof SyntaxError ? 'Enter valid payload schema JSON.' : cause instanceof Error ? cause.message : 'Invalid channel configuration.'} Changes have not been applied.`,
      );
    }
  }
  return (
    <div className="studio-inspector-content">
      <p className="eyebrow">Conversation permission</p>
      <h3>
        {name(channel.senderId)} → {name(channel.recipientId)}
      </h3>
      <code className="studio-id">{channel.id}</code>
      <p className="agent-help">
        This direction permits only the selected message types. Disabling denies messages while
        preserving the policy. Data delivery is configured separately. Received content cannot
        modify policy.
      </p>
      <p className="agent-help">
        Choose Apply communication policy to add these edits to the graph. Unapplied edits are not
        saved.
      </p>
      <fieldset disabled={readOnly} className="studio-inspector-fields">
        <CheckField
          label="Channel enabled"
          checked={draft.enabled}
          onChange={(enabled) => setDraft({ ...draft, enabled })}
        />
        <fieldset className="studio-message-types">
          <legend>Allowed message types</legend>
          {MessageTypeSchema.options.map((type) => (
            <CheckField
              key={type}
              label={type.replaceAll('_', ' ')}
              checked={draft.allowedMessageTypes.includes(type)}
              onChange={(checked) =>
                setDraft({
                  ...draft,
                  allowedMessageTypes: checked
                    ? [...draft.allowedMessageTypes, type]
                    : draft.allowedMessageTypes.filter((item) => item !== type),
                })
              }
            />
          ))}
        </fieldset>
        <TextField
          label="Maximum message size (bytes)"
          value={draft.maxMessageBytes}
          onChange={(maxMessageBytes) => setDraft({ ...draft, maxMessageBytes })}
        />
        <TextField
          label="Maximum message count (optional)"
          value={draft.maxMessages}
          onChange={(maxMessages) => setDraft({ ...draft, maxMessages })}
        />
        <TextField
          label="Rate limit count (optional)"
          value={draft.rateCount}
          onChange={(rateCount) => setDraft({ ...draft, rateCount })}
        />
        <TextField
          label="Rate limit window (milliseconds)"
          value={draft.rateWindow}
          onChange={(rateWindow) => setDraft({ ...draft, rateWindow })}
        />
        <SelectField
          label="Message approval requirement"
          value={draft.approval}
          options={['always', 'policy', 'never']}
          onChange={(approval) =>
            setDraft({ ...draft, approval: approval as CommunicationChannel['approval'] })
          }
        />
        <CheckField
          label="Received message activates recipient"
          checked={draft.activatesRecipient}
          onChange={(activatesRecipient) => setDraft({ ...draft, activatesRecipient })}
        />
        <TextField
          label="Payload schema (optional JSON Schema)"
          multiline
          value={draft.payloadSchema}
          onChange={(payloadSchema) => setDraft({ ...draft, payloadSchema })}
        />
        <p className="agent-help">
          Leave both rate fields empty for no channel rate limit, or schema empty for no extra
          payload constraint. Swarm execution budgets still apply.
        </p>
        {error && (
          <p role="alert" className="ui-field-error">
            {error}
          </p>
        )}
        <Button onClick={apply}>Apply communication policy</Button>
        <Button variant="danger" onClick={() => setRemove(true)}>
          Remove communication channel
        </Button>
      </fieldset>
      <ConfirmDialog
        open={remove}
        onOpenChange={setRemove}
        title="Remove communication channel?"
        description="This deletes the saved policy and denies this direction. Disable the channel instead to preserve its restrictions."
        confirmLabel="Remove channel and deny messages"
        destructive
        onConfirm={() => {
          store.getState().edit((current) => ({
            ...current,
            communicationChannels: current.communicationChannels.filter(
              (item) => item.id !== channel.id,
            ),
          }));
          store.getState().select([]);
        }}
      />
    </div>
  );
}
