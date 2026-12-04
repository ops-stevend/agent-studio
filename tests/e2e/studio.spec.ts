import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

async function publishedAgent(request: APIRequestContext) {
  const now = new Date().toISOString();
  const response = await request.post('http://127.0.0.1:3001/api/agents', {
    data: {
      value: {
        id: 'fixture',
        state: 'draft',
        name: `Canvas worker ${Date.now()}`,
        systemInstructions: 'Browser configuration fixture; no execution.',
        runtime: { runtimeId: 'custom' },
        metadata: { createdAt: now, updatedAt: now },
        inputPorts: [
          {
            id: 'question',
            name: 'Question',
            direction: 'input',
            schema: { type: 'string' },
            default: 'Initial objective',
          },
        ],
        outputPorts: [
          { id: 'answer', name: 'Answer', direction: 'output', schema: { type: 'string' } },
        ],
      },
    },
  });
  expect(response.ok(), await response.text()).toBe(true);
  const resource = await response.json();
  const published = await request.post(
    `http://127.0.0.1:3001/api/agents/${resource.value.id}/publish`,
    { data: { expectedRevision: resource.revision } },
  );
  expect(published.ok(), await published.text()).toBe(true);
  return published.json();
}
async function openNew(page: Page, name: string) {
  await page.goto('/studio');
  await expect(page.getByText('Local API connected', { exact: true })).toBeVisible();
  await page.getByLabel('Swarm name', { exact: true }).fill(name);
  await page.getByRole('button', { name: 'Create swarm', exact: true }).click();
  await expect(page).toHaveURL(/\/studio\/[a-f0-9-]{36}$/);
  await expect(page.getByLabel('Swarm canvas', { exact: true })).toBeVisible();
}

test('canvas adds independent instances, edits, undoes, copies and persists graph and viewport', async ({
  page,
  request,
}) => {
  test.setTimeout(60_000);
  await page.goto('/');
  await expect(page.getByText('Local API connected', { exact: true })).toBeVisible();
  const agent = await publishedAgent(request);
  await openNew(page, `Canvas team ${Date.now()}`);
  const id = page.url().split('/').at(-1)!;
  const add = page.getByRole('button', { name: `Add ${agent.value.name} to canvas`, exact: true });
  const canvas = page.getByLabel('Swarm canvas', { exact: true });
  const transfer = await page.evaluateHandle(() => new DataTransfer());
  await page
    .locator('.studio-library-agent')
    .filter({ hasText: agent.value.name })
    .dispatchEvent('dragstart', { dataTransfer: transfer });
  const canvasBox = (await canvas.boundingBox())!;
  await canvas.dispatchEvent('drop', {
    dataTransfer: transfer,
    clientX: canvasBox.x + 100,
    clientY: canvasBox.y + 160,
  });
  await expect(page.locator('.react-flow__node')).toHaveCount(1);
  await add.click();
  await expect(page.locator('.react-flow__node')).toHaveCount(2);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page.locator('.react-flow__node')).toHaveCount(1);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(page.locator('.react-flow__node')).toHaveCount(2);
  await page.locator('.react-flow__node').last().click();
  await page.getByLabel('Instance name', { exact: true }).fill('Independent instance');
  const title = page.locator('.react-flow__node').last().locator('.studio-node-title');
  const titleBox = (await title.boundingBox())!;
  await page.mouse.move(titleBox.x + 30, titleBox.y + 20);
  await page.mouse.down();
  await page.mouse.move(titleBox.x + 70, titleBox.y + 65, { steps: 8 });
  await page.mouse.up();
  await expect.poll(async () => (await title.boundingBox())!.y).toBeGreaterThan(titleBox.y + 10);
  await page.getByRole('button', { name: 'Copy selected nodes', exact: true }).click();
  await page.getByRole('button', { name: 'Paste', exact: true }).click();
  await expect(page.locator('.react-flow__node')).toHaveCount(3);
  await page.getByRole('button', { name: 'Save now', exact: true }).click();
  await expect(page.getByText('Saved locally', { exact: true })).toBeVisible();
  const saved = await (await request.get(`http://127.0.0.1:3001/api/swarms/${id}`)).json();
  expect(saved.value.agentNodes).toHaveLength(3);
  expect(new Set(saved.value.agentNodes.map((node: { id: string }) => node.id)).size).toBe(3);
  expect(
    saved.value.agentNodes.every(
      (node: { definition: { versionId: string } }) =>
        node.definition.versionId === agent.value.versionId,
    ),
  ).toBe(true);
  await page.reload();
  await expect(page.locator('.react-flow__node')).toHaveCount(3);
  await page.getByRole('button', { name: 'Fit to view', exact: true }).click();
  await expect(page.locator('.react-flow__minimap')).toBeVisible();
  await page.getByRole('button', { name: 'Save now', exact: true }).click();
  await expect(page.getByText('Saved locally', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Publish swarm', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Create new draft', exact: true })).toBeVisible();
  const published = await (await request.get(`http://127.0.0.1:3001/api/swarms/${id}`)).json();
  await page.goto('/swarms');
  await page.getByLabel('Search swarms', { exact: true }).fill(published.value.name);
  await page.getByRole('button', { name: `History ${published.value.name}`, exact: true }).click();
  const history = page.getByRole('region', { name: 'Swarm version history' });
  await history.getByRole('link').click();
  await expect(page).toHaveURL(new RegExp(`/versions/${published.value.versionId}$`));
  await expect(page.locator('.react-flow__node')).toHaveCount(3);
  const exported = await (
    await request.get(`http://127.0.0.1:3001/api/swarms/${id}/export`)
  ).text();
  await page.goto('/swarms');
  await page.getByLabel('Import swarm JSON', { exact: true }).setInputFiles({
    name: 'swarm.json',
    mimeType: 'application/json',
    buffer: Buffer.from(exported),
  });
  await expect(page).toHaveURL(/\/studio\/[a-f0-9-]{36}$/);
  expect(page.url().split('/').at(-1)).not.toBe(id);
  await expect(page.locator('.react-flow__node')).toHaveCount(3);
});

test('50-node canvas restores persisted layout and supports selection and undo', async ({
  page,
  request,
}, info) => {
  test.setTimeout(60_000);
  await page.goto('/');
  await expect(page.getByText('Local API connected', { exact: true })).toBeVisible();
  const agent = await publishedAgent(request);
  await openNew(page, `Large canvas ${Date.now()}`);
  const id = page.url().split('/').at(-1)!;
  const endpoint = `http://127.0.0.1:3001/api/swarms/${id}`;
  const resource = await (await request.get(endpoint)).json();
  const nodes = Array.from({ length: 50 }, (_, index) => ({
    kind: 'agent',
    id: `node-${index}`,
    definition: { definitionId: agent.value.id, versionId: agent.value.versionId },
    overrides: { name: `Worker ${index}`, inputDefaults: {} },
  }));
  const value = {
    ...resource.value,
    agentNodes: nodes,
    canvas: {
      nodes: Object.fromEntries(
        nodes.map((node, index) => [
          node.id,
          { x: (index % 10) * 320, y: Math.floor(index / 10) * 220 },
        ]),
      ),
      viewport: { x: 15, y: 20, zoom: 0.2 },
    },
  };
  const saved = await request.put(endpoint, {
    data: { value, expectedRevision: resource.revision },
  });
  expect(saved.ok(), await saved.text()).toBe(true);
  const start = Date.now();
  await page.reload();
  await expect(page.locator('.react-flow__node')).toHaveCount(50);
  await page.getByRole('button', { name: 'Fit to view', exact: true }).click();
  await expect(page.locator('.react-flow__minimap')).toBeVisible();
  await page.locator('.react-flow__node[data-id="node-0"]').click();
  await expect(page.getByLabel('Instance name', { exact: true })).toHaveValue('Worker 0');
  await page.getByRole('button', { name: 'Duplicate', exact: true }).click();
  await expect(page.locator('.react-flow__node')).toHaveCount(51);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page.locator('.react-flow__node')).toHaveCount(50);
  await page.screenshot({ path: info.outputPath('canvas-50.png'), fullPage: true });
  await info.attach('50-node-load', {
    body: `50-node load and fit completed in ${Date.now() - start}ms`,
    contentType: 'text/plain',
  });
});

test('published agent updates remain pinned until an explicit instance upgrade', async ({
  page,
  request,
}) => {
  await page.goto('/');
  await expect(page.getByText('Local API connected', { exact: true })).toBeVisible();
  const original = await publishedAgent(request);
  await openNew(page, `Version pin test ${Date.now()}`);
  const id = page.url().split('/').at(-1)!;
  await page
    .getByRole('button', { name: `Add ${original.value.name} to canvas`, exact: true })
    .click();
  await page.getByRole('button', { name: 'Save now', exact: true }).click();
  await expect(page.getByText('Saved locally', { exact: true })).toBeVisible();
  const agentEndpoint = `http://127.0.0.1:3001/api/agents/${original.value.id}`;
  const draftResponse = await request.post(`${agentEndpoint}/draft`, {
    data: { versionId: original.value.versionId, expectedRevision: original.revision },
  });
  const draft = await draftResponse.json();
  expect(draftResponse.ok(), JSON.stringify(draft)).toBe(true);
  // An owner with a newer draft still exposes its published agent to the palette.
  await page.reload();
  await expect(
    page.getByRole('button', { name: `Add ${original.value.name} to canvas`, exact: true }),
  ).toBeVisible();
  const publication = await request.post(`${agentEndpoint}/publish`, {
    data: { expectedRevision: draft.revision },
  });
  const next = await publication.json();
  expect(publication.ok(), JSON.stringify(next)).toBe(true);
  await page.reload();
  await page.locator('.react-flow__node').click();
  await expect(page.getByRole('complementary', { name: 'Node inspector' })).toContainText(
    original.value.versionId,
  );
  await page
    .getByLabel('Upgrade to published version', { exact: true })
    .selectOption(next.value.versionId);
  await page.getByRole('button', { name: 'Review and upgrade instance', exact: true }).click();
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: 'Upgrade instance', exact: true })
    .click();
  await page.getByRole('button', { name: 'Save now', exact: true }).click();
  await expect(page.getByText('Saved locally', { exact: true })).toBeVisible();
  const saved = await (await request.get(`http://127.0.0.1:3001/api/swarms/${id}`)).json();
  expect(saved.value.agentNodes[0].definition.versionId).toBe(next.value.versionId);
});
