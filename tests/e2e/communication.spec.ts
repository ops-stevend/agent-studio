import { expect, test } from '@playwright/test';

test('matrix, graph modes, directional channel editor and reload share one persisted policy', async ({
  page,
  request,
}, info) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/');
  await expect(page.getByText('Local API connected', { exact: true })).toBeVisible();
  const now = new Date().toISOString();
  const createdAgent = await request.post('http://127.0.0.1:3001/api/agents', {
    data: {
      value: {
        id: 'fixture',
        state: 'draft',
        name: `Communication worker ${Date.now()}`,
        systemInstructions: 'Configuration test only.',
        runtime: { runtimeId: 'custom' },
        metadata: { createdAt: now, updatedAt: now },
        inputPorts: [
          {
            id: 'in',
            name: 'Input',
            direction: 'input',
            schema: { type: 'string' },
            default: 'Seed',
          },
        ],
        outputPorts: [
          { id: 'out', name: 'Output', direction: 'output', schema: { type: 'string' } },
        ],
      },
    },
  });
  expect(createdAgent.ok(), await createdAgent.text()).toBe(true);
  const draft = await createdAgent.json();
  const publication = await request.post(
    `http://127.0.0.1:3001/api/agents/${draft.value.id}/publish`,
    { data: { expectedRevision: draft.revision } },
  );
  const agent = await publication.json();
  expect(publication.ok(), JSON.stringify(agent)).toBe(true);
  const response = await request.post('http://127.0.0.1:3001/api/swarms', {
    data: {
      value: {
        id: 'fixture',
        state: 'draft',
        name: `Communication team ${Date.now()}`,
        metadata: { createdAt: now, updatedAt: now },
        agentNodes: [
          {
            kind: 'agent',
            id: 'a',
            definition: { definitionId: agent.value.id, versionId: agent.value.versionId },
            overrides: { name: 'Lead' },
          },
          {
            kind: 'agent',
            id: 'b',
            definition: { definitionId: agent.value.id, versionId: agent.value.versionId },
            overrides: { name: 'Worker' },
          },
        ],
        dataConnections: [
          {
            id: 'data',
            source: { nodeId: 'a', portId: 'out' },
            target: { nodeId: 'b', portId: 'in' },
          },
        ],
        canvas: {
          nodes: { a: { x: 60, y: 100 }, b: { x: 600, y: 100 } },
          viewport: { x: 20, y: 30, zoom: 0.65 },
        },
      },
    },
  });
  const resource = await response.json();
  expect(response.ok(), JSON.stringify(resource)).toBe(true);
  const endpoint = `http://127.0.0.1:3001/api/swarms/${resource.value.id}`;
  await page.goto(`/studio/${resource.value.id}`);
  await expect(page.locator('.react-flow__edge')).toHaveCount(1);
  await page.getByLabel('Graph mode', { exact: true }).selectOption('communication');
  await expect(page.locator('.react-flow__edge')).toHaveCount(0);
  await page.getByRole('button', { name: 'Permissions', exact: true }).click();
  const matrix = page.getByRole('dialog', { name: 'Communication permissions' });
  const forward = matrix.getByRole('checkbox', {
    name: 'Allow Lead (a) to send to Worker (b)',
    exact: true,
  });
  const reverse = matrix.getByRole('checkbox', {
    name: 'Allow Worker (b) to send to Lead (a)',
    exact: true,
  });
  await expect(forward).not.toBeChecked();
  await expect(reverse).not.toBeChecked();
  await forward.check();
  await expect(reverse).not.toBeChecked();
  await matrix.getByRole('button', { name: 'Close permissions', exact: true }).click();
  await expect(page.locator('.studio-communication-edge')).toHaveCount(1);
  await page.locator('.studio-communication-edge .react-flow__edge-textbg').click();
  await page.getByLabel('Maximum message count (optional)', { exact: true }).fill('3');
  await page.getByLabel('Maximum message size (bytes)', { exact: true }).fill('2048');
  await page.getByLabel('Message approval requirement', { exact: true }).selectOption('always');
  await page.getByRole('checkbox', { name: 'review request', exact: true }).check();
  await page
    .getByLabel('Payload schema (optional JSON Schema)', { exact: true })
    .fill('{"type":"object"}');
  await page.getByRole('button', { name: 'Apply communication policy', exact: true }).click();
  await page.getByLabel('Graph mode', { exact: true }).selectOption('combined');
  await expect(page.locator('.react-flow__edge')).toHaveCount(2);
  await page.getByRole('button', { name: 'Save now', exact: true }).click();
  await expect(page.getByText('Saved locally', { exact: true })).toBeVisible();
  const saved = await (await request.get(endpoint)).json();
  expect(saved.value.communicationChannels[0]).toMatchObject({
    senderId: 'a',
    recipientId: 'b',
    enabled: true,
    maxMessages: 3,
    maxMessageBytes: 2048,
    approval: 'always',
    payloadSchema: { type: 'object' },
  });
  expect(saved.value.communicationChannels[0].allowedMessageTypes).toContain('review_request');
  expect(saved.value.dataConnections).toHaveLength(1);
  await page.reload();
  await page.getByLabel('Graph mode', { exact: true }).selectOption('combined');
  await expect(page.locator('.react-flow__edge')).toHaveCount(2);
  await page.getByRole('button', { name: 'Permissions', exact: true }).click();
  await expect(forward).toBeChecked();
  await expect(reverse).not.toBeChecked();
  await forward.uncheck();
  await matrix.getByRole('button', { name: 'Close permissions', exact: true }).click();
  await page.getByRole('button', { name: 'Save now', exact: true }).click();
  await expect(page.getByText('Saved locally', { exact: true })).toBeVisible();
  expect((await (await request.get(endpoint)).json()).value.communicationChannels[0].enabled).toBe(
    false,
  );
  await page.getByRole('button', { name: 'Swarm policy', exact: true }).click();
  await expect(page.getByLabel('Completion condition', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Close policy', exact: true }).click();
  await page.screenshot({ path: info.outputPath('communication-policy.png'), fullPage: true });
});

test('required-input diagnostics focus the affected node and clear after an explicit valid default', async ({
  page,
  request,
}) => {
  test.setTimeout(60_000);
  await page.goto('/');
  await expect(page.getByText('Local API connected', { exact: true })).toBeVisible();
  const now = new Date().toISOString();
  const draft = await (
    await request.post('http://127.0.0.1:3001/api/agents', {
      data: {
        value: {
          id: 'fixture',
          state: 'draft',
          name: `Input worker ${Date.now()}`,
          systemInstructions: 'Configuration fixture.',
          runtime: { runtimeId: 'custom' },
          metadata: { createdAt: now, updatedAt: now },
          inputPorts: [
            {
              id: 'objective',
              name: 'Objective',
              direction: 'input',
              schema: { type: 'string' },
              required: true,
            },
          ],
          outputPorts: [
            { id: 'result', name: 'Result', direction: 'output', schema: { type: 'string' } },
          ],
        },
      },
    })
  ).json();
  const agent = await (
    await request.post(`http://127.0.0.1:3001/api/agents/${draft.value.id}/publish`, {
      data: { expectedRevision: draft.revision },
    })
  ).json();
  const response = await request.post('http://127.0.0.1:3001/api/swarms', {
    data: {
      value: {
        id: 'fixture',
        state: 'draft',
        name: `Needs input ${Date.now()}`,
        metadata: { createdAt: now, updatedAt: now },
        agentNodes: [
          {
            kind: 'agent',
            id: 'needs-input',
            definition: { definitionId: agent.value.id, versionId: agent.value.versionId },
          },
        ],
        canvas: { nodes: { 'needs-input': { x: 80, y: 80 } } },
      },
    },
  });
  const resource = await response.json();
  expect(response.ok(), JSON.stringify(resource)).toBe(true);
  await page.goto(`/studio/${resource.value.id}`);
  const diagnostic = page.getByRole('button', { name: /Required input needs a valid default/ });
  await expect(diagnostic).toBeVisible();
  const validationResponse = page.waitForResponse((response) =>
    response.url().endsWith('/api/swarms/validate'),
  );
  await page.getByRole('button', { name: 'Validate saved contracts', exact: true }).click();
  await validationResponse;
  await expect(
    page.getByRole('button', { name: 'Validate saved contracts', exact: true }),
  ).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Publish swarm', exact: true })).toBeDisabled();
  await diagnostic.click();
  await expect(page.locator('.react-flow__node[data-id="needs-input"]')).toHaveClass(/selected/);
  await page
    .getByLabel('Input defaults (JSON by port ID)', { exact: true })
    .fill('{"objective":"A concrete objective"}');
  await expect(diagnostic).toHaveCount(0);
  await page.getByRole('button', { name: 'Save now', exact: true }).click();
  await expect(page.getByText('Saved locally', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Publish swarm', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Create new draft', exact: true })).toBeVisible();
  await expect(diagnostic).toHaveCount(0);
});
