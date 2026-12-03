import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  PublishedAgentDefinitionSchema,
  IdSchema,
  deserializeEntity,
  type SwarmDefinition,
} from '@swarm-studio/domain';
import {
  addAgent,
  addControl,
  copyNodes,
  emptySwarm,
  pasteNodes,
  removeNodes,
  updateInstance,
  upgradeProblems,
  serializeLocalSwarm,
  conversationHandles,
  freeCascadePosition,
} from '../src/features/studio/graph.js';
import { openDatabase, DefinitionRepository } from '../../../packages/database/src/index.js';
import { createStudioStore } from '../src/features/studio/store.js';
import { AutosaveQueue } from '../src/features/studio/autosave.js';
const agent = PublishedAgentDefinitionSchema.parse({
  id: 'plant-expert',
  name: 'Plant expert',
  systemInstructions: 'Study plants.',
  state: 'published',
  versionId: 'version-one',
  publishedAt: '2026-12-01T00:00:00.000Z',
  runtime: { runtimeId: 'custom' },
  metadata: { createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z' },
  inputPorts: [
    { id: 'question', name: 'Question', direction: 'input', schema: { type: 'string' } },
  ],
  outputPorts: [{ id: 'answer', name: 'Answer', direction: 'output', schema: { type: 'string' } }],
});
function connectedGraph(): SwarmDefinition {
  let value: SwarmDefinition = addAgent(emptySwarm(), agent, { x: 10, y: 20 });
  value = addAgent(value, agent, { x: 300, y: 20 });
  value = addControl(value, 'end', { x: 600, y: 20 });
  const a = value.agentNodes[0]!.id,
    b = value.agentNodes[1]!.id;
  return {
    ...value,
    dataConnections: [
      {
        id: 'data',
        validationMode: 'static',
        source: { nodeId: a, portId: 'answer' },
        target: { nodeId: b, portId: 'question' },
        enabled: true,
        delivery: 'on_output',
        activation: 'when_ready',
        mapping: { kind: 'identity' },
        correlation: 'preserve',
        queue: 'fifo',
        required: true,
      },
    ],
    communicationChannels: [
      {
        id: 'chat',
        senderId: a,
        recipientId: b,
        enabled: true,
        allowedMessageTypes: ['conversation'],
        maxMessageBytes: 1000,
        maxMessages: null,
        rateLimit: null,
        approval: 'always',
        activatesRecipient: false,
      },
    ],
  };
}
afterEach(() => vi.useRealTimers());
describe('studio graph editing', () => {
  it('creates independent instances pinned to immutable versions and applies overrides locally', () => {
    const value = connectedGraph();
    const a = value.agentNodes[0]!,
      b = value.agentNodes[1]!;
    expect(a.id).not.toBe(b.id);
    expect(a.definition).toEqual(b.definition);
    const next = updateInstance(value, a.id, {
      inputDefaults: { question: 'Why green?' },
      name: 'Leaf expert',
    });
    expect(next.agentNodes[0]!.overrides.name).toBe('Leaf expert');
    expect(next.agentNodes[1]!.overrides).toEqual({ inputDefaults: {} });
    expect(agent.name).toBe('Plant expert');
  });
  it('copies only internal data and communication edges, remaps IDs and keeps port/version references', () => {
    const value = connectedGraph();
    const ids = value.agentNodes.map((node) => node.id);
    expect(copyNodes(value, [ids[0]!]).dataConnections).toHaveLength(0);
    const clipboard = copyNodes(value, ids);
    const pasted = pasteNodes(value, clipboard);
    expect(pasted.value.agentNodes).toHaveLength(4);
    expect(pasted.value.dataConnections).toHaveLength(2);
    expect(pasted.value.communicationChannels).toHaveLength(2);
    expect(pasted.value.dataConnections[1]!.source).toEqual({
      nodeId: pasted.ids[0],
      portId: 'answer',
    });
    expect(pasted.value.communicationChannels[1]!.recipientId).toBe(pasted.ids[1]);
    expect(pasted.value.agentNodes[2]!.definition).toEqual(value.agentNodes[0]!.definition);
    expect(pasted.value.canvas.nodes[pasted.ids[0]!]!).toEqual({ x: 50, y: 60 });
    expect(pasted.value.dataConnections[1]!.id).not.toBe('data');
  });
  it('deletes incident edges, positions and exposed bindings without leaving dangling references', () => {
    const graph = connectedGraph();
    const id = graph.agentNodes[0]!.id;
    const port = agent.inputPorts[0]!;
    const value = {
      ...graph,
      inputs: [{ port, targets: [{ nodeId: id, portId: 'question' }] }],
      outputs: [{ port: agent.outputPorts[0]!, source: { nodeId: id, portId: 'answer' } }],
    };
    const removed = removeNodes(value, [id]);
    expect(removed.dataConnections).toHaveLength(0);
    expect(removed.communicationChannels).toHaveLength(0);
    expect(removed.inputs).toHaveLength(0);
    expect(removed.outputs).toHaveLength(0);
    expect(removed.canvas.nodes[id]).toBeUndefined();
  });
  it('groups a drag gesture as one undo transaction and clears redo after another edit', () => {
    const graph = connectedGraph();
    const store = createStudioStore(graph, 3);
    const id = graph.agentNodes[0]!.id;
    store.getState().beginGesture();
    for (let x = 0; x < 50; x++)
      store.getState().preview({
        ...graph,
        canvas: { ...graph.canvas, nodes: { ...graph.canvas.nodes, [id]: { x, y: 80 } } },
      });
    store.getState().endGesture();
    expect(store.getState().past).toHaveLength(1);
    expect(store.getState().generation).toBe(1);
    store.getState().undo();
    expect(store.getState().value).toEqual({ ...graph, revision: 3 });
    store.getState().redo();
    expect(store.getState().value.canvas.nodes[id]).toEqual({ x: 49, y: 80 });
    store.getState().undo();
    store.getState().edit((current) => ({ ...current, name: 'Other' }));
    expect(store.getState().future).toHaveLength(0);
  });
  it('rejects an explicit upgrade removing connected stable ports', () => {
    const value = connectedGraph();
    const next = { ...agent, versionId: 'v2', outputPorts: [] };
    expect(upgradeProblems(value, value.agentNodes[0]!, next)).toEqual([
      'The selected version removes connected ports. Remove affected connections before upgrading.',
    ]);
    expect(upgradeProblems(value, value.agentNodes[0]!, { ...agent, versionId: 'v2' })).toEqual([]);
  });
  it('serializes local graph edits with the canonical importable envelope', () => {
    const value = connectedGraph();
    expect(deserializeEntity('swarm_definition', serializeLocalSwarm(value))).toEqual(value);
  });
  it('keeps conversation handles outside the allowed stable port identifier namespace', () => {
    expect(IdSchema.safeParse('communication:in').success).toBe(true);
    expect(IdSchema.safeParse(conversationHandles.input).success).toBe(false);
    expect(IdSchema.safeParse(conversationHandles.output).success).toBe(false);
  });
  it('locks graph mutations while publishing and preserves viewport outside undo history', () => {
    const graph = connectedGraph();
    const store = createStudioStore(graph, 0);
    store.getState().edit((value) => ({ ...value, name: 'Edited' }));
    store.getState().viewport({ x: 10, y: 20, zoom: 0.7 });
    expect(store.getState().past).toHaveLength(1);
    store.getState().setLocked(true);
    store.getState().edit((value) => ({ ...value, name: 'Lost edit' }));
    store.getState().undo();
    expect(store.getState().value.name).toBe('Edited');
    store.getState().setLocked(false);
    store.getState().undo();
    expect(store.getState().value.name).toBe(graph.name);
    expect(store.getState().value.canvas.viewport).toEqual({ x: 10, y: 20, zoom: 0.7 });
  });
  it('cascades toolbar additions away from occupied agent and control anchors', () => {
    let value: SwarmDefinition = addAgent(emptySwarm(), agent, { x: 100, y: 100 });
    value = addControl(value, 'end', { x: 140, y: 140 });
    expect(freeCascadePosition(value, { x: 100, y: 100 })).toEqual({ x: 180, y: 180 });
    expect(freeCascadePosition(value, { x: 500, y: 200 })).toEqual({ x: 500, y: 200 });
    expect(value.canvas.nodes[value.agentNodes[0]!.id]).toEqual({ x: 100, y: 100 });
  });
  it('supports fifty instances through copy/paste without losing unique graph identities', () => {
    const store = createStudioStore(addAgent(emptySwarm(), agent, { x: 0, y: 0 }), 0);
    for (let i = 1; i < 50; i++) {
      store.getState().select([store.getState().value.agentNodes[0]!.id]);
      store.getState().duplicate();
    }
    const value = store.getState().value;
    expect(value.agentNodes).toHaveLength(50);
    expect(new Set(value.agentNodes.map((node) => node.id)).size).toBe(50);
    expect(Object.keys(value.canvas.nodes)).toHaveLength(50);
  });
});
describe('serialized autosave', () => {
  it('keeps newer edits made during a request and saves them with the acknowledged revision', async () => {
    const store = createStudioStore(emptySwarm(), 7);
    let release!: () => void;
    const wait = new Promise<void>((resolve) => {
      release = resolve;
    });
    const snapshots: { name: string; revision: number }[] = [];
    const queue = new AutosaveQueue(
      store,
      async (value, revision) => {
        snapshots.push({ name: value.name, revision });
        if (snapshots.length === 1) await wait;
        return { revision: revision + 1 };
      },
      () => {},
      1,
    );
    store.getState().edit((value) => ({ ...value, name: 'First' }));
    const first = queue.flush();
    store.getState().edit((value) => ({ ...value, name: 'Second' }));
    const second = queue.flush();
    release();
    await Promise.all([first, second]);
    expect(snapshots).toEqual([
      { name: 'First', revision: 7 },
      { name: 'Second', revision: 8 },
    ]);
    expect(store.getState().value.name).toBe('Second');
    expect(store.getState().revision).toBe(9);
    expect(store.getState().savedGeneration).toBe(store.getState().generation);
    queue.dispose();
  });
  it('saves successive updates against actual repository draft revision checks', async () => {
    const database = openDatabase(':memory:');
    try {
      const repository = new DefinitionRepository(database);
      const draft = emptySwarm();
      repository.createSwarm(draft);
      const store = createStudioStore(draft, 0);
      const queue = new AutosaveQueue(
        store,
        async (value, revision) => {
          repository.updateSwarm(value, revision);
          return { revision: repository.getSwarmRecord(value.id).revision };
        },
        () => {},
        1,
      );
      store.getState().edit((value) => ({ ...value, name: 'First save' }));
      await queue.flush();
      store.getState().edit((value) => ({ ...value, name: 'Second save' }));
      await queue.flush();
      store.getState().undo();
      await queue.flush();
      expect(repository.getSwarm(draft.id).name).toBe('First save');
      expect(repository.getSwarmRecord(draft.id).revision).toBe(3);
      expect(store.getState().savedGeneration).toBe(store.getState().generation);
      queue.dispose();
    } finally {
      database.close();
    }
  });
  it('pauses on conflict, retains dirty state and requires an explicit retry', async () => {
    vi.useFakeTimers();
    const store = createStudioStore(emptySwarm(), 0);
    const save = vi.fn().mockRejectedValue({ status: 409 });
    const notify = vi.fn();
    const queue = new AutosaveQueue(store, save, notify, 10);
    store.getState().edit((value) => ({ ...value, name: 'Preserve me' }));
    queue.schedule();
    await vi.advanceTimersByTimeAsync(10);
    expect(notify).toHaveBeenLastCalledWith('conflict', { status: 409 });
    store.getState().edit((value) => ({ ...value, description: 'Still editing' }));
    queue.schedule();
    await vi.advanceTimersByTimeAsync(100);
    expect(save).toHaveBeenCalledTimes(1);
    expect(store.getState().savedGeneration).toBe(0);
    expect(store.getState().value.name).toBe('Preserve me');
    queue.dispose();
  });
});
