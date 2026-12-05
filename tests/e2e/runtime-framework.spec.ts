import { expect, test, type APIRequestContext } from '@playwright/test';

const api = 'http://127.0.0.1:3001';

/** Real published records and worker execution; the configured runtime is explicitly simulated. */
async function publishDemo(request: APIRequestContext) {
  const timestamp = new Date().toISOString();
  const port = (id: string, direction: 'input' | 'output') => ({
    id,
    name: id,
    direction,
    schema: { type: 'string' },
  });
  const createdAgent = await request.post(`${api}/api/agents`, {
    data: {
      value: {
        id: 'fixture',
        state: 'draft',
        name: `Simulated browser worker ${Date.now()}`,
        systemInstructions: 'Deterministic simulated browser execution fixture.',
        runtime: { runtimeId: 'demo', config: { outputs: { answer: 'Simulated browser result' } } },
        activation: { mode: 'required_inputs' },
        lifecycle: { completion: 'turn_complete' },
        inputPorts: [port('question', 'input')],
        outputPorts: [port('answer', 'output')],
        metadata: { createdAt: timestamp, updatedAt: timestamp },
      },
    },
  });
  expect(createdAgent.ok(), await createdAgent.text()).toBe(true);
  const agentDraft = await createdAgent.json();
  const publishedAgent = await request.post(`${api}/api/agents/${agentDraft.value.id}/publish`, {
    data: { expectedRevision: agentDraft.revision },
  });
  expect(publishedAgent.ok(), await publishedAgent.text()).toBe(true);
  const agent = await publishedAgent.json();
  const createdSwarm = await request.post(`${api}/api/swarms`, {
    data: {
      value: {
        id: 'fixture',
        state: 'draft',
        name: `Simulated browser team ${Date.now()}`,
        agentNodes: [
          {
            kind: 'agent',
            id: 'worker',
            definition: { definitionId: agent.value.id, versionId: agent.value.versionId },
          },
        ],
        inputs: [
          { port: port('input', 'input'), targets: [{ nodeId: 'worker', portId: 'question' }] },
        ],
        outputs: [
          { port: port('result', 'output'), source: { nodeId: 'worker', portId: 'answer' } },
        ],
        executionPolicy: { completion: 'outputs_ready' },
        canvas: { nodes: { worker: { x: 80, y: 80 } } },
        metadata: { createdAt: timestamp, updatedAt: timestamp },
      },
    },
  });
  expect(createdSwarm.ok(), await createdSwarm.text()).toBe(true);
  const swarmDraft = await createdSwarm.json();
  const publishedSwarm = await request.post(`${api}/api/swarms/${swarmDraft.value.id}/publish`, {
    data: { expectedRevision: swarmDraft.revision },
  });
  expect(publishedSwarm.ok(), await publishedSwarm.text()).toBe(true);
  const swarm = await publishedSwarm.json();
  return { id: String(swarm.value.id), versionId: String(swarm.value.versionId) };
}

test('registered demo capabilities and durable runtime lifecycle are visible after reload', async ({
  page,
  request,
}) => {
  test.setTimeout(60_000);
  await page.goto('/agents/new');
  await expect(page.getByText('Local API connected', { exact: true })).toBeVisible();
  await page.getByRole('tab', { name: 'Runtime', exact: true }).click();
  await expect(
    page.getByText('No executable adapter is registered for this configuration profile.', {
      exact: true,
    }),
  ).toBeVisible();
  await page.getByLabel('Runtime profile', { exact: true }).selectOption('demo');
  const capabilities = page.getByLabel('Runtime capabilities', { exact: true });
  await expect(capabilities).toContainText('Adapter v1.0.0');
  await expect(capabilities).toContainText('Streaming available.');
  await expect(capabilities).toContainText('Cancellation supported.');
  await expect(capabilities).toContainText('Persistent sessions unavailable.');
  await expect(capabilities).toContainText('Usage reporting unavailable.');
  await expect(page.getByLabel('Model identifier', { exact: true })).toHaveCount(0);
  await expect(page.getByLabel('Workspace', { exact: true })).toHaveCount(0);
  await expect(page.locator('input[type="password"]')).toHaveCount(0);

  const swarm = await publishDemo(request);
  await page.goto(`/studio/${swarm.id}/versions/${swarm.versionId}`);
  await page.getByRole('link', { name: 'Open run launcher', exact: true }).click();
  await page
    .getByLabel('Input JSON', { exact: true })
    .fill('{"input":"Runtime framework browser fixture"}');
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
  const events = details.getByLabel('Execution events', { exact: true });
  await expect(events).toContainText('runtime.stream');
  await expect(events).toContainText('runtime.result');
  await expect(events).toContainText('demo.simulated');
  const persistedResponse = await request.get(`${api}/api/runs/${runId}`);
  expect(persistedResponse.ok()).toBe(true);
  const persisted = await persistedResponse.json();
  expect(persisted.run.outputs).toEqual({ result: 'Simulated browser result' });
  expect(persisted.sessions).toHaveLength(1);
  expect(persisted.sessions[0]).toMatchObject({
    runtimeId: 'demo',
    adapterVersion: '1.0.0',
    providerSession: {
      externalId: expect.stringMatching(/^demo-/),
      adapterVersion: '1.0.0',
      status: 'closed',
    },
  });
  expect(persisted.events).toContainEqual(
    expect.objectContaining({
      type: 'runtime.result',
      payload: expect.objectContaining({
        providerSessionId: persisted.sessions[0].providerSession.externalId,
      }),
    }),
  );
  await page.reload();
  await page
    .getByRole('region', { name: 'Saved runs', exact: true })
    .getByRole('button', { name: `${runId} · completed`, exact: true })
    .click();
  await expect(details.getByRole('status')).toHaveText('Run status: completed');
  await expect(details.getByLabel('Run outputs', { exact: true })).toContainText(
    'Simulated browser result',
  );
  await expect(events).toContainText('runtime.stream');
  await expect(events).toContainText('runtime.result');
  const reloaded = await (await request.get(`${api}/api/runs/${runId}`)).json();
  expect(reloaded.sessions).toEqual(persisted.sessions);
  expect(reloaded.events).toEqual(persisted.events);
});
