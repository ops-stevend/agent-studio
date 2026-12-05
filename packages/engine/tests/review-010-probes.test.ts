import { fixtureAdapter } from './runtime-fixture.js';
import { afterEach, describe, expect, it } from 'vitest';
import {
  openDatabase,
  DefinitionRepository,
  RuntimeRepository,
  QueueRepository,
  type DatabaseContext,
} from '@swarm-studio/database';
import {
  type RuntimeExecutor,
  type RuntimeInvocation,
  type RuntimeResult,
  type OrchestrationAction,
} from '@swarm-studio/domain';
import { ExecutionEngine } from '../src/execution-engine.js';
const timestamp = '2026-12-04T00:00:00.000Z';
const databases: DatabaseContext[] = [];
afterEach(() => {
  for (const db of databases.splice(0)) db.close();
});
function setup(
  execute: (input: RuntimeInvocation) => Promise<RuntimeResult>,
  options: {
    revisions?: number;
    approval?: 'always' | 'never' | 'policy';
    activate?: boolean;
    channels?: boolean;
    retry?: number;
    clock?: () => number;
    requiredDefault?: boolean;
    channelLimit?: number;
  } = {},
) {
  const db = openDatabase(':memory:');
  databases.push(db);
  const definitions = new DefinitionRepository(db);
  const agents = ['a', 'b'].map((id) => {
    definitions.createAgent({
      id,
      state: 'draft',
      name: id === 'a' ? 'Botanist' : 'Translator',
      systemInstructions: 'Deterministic fixture',
      runtime: { runtimeId: 'test' },
      activation: { mode: id === 'a' ? 'required_inputs' : 'message', allowReactivation: true },
      inputPorts:
        id === 'b' && options.requiredDefault
          ? [
              {
                id: 'locale',
                name: 'Locale',
                direction: 'input',
                required: true,
                schema: { type: 'string' },
                default: 'English',
              },
            ]
          : [],
      outputPorts: [],
      limits: { maxRevisions: options.revisions ?? 3 },
      lifecycle: { retry: { maxAttempts: options.retry ?? 1, initialDelayMs: 0 } },
      metadata: { createdAt: timestamp, updatedAt: timestamp },
    });
    return definitions.publishAgent(id, 0, `${id}-v1`);
  });
  definitions.createSwarm({
    id: 'team',
    state: 'draft',
    name: 'Arbitrary custom agents',
    agentNodes: agents.map((agent) => ({
      id: agent.id,
      kind: 'agent',
      definition: { definitionId: agent.id, versionId: agent.versionId },
    })),
    communicationChannels:
      options.channels === false
        ? []
        : [
            ['a', 'b'],
            ['b', 'a'],
          ].map(([senderId, recipientId]) => ({
            id: `${senderId}-${recipientId}`,
            senderId,
            recipientId,
            allowedMessageTypes: [
              'conversation',
              'task_assignment',
              'review_request',
              'review_feedback',
              'information_request',
            ],
            activatesRecipient: options.activate ?? true,
            approval: options.approval ?? 'never',
            maxMessages: options.channelLimit ?? null,
          })),
    executionPolicy: { completion: 'all_terminal', maxNodeActivations: 30 },
    metadata: { createdAt: timestamp, updatedAt: timestamp },
  });
  const swarm = definitions.publishSwarm('team', 0, 'team-v1');
  const executor: RuntimeExecutor = {
    id: 'test',
    kind: 'test_demo',
    replaySafety: 'safe',
    execute,
  };
  const engine = new ExecutionEngine(db, {
    adapters: [fixtureAdapter(executor)],
    clock: options.clock ?? (() => Date.parse(timestamp)),
  });
  const run = engine.startRun({ swarm, agents, inputs: {} });
  return {
    db,
    engine,
    run,
    executor,
    swarm,
    agents,
    queue: new QueueRepository(db),
    runtime: new RuntimeRepository(db),
  };
}
const result = (actions: OrchestrationAction[]): RuntimeResult => ({
  outputs: {},
  completion: 'completed',
  actions,
});
const delegate: OrchestrationAction = {
  type: 'delegate_task',
  recipientNodeId: 'b',
  objective: 'Translate the plant catalog',
  requirements: ['Preserve taxonomy'],
  acceptanceCriteria: ['Reviewer accepts the result'],
};
async function drain(engine: ExecutionEngine, count = 20) {
  for (let i = 0; i < count; i++) {
    const tick = await engine.tick();
    if (!tick.claimed) break;
  }
}
function loop(input: RuntimeInvocation): Promise<RuntimeResult> {
  if (!input.currentTask) return Promise.resolve(result([delegate]));
  if (input.agent.id === 'b')
    return Promise.resolve(
      result([
        { type: 'acknowledge_task' },
        { type: 'report_progress', summary: 'Working' },
        { type: 'submit_result', summary: 'Catalog translated', artifacts: [] },
      ]),
    );
  return Promise.resolve(
    result(
      input.currentTask.revisionCount === 0
        ? [
            {
              type: 'request_revision',
              findings: [
                { severity: 'warning', description: 'Retain Latin names', artifactId: null },
              ],
            },
          ]
        : [{ type: 'complete_task', summary: 'Accepted translation' }],
    ),
  );
}
describe('independent SWARM-010 engine probes', () => {
  it('audits a rejected task lifecycle action and rolls back its earlier message effect', async () => {
    const f = setup(async (input) =>
      !input.currentTask
        ? result([delegate])
        : result([
            {
              type: 'send_message',
              recipientNodeId: 'a',
              messageType: 'conversation',
              payload: 'rolled back',
            },
            { type: 'report_progress', summary: 'Working' },
            { type: 'acknowledge_task' },
          ]),
    );
    await drain(f.engine);
    expect(f.queue.listMessages(f.run.id).items).toHaveLength(1);
    expect(f.runtime.list('task', { runId: f.run.id }).items[0]?.state).toBe('assigned');
    expect(f.queue.listRejected(f.run.id).items).toHaveLength(1);
  });

  it('runs a delegated task when the worker has a required typed input with a configured default', async () => {
    const seen: RuntimeInvocation[] = [];
    const f = setup(
      async (input) => {
        seen.push(input);
        return loop(input);
      },
      { requiredDefault: true },
    );
    await drain(f.engine);
    expect(seen.some((input) => input.agent.id === 'b')).toBe(true);
    expect(f.engine.getRun(f.run.id).run.state).toBe('completed');
  });
});
