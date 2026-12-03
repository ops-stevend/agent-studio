import { expect, test } from '@playwright/test';

test('typed drag connections, edge configuration, feedback and control definitions persist', async ({
  page,
  request,
}, info) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/');
  await expect(page.getByText('Local API connected', { exact: true })).toBeVisible();
  const now = new Date().toISOString();
  const draftResponse = await request.post('http://127.0.0.1:3001/api/agents', {
    data: {
      value: {
        id: 'fixture',
        state: 'draft',
        name: `Typed worker ${Date.now()}`,
        systemInstructions: 'Configuration test fixture.',
        runtime: { runtimeId: 'custom' },
        metadata: { createdAt: now, updatedAt: now },
        inputPorts: [{ id: 'in', name: 'Input', direction: 'input', schema: { type: 'string' } }],
        outputPorts: [
          { id: 'out', name: 'Output', direction: 'output', schema: { type: 'string' } },
        ],
      },
    },
  });
  expect(draftResponse.ok()).toBe(true);
  const draft = await draftResponse.json();
  const agent = await (
    await request.post(`http://127.0.0.1:3001/api/agents/${draft.value.id}/publish`, {
      data: { expectedRevision: draft.revision },
    })
  ).json();
  const created = await request.post('http://127.0.0.1:3001/api/swarms', {
    data: {
      value: {
        id: 'fixture',
        state: 'draft',
        name: `Typed flow ${Date.now()}`,
        metadata: { createdAt: now, updatedAt: now },
        agentNodes: ['a', 'b'].map((id) => ({
          kind: 'agent',
          id,
          definition: { definitionId: agent.value.id, versionId: agent.value.versionId },
        })),
        canvas: {
          nodes: { a: { x: 60, y: 100 }, b: { x: 600, y: 100 } },
          viewport: { x: 20, y: 20, zoom: 0.6 },
        },
      },
    },
  });
  const resource = await created.json();
  expect(created.ok(), JSON.stringify(resource)).toBe(true);
  await page.goto(`/studio/${resource.value.id}`);
  await expect(page.locator('.react-flow__node')).toHaveCount(2);
  const source = page.locator(
    '.react-flow__node[data-id="a"] .react-flow__handle[data-handleid="out"]',
  );
  const target = page.locator(
    '.react-flow__node[data-id="b"] .react-flow__handle[data-handleid="in"]',
  );
  const from = (await source.boundingBox())!,
    to = (await target.boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 15 });
  await page.mouse.up();
  await expect(page.locator('.react-flow__edge')).toHaveCount(1);
  await page.locator('.react-flow__edge-textbg').click();
  await page.getByLabel('Delivery condition', { exact: true }).selectOption('on_completion');
  await page.getByLabel('Use a delivery condition', { exact: true }).check();
  await page
    .getByLabel('Condition declaration (JSON)', { exact: true })
    .fill('{"op":"equals","path":"","value":"ready"}');
  await page.getByRole('button', { name: 'Save now', exact: true }).click();
  await expect(page.getByText('Saved locally', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.locator('.react-flow__edge')).toHaveCount(1);
  const saved = await (
    await request.get(`http://127.0.0.1:3001/api/swarms/${resource.value.id}`)
  ).json();
  expect(saved.value.dataConnections[0]).toMatchObject({
    source: { nodeId: 'a', portId: 'out' },
    target: { nodeId: 'b', portId: 'in' },
    delivery: 'on_completion',
    condition: { op: 'equals', value: 'ready' },
  });
  await page.getByRole('button', { name: 'Mapped connection', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Connect typed ports' });
  await dialog
    .getByLabel('Source output port', { exact: true })
    .selectOption(JSON.stringify(['b', 'out']));
  await dialog
    .getByLabel('Target input port', { exact: true })
    .selectOption(JSON.stringify(['a', 'in']));
  await dialog.getByRole('button', { name: 'Create data connection', exact: true }).click();
  await expect(page.locator('.react-flow__edge')).toHaveCount(2);
  await expect(page.locator('.studio-feedback-edge')).toHaveCount(2);
  await page.getByRole('button', { name: 'Router', exact: true }).click();
  await expect(page.getByLabel('Router routes (JSON)', { exact: true })).toBeVisible();
  await page.getByLabel('Control name', { exact: true }).fill('Conditional review router');
  await page.getByRole('button', { name: 'Save now', exact: true }).click();
  await expect(page.getByText('Saved locally', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.locator('.react-flow__node')).toHaveCount(3);
  await expect(page.getByText('Conditional review router', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Fit to view', exact: true }).click();
  const labels = page.locator('.react-flow__edge-text');
  await expect(labels).toHaveCount(2);
  await expect(labels.nth(0)).toBeVisible();
  await expect(labels.nth(1)).toBeVisible();
  await expect(labels.nth(0)).toBeInViewport();
  await expect(labels.nth(1)).toBeInViewport();
  await expect
    .poll(async () => {
      const a = await labels.nth(0).boundingBox(),
        b = await labels.nth(1).boundingBox();
      return a !== null && b !== null && (a.y + a.height <= b.y || b.y + b.height <= a.y);
    })
    .toBe(true);
  await page.screenshot({ path: info.outputPath('typed-feedback.png'), fullPage: true });
});
