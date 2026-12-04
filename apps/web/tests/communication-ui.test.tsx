// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CommunicationChannelSchema } from '@swarm-studio/domain';
import { emptySwarm } from '../src/features/studio/graph.js';
import { createStudioStore } from '../src/features/studio/store.js';
import {
  makeCommunicationChannel,
  setDirectionalPermission,
} from '../src/features/studio/communication.js';
import { CommunicationMatrix } from '../src/features/studio/components/CommunicationMatrix.js';
import { AgentCommunicationInspector } from '../src/features/studio/components/AgentCommunicationInspector.js';
import { CommunicationEditor } from '../src/features/studio/components/CommunicationEditor.js';

afterEach(cleanup);
function fixture() {
  const value = emptySwarm();
  value.agentNodes = ['a', 'b'].map((id) => ({
    kind: 'agent',
    id,
    definition: { definitionId: `agent-${id}`, versionId: 'v1' },
    overrides: { name: id.toUpperCase(), inputDefaults: {} },
  }));
  return value;
}
describe('directional communication UI', () => {
  it('defaults to deny, grants only one direction and preserves restrictions when disabling and re-enabling', () => {
    const value = fixture();
    expect(setDirectionalPermission(value, 'a', 'b', false)).toBe(value);
    const created = makeCommunicationChannel(value, 'a', 'b');
    expect(created.allowedMessageTypes).toEqual(['conversation']);
    expect(created.maxMessageBytes).toBe(65536);
    expect(() => makeCommunicationChannel(value, 'control', 'a')).toThrow('agent instances');
    const granted = setDirectionalPermission(value, 'a', 'b', true);
    granted.communicationChannels[0] = CommunicationChannelSchema.parse({
      ...granted.communicationChannels[0],
      maxMessages: 4,
      approval: 'always',
      allowedMessageTypes: ['review_feedback'],
    });
    const disabled = setDirectionalPermission(granted, 'a', 'b', false);
    expect(disabled.communicationChannels[0]!.enabled).toBe(false);
    expect(setDirectionalPermission(disabled, 'a', 'b', true).communicationChannels[0]).toEqual(
      granted.communicationChannels[0],
    );
    expect(granted.communicationChannels).toHaveLength(1);
    expect(granted.dataConnections).toHaveLength(0);
  });
  it('keeps matrix and incoming/outgoing controls on the same undoable store policy', async () => {
    const user = userEvent.setup();
    const store = createStudioStore(fixture(), 0);
    render(
      <>
        <CommunicationMatrix store={store} agents={[]} readOnly={false} />
        <AgentCommunicationInspector store={store} agents={[]} instanceId="b" readOnly={false} />
      </>,
    );
    const grant = screen.getByRole('checkbox', { name: 'Allow A (a) to send to B (b)' });
    expect(grant).not.toBeChecked();
    await user.click(grant);
    expect(screen.getByRole('checkbox', { name: 'Receive from A (a)' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Send to A (a)' })).not.toBeChecked();
    expect(
      screen.getByRole('checkbox', { name: 'Allow B (b) to send to A (a)' }),
    ).not.toBeChecked();
    await user.click(screen.getByRole('button', { name: 'Configure incoming A' }));
    expect(store.getState().selectedEdge).toBe(store.getState().value.communicationChannels[0]!.id);
    await user.click(screen.getByRole('checkbox', { name: 'Receive from A (a)' }));
    expect(grant).not.toBeChecked();
    expect(store.getState().value.communicationChannels).toHaveLength(1);
    expect(store.getState().past).toHaveLength(2);
  });
  it('preserves invalid buffers and applies all validated channel fields together', async () => {
    const user = userEvent.setup();
    const value = setDirectionalPermission(fixture(), 'a', 'b', true);
    const store = createStudioStore(value, 0);
    render(
      <CommunicationEditor
        store={store}
        channel={value.communicationChannels[0]!}
        readOnly={false}
      />,
    );
    const schema = screen.getByLabelText('Payload schema (optional JSON Schema)');
    await user.click(schema);
    await user.paste('{');
    await user.click(screen.getByRole('button', { name: 'Apply communication policy' }));
    expect(schema).toHaveValue('{');
    expect(screen.getByRole('alert')).toHaveTextContent('not been applied');
    expect(store.getState().past).toHaveLength(0);
    await user.clear(schema);
    await user.paste('{"type":"object","required":["result"]}');
    for (const [label, text] of [
      ['Maximum message size (bytes)', '2048'],
      ['Maximum message count (optional)', '8'],
      ['Rate limit count (optional)', '2'],
      ['Rate limit window (milliseconds)', '1000'],
    ]) {
      await user.clear(screen.getByLabelText(label!));
      await user.type(screen.getByLabelText(label!), text!);
    }
    await user.click(screen.getByRole('checkbox', { name: 'review feedback' }));
    await user.click(screen.getByRole('checkbox', { name: 'conversation' }));
    await user.selectOptions(screen.getByLabelText('Message approval requirement'), 'always');
    await user.click(
      screen.getByRole('checkbox', { name: 'Received message activates recipient' }),
    );
    await user.click(screen.getByRole('checkbox', { name: 'Channel enabled' }));
    await user.click(screen.getByRole('button', { name: 'Apply communication policy' }));
    expect(store.getState().value.communicationChannels[0]).toMatchObject({
      enabled: false,
      allowedMessageTypes: ['review_feedback'],
      maxMessageBytes: 2048,
      maxMessages: 8,
      rateLimit: { count: 2, windowMs: 1000 },
      approval: 'always',
      activatesRecipient: true,
      payloadSchema: { type: 'object', required: ['result'] },
    });
    expect(store.getState().past).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'Remove communication channel' }));
    expect(store.getState().value.communicationChannels).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'Remove channel and deny messages' }));
    expect(store.getState().value.communicationChannels).toHaveLength(0);
  });
  it('prevents editing published/read-only permissions', () => {
    const store = createStudioStore(fixture(), 0);
    render(<CommunicationMatrix store={store} agents={[]} readOnly />);
    expect(screen.getByRole('checkbox', { name: 'Allow A (a) to send to B (b)' })).toBeDisabled();
  });
});
