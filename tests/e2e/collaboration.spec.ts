import { expect, test, type APIRequestContext } from '@playwright/test';

const api = 'http://127.0.0.1:3001';

/** Published user-defined roles, real HTTP worker and SQLite, explicitly simulated AI. */
async function publishCollaboration(request: APIRequestContext) {
  const now = new Date().toISOString();
  const limits = { maxTurns: 12, maxMessages: 20, maxRevisions: 2 };
  const configurations = [
    {
      nodeId: 'curator',
      name: 'Evidence curator',
      mode: 'required_inputs',
      steps: [
        {
          actions: [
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
    },
    {
      nodeId: 'analyst',
      name: 'Source analyst',
      mode: 'message',
      steps: [
        { actions: [{ type: 'submit_result', summary: 'First source only' }] },
        { actions: [{ type: 'submit_result', summary: 'Both sources included' }] },
      ],
    },
  ];
  const agentNodes = [];
  for (const config of configurations) {
    const response = await request.post(`${api}/api/agents`, {
      data: {
        value: {
          id: 'fixture',
          name: `${config.name} ${Date.now()}`,
          roleDescription: 'Arbitrary user research role',
          state: 'draft',
          systemInstructions: 'Simulated collaboration browser fixture.',
          runtime: { runtimeId: 'demo', config: { steps: config.steps } },
          activation: { mode: config.mode },
          lifecycle: { completion: 'turn_complete' },
          limits,
          metadata: { createdAt: now, updatedAt: now },
        },
      },
    });
    expect(response.ok(), await response.text()).toBe(true);
    const draft = await response.json();
    const published = await request.post(`${api}/api/agents/${draft.value.id}/publish`, {
      data: { expectedRevision: draft.revision },
    });
    expect(published.ok(), await published.text()).toBe(true);
    const agent = (await published.json()).value;
    agentNodes.push({
      kind: 'agent',
      id: config.nodeId,
      definition: { definitionId: agent.id, versionId: agent.versionId },
    });
  }
  const created = await request.post(`${api}/api/swarms`, {
    data: {
      value: {
        id: 'fixture',
        name: `Simulated evidence review ${Date.now()}`,
        state: 'draft',
        agentNodes,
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
        canvas: { nodes: { curator: { x: 80, y: 100 }, analyst: { x: 600, y: 100 } } },
        metadata: { createdAt: now, updatedAt: now },
      },
    },
  });
  expect(created.ok(), await created.text()).toBe(true);
  const draft = await created.json();
  const published = await request.post(`${api}/api/swarms/${draft.value.id}/publish`, {
    data: { expectedRevision: draft.revision },
  });
  expect(published.ok(), await published.text()).toBe(true);
  const swarm = (await published.json()).value;
  return { id: String(swarm.id), versionId: String(swarm.versionId) };
}

test('custom simulated agents delegate, revise and accept work with durable task and inbox inspection', async ({
  page,
  request,
}) => {
  test.setTimeout(60_000);
  const swarm = await publishCollaboration(request);
  await page.goto(`/mission-control?swarmId=${swarm.id}&versionId=${swarm.versionId}`);
  await expect(page.getByLabel('Swarm ID', { exact: true })).toHaveValue(swarm.id);
  await expect(page.getByLabel('Published version ID', { exact: true })).toHaveValue(
    swarm.versionId,
  );
  await page.getByLabel('Input JSON', { exact: true }).fill('{}');
  const createdResponse = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/runs',
  );
  await page.getByRole('button', { name: 'Start run', exact: true }).click();
  const created = await createdResponse;
  expect(created.status(), await created.text()).toBe(201);
  const runId = String((await created.json()).id);
  const details = page.getByRole('region', { name: 'Run details', exact: true });
  await expect(details.getByRole('status')).toHaveText('Run status: completed');
  const tasks = details.getByLabel('Delegated tasks', { exact: true });
  await expect(tasks).toContainText('Compare the evidence');
  await expect(tasks).toContainText('"revisionCount": 1');
  await expect(tasks).toContainText('"completionVerdict": "accepted"');
  await expect(tasks).toContainText('Both sources verified');
  await expect(details.getByLabel('Message history', { exact: true })).toContainText(
    'review_feedback',
  );
  await expect(details.getByLabel('Message history', { exact: true })).toContainText('processed');
  await expect(details.getByLabel('Agent inbox', { exact: true })).toContainText('processed');
  await page.screenshot({
    path: 'docs/reviews/assets/swarm-010-collaboration.png',
    fullPage: true,
  });
  const persisted = await (await request.get(`${api}/api/runs/${runId}`)).json();
  expect(persisted.tasks).toHaveLength(1);
  expect(persisted.tasks[0]).toMatchObject({
    state: 'completed',
    revisionCount: 1,
    completionVerdict: 'accepted',
  });
  expect(persisted.turns).toHaveLength(5);
  const analyst = persisted.sessions.find(
    (session: { nodeId: string }) => session.nodeId === 'analyst',
  );
  expect(analyst).toBeTruthy();
  await details.getByLabel('Agent session', { exact: true }).selectOption(analyst.id);
  await expect(details.getByLabel('Agent inbox', { exact: true })).toContainText('task_assignment');
  await page.reload();
  await page
    .getByRole('region', { name: 'Saved runs', exact: true })
    .getByRole('button', { name: `${runId} · completed`, exact: true })
    .click();
  await expect(tasks).toContainText('"revisionCount": 1');
  await expect(tasks).toContainText('"completionVerdict": "accepted"');
  await expect(details.getByLabel('Message history', { exact: true })).toContainText(
    'review_request',
  );
  await details.getByLabel('Agent session', { exact: true }).selectOption(analyst.id);
  await expect(details.getByLabel('Agent inbox', { exact: true })).toContainText('task_assignment');
  await expect(details.getByLabel('Agent inbox', { exact: true })).toContainText('processed');
  await page.screenshot({
    path: 'docs/reviews/assets/swarm-010-collaboration.png',
    fullPage: true,
  });
});
