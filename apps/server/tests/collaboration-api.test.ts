import { afterEach, describe, expect, it } from 'vitest';
import { openDatabase } from '@swarm-studio/database';
import type { JsonObject } from '@swarm-studio/domain';
import {
  RunDetailResponseSchema,
  RunTasksResponseSchema,
  RunMessagesResponseSchema,
  RunInboxResponseSchema,
  RunRejectionsResponseSchema,
} from '@swarm-studio/shared/run-api';
import { buildApp } from '../src/app.js';
import { parseEnvironment } from '../src/config.js';

const apps: Awaited<ReturnType<typeof buildApp>>[] = [];
afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});
const timestamp = '2026-12-04T00:00:00.000Z';
const limits = { maxTurns: 12, maxMessages: 20, maxRevisions: 2 };

/** Real REST publication, SQLite and worker; provider execution is explicitly simulated. */
async function fixture(deniedMessage = false) {
  const app = await buildApp({
    database: openDatabase(':memory:'),
    config: parseEnvironment({ NODE_ENV: 'test', LOG_LEVEL: 'silent' }),
    executionWorker: true,
  });
  apps.push(app);
  async function publishAgent(name: string, mode: string, config: JsonObject) {
    const created = await app.inject({
      method: 'POST',
      url: '/api/agents',
      payload: {
        value: {
          id: 'fixture',
          state: 'draft',
          name,
          roleDescription: 'User configured research responsibility',
          systemInstructions: 'Deterministic collaboration fixture; no provider invoked.',
          runtime: { runtimeId: 'demo', config },
          activation: { mode },
          lifecycle: { completion: 'turn_complete' },
          limits,
          metadata: { createdAt: timestamp, updatedAt: timestamp },
        },
      },
    });
    expect(created.statusCode, created.body).toBe(201);
    const draft = created.json();
    const published = await app.inject({
      method: 'POST',
      url: `/api/agents/${draft.value.id}/publish`,
      payload: { expectedRevision: draft.revision },
    });
    expect(published.statusCode, published.body).toBe(200);
    return published.json().value;
  }
  const curator = await publishAgent('Evidence curator', 'required_inputs', {
    steps: [
      {
        actions: deniedMessage
          ? [
              {
                type: 'send_message',
                recipientNodeId: 'analyst',
                messageType: 'conversation',
                payload: 'Denied by directional type grant',
              },
            ]
          : [
              {
                type: 'delegate_task',
                recipientNodeId: 'analyst',
                objective: 'Compare the evidence',
                requirements: ['Cite evidence'],
                acceptanceCriteria: ['Include both sources'],
              },
            ],
      },
      {
        actions: [
          {
            type: 'request_revision',
            findings: [{ severity: 'warning', description: 'Add the second source' }],
          },
        ],
      },
      { actions: [{ type: 'complete_task', summary: 'Both sources verified' }] },
    ],
  });
  const analyst = await publishAgent('Source analyst', 'message', {
    steps: [
      { actions: [{ type: 'submit_result', summary: 'First source only' }] },
      { actions: [{ type: 'submit_result', summary: 'Both sources included' }] },
    ],
  });
  const createdSwarm = await app.inject({
    method: 'POST',
    url: '/api/swarms',
    payload: {
      value: {
        id: 'fixture',
        name: 'Simulated evidence review',
        state: 'draft',
        agentNodes: [
          {
            kind: 'agent',
            id: 'curator',
            definition: { definitionId: curator.id, versionId: curator.versionId },
          },
          {
            kind: 'agent',
            id: 'analyst',
            definition: { definitionId: analyst.id, versionId: analyst.versionId },
          },
        ],
        communicationChannels: [
          {
            id: 'assignment',
            senderId: 'curator',
            recipientId: 'analyst',
            allowedMessageTypes: ['task_assignment', 'review_feedback'],
            activatesRecipient: true,
            maxMessages: 10,
          },
          {
            id: 'submission',
            senderId: 'analyst',
            recipientId: 'curator',
            allowedMessageTypes: ['review_request'],
            activatesRecipient: true,
            maxMessages: 10,
          },
        ],
        executionPolicy: { completion: 'all_terminal', limits, maxNodeActivations: 12 },
        canvas: { nodes: { curator: { x: 0, y: 0 }, analyst: { x: 400, y: 0 } } },
        metadata: { createdAt: timestamp, updatedAt: timestamp },
      },
    },
  });
  expect(createdSwarm.statusCode, createdSwarm.body).toBe(201);
  const swarmDraft = createdSwarm.json();
  const publishedSwarm = await app.inject({
    method: 'POST',
    url: `/api/swarms/${swarmDraft.value.id}/publish`,
    payload: { expectedRevision: swarmDraft.revision },
  });
  expect(publishedSwarm.statusCode, publishedSwarm.body).toBe(200);
  const swarm = publishedSwarm.json().value;
  async function start() {
    const created = await app.inject({
      method: 'POST',
      url: '/api/runs',
      payload: { swarmId: swarm.id, versionId: swarm.versionId, inputs: {} },
    });
    expect(created.statusCode, created.body).toBe(201);
    return String(created.json().id);
  }
  async function terminal(runId: string) {
    let detail = RunDetailResponseSchema.parse((await app.inject(`/api/runs/${runId}`)).json());
    for (
      let attempt = 0;
      attempt < 200 && !['completed', 'failed', 'interrupted'].includes(detail.run.state);
      attempt++
    ) {
      await new Promise((resolve) => setTimeout(resolve, 20));
      detail = RunDetailResponseSchema.parse((await app.inject(`/api/runs/${runId}`)).json());
    }
    return detail;
  }
  return { app, start, terminal };
}

describe('collaboration HTTP API (real worker and persistence; simulated runtime)', () => {
  it('publishes custom agents and completes durable delegation, revision and acceptance', async () => {
    const { app, start, terminal } = await fixture();
    const runId = await start();
    const detail = await terminal(runId);
    expect(detail.run.state, JSON.stringify(detail.run.failure)).toBe('completed');
    expect(detail.turns).toHaveLength(5);
    const tasksResponse = await app.inject(`/api/runs/${runId}/tasks?limit=1`);
    expect(tasksResponse.statusCode).toBe(200);
    expect(tasksResponse.headers['cache-control']).toBe('no-store');
    const tasks = RunTasksResponseSchema.parse(tasksResponse.json());
    expect(tasks.items).toHaveLength(1);
    expect(tasks.items[0]).toMatchObject({
      objective: 'Compare the evidence',
      state: 'completed',
      revisionCount: 1,
      completionVerdict: 'accepted',
      submissionSummary: 'Both sources verified',
      assignedAgent: { nodeId: 'analyst' },
      requestingIdentity: { nodeId: 'curator' },
    });
    expect(tasks.items[0]?.reviewFindings).toHaveLength(1);
    const messages = RunMessagesResponseSchema.parse(
      (await app.inject(`/api/runs/${runId}/messages?limit=200`)).json(),
    );
    expect(messages.items.length).toBeGreaterThanOrEqual(4);
    expect(
      messages.items.every(
        (message) =>
          message.runId === runId &&
          message.sender.kind === 'agent' &&
          message.sender.runId === runId,
      ),
    ).toBe(true);
    expect(messages.items.every((message) => message.delivery === 'processed')).toBe(true);
    const first = RunMessagesResponseSchema.parse(
      (await app.inject(`/api/runs/${runId}/messages?limit=1`)).json(),
    );
    expect(first.items).toHaveLength(1);
    expect(first.nextCursor).not.toBeNull();
    const cursor = first.nextCursor!;
    const next = RunMessagesResponseSchema.parse(
      (
        await app.inject(
          `/api/runs/${runId}/messages?limit=200&afterCreatedAt=${encodeURIComponent(cursor.createdAt)}&afterId=${cursor.id}`,
        )
      ).json(),
    );
    expect([...first.items, ...next.items].map((message) => message.id)).toEqual(
      messages.items.map((message) => message.id),
    );
    for (const session of detail.sessions) {
      const pending = RunInboxResponseSchema.parse(
        (await app.inject(`/api/runs/${runId}/inbox/${session.id}`)).json(),
      );
      expect(pending.items).toEqual([]);
      const inbox = RunInboxResponseSchema.parse(
        (
          await app.inject(`/api/runs/${runId}/inbox/${session.id}?includeProcessed=true&limit=1`)
        ).json(),
      );
      expect(inbox.items).toHaveLength(1);
      expect(inbox.items[0]).toMatchObject({
        taskId: tasks.items[0]?.id,
        message: { delivery: 'processed' },
      });
      const later = RunInboxResponseSchema.parse(
        (
          await app.inject(
            `/api/runs/${runId}/inbox/${session.id}?includeProcessed=true&afterSequence=${inbox.items[0]!.sequence}`,
          )
        ).json(),
      );
      expect(later.items.every((item) => item.sequence > inbox.items[0]!.sequence)).toBe(true);
    }
    expect(
      RunRejectionsResponseSchema.parse((await app.inject(`/api/runs/${runId}/rejections`)).json())
        .items,
    ).toEqual([]);
    // A second run has distinct sessions; inspection must not cross the run boundary.
    const otherRun = await start();
    expect(
      (await app.inject(`/api/runs/${otherRun}/inbox/${detail.sessions[0]!.id}`)).statusCode,
    ).toBe(404);
    expect(
      (await app.inject(`/api/runs/${otherRun}/messages?sessionId=${detail.sessions[0]!.id}`))
        .statusCode,
    ).toBe(404);
    for (const suffix of [
      '/tasks?limit=201',
      '/messages?afterId=partial',
      '/inbox/unknown',
      '/rejections?limit=0',
    ])
      expect((await app.inject(`/api/runs/${runId}${suffix}`)).statusCode).toBeGreaterThanOrEqual(
        400,
      );
    expect((await app.inject('/api/runs/missing/tasks')).statusCode).toBe(404);
  });

  it('persists a rejected unauthorized message without exposing an accepted delivery', async () => {
    const { app, start, terminal } = await fixture(true);
    const runId = await start();
    expect((await terminal(runId)).run.state).toBe('failed');
    expect(
      RunMessagesResponseSchema.parse((await app.inject(`/api/runs/${runId}/messages`)).json())
        .items,
    ).toEqual([]);
    const rejections = RunRejectionsResponseSchema.parse(
      (await app.inject(`/api/runs/${runId}/rejections?limit=1`)).json(),
    );
    expect(rejections.items).toHaveLength(1);
    expect(rejections.items[0]).toMatchObject({ runId, recipientNodeId: 'analyst' });
    expect(rejections.items[0]?.reason).not.toBe('');
  });
});
