import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

const api = 'http://127.0.0.1:3001';

/** Real published records and worker execution; the configured runtime is explicitly simulated. */
async function publishDemo(request: APIRequestContext, manual = false) {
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
        activation: { mode: manual ? 'manual' : 'required_inputs' },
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

async function openLauncher(page: Page, swarm: { id: string; versionId: string }) {
  await page.goto(`/studio/${swarm.id}/versions/${swarm.versionId}`);
  const launcher = page.getByRole('link', { name: 'Open run launcher', exact: true });
  await expect(launcher).toBeVisible();
  await launcher.click();
  await expect(page).toHaveURL(/\/mission-control\?swarmId=/);
  await expect(page.getByRole('heading', { name: 'Runs', exact: true })).toBeVisible();
  await expect(page.getByLabel('Swarm ID', { exact: true })).toHaveValue(swarm.id);
  await expect(page.getByLabel('Published version ID', { exact: true })).toHaveValue(
    swarm.versionId,
  );
  await expect(page.getByText(/simulated demo runtime/)).toBeVisible();
}

async function startFromBrowser(page: Page) {
  await page.getByLabel('Input JSON', { exact: true }).fill('{"input":"Browser objective"}');
  const response = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/runs',
  );
  await page.getByRole('button', { name: 'Start run', exact: true }).click();
  const created = await response;
  expect(created.status(), await created.text()).toBe(201);
  return String((await created.json()).id);
}

test('published launcher runs a simulated swarm, validates input, and reloads durable output and events', async ({
  page,
  request,
}, info) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1440, height: 1000 });
  const swarm = await publishDemo(request);
  await openLauncher(page, swarm);
  const inputs = page.getByLabel('Input JSON', { exact: true });
  await inputs.fill('{broken JSON');
  await page.getByRole('button', { name: 'Start run', exact: true }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.getByRole('alert')).not.toBeEmpty();
  // Valid JSON still must satisfy the immutable exposed input schema on the server.
  await inputs.fill('{"input":123}');
  await page.getByRole('button', { name: 'Start run', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText(/input contracts|invalid|input/i);
  const runId = await startFromBrowser(page);
  const details = page.getByRole('region', { name: 'Run details', exact: true });
  await expect(details.getByRole('status')).toHaveText('Run status: completed');
  await expect(details.getByLabel('Run outputs', { exact: true })).toContainText(
    'Simulated browser result',
  );
  await expect(details.getByLabel('Recorded turns', { exact: true })).toContainText('completed');
  await expect(details.getByLabel('Execution events', { exact: true })).toContainText(
    'run.created',
  );
  await expect(details.getByLabel('Execution events', { exact: true })).toContainText(
    '"simulated": true',
  );
  const persisted = await (await request.get(`${api}/api/runs/${runId}`)).json();
  expect(persisted.run.swarm).toEqual({ definitionId: swarm.id, versionId: swarm.versionId });
  expect(persisted.run.outputs).toEqual({ result: 'Simulated browser result' });
  expect(persisted.turns).toHaveLength(1);
  await page.reload();
  const saved = page.getByRole('region', { name: 'Saved runs', exact: true });
  await saved.getByRole('button', { name: `${runId} · completed`, exact: true }).click();
  await expect(details.getByRole('status')).toHaveText('Run status: completed');
  await expect(details.getByLabel('Run outputs', { exact: true })).toContainText(
    'Simulated browser result',
  );
  await expect(details.getByRole('button', { name: 'Pause', exact: true })).toBeDisabled();
  await expect(details.getByRole('button', { name: 'Resume', exact: true })).toBeDisabled();
  await expect(details.getByRole('button', { name: 'Cancel', exact: true })).toBeDisabled();
  const screenshot = await page.screenshot({
    path: 'docs/reviews/assets/swarm-009-execution.png',
    fullPage: true,
  });
  await info.attach('simulated-durable-execution', { body: screenshot, contentType: 'image/png' });
});

test('a manual activation remains waiting and browser controls pause, resume and cancel persisted work', async ({
  page,
  request,
}) => {
  test.setTimeout(60_000);
  const swarm = await publishDemo(request, true);
  await openLauncher(page, swarm);
  const runId = await startFromBrowser(page);
  const details = page.getByRole('region', { name: 'Run details', exact: true });
  await expect(details.getByRole('status')).toHaveText('Run status: waiting_for_input');
  await details.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(details.getByRole('status')).toHaveText('Run status: paused');
  expect((await (await request.get(`${api}/api/runs/${runId}`)).json()).run.state).toBe('paused');
  await details.getByRole('button', { name: 'Resume', exact: true }).click();
  await expect(details.getByRole('status')).toHaveText('Run status: waiting_for_input');
  await details.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(details.getByRole('status')).toHaveText('Run status: cancelled');
  const persisted = await (await request.get(`${api}/api/runs/${runId}`)).json();
  expect(persisted.run.state).toBe('cancelled');
  expect(persisted.run.outputs).toEqual({});
  expect(persisted.turns).toHaveLength(0);
});
