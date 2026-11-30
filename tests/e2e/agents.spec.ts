import { expect, test } from '@playwright/test';

test('custom agent ports persist through publication, revision, duplication and JSON round trip', async ({
  page,
  request,
}) => {
  const name = `Browser custom ${Date.now()}`;
  await page.goto('/agents');
  await expect(page.getByText('Local API connected', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Create agent', exact: true }).click();
  await page.getByLabel('Agent name', { exact: true }).fill(name);
  await page
    .getByLabel('System instructions', { exact: true })
    .fill('Research the objective and return a cited answer.');
  await page.getByRole('tab', { name: 'Ports' }).click();
  await page.getByRole('button', { name: 'Add input', exact: true }).click();
  await page.getByLabel('Port name', { exact: true }).fill('objective');
  await page.getByRole('button', { name: 'Add output', exact: true }).click();
  await page.getByLabel('Port name', { exact: true }).nth(1).fill('report');
  await page.getByRole('button', { name: 'Save draft', exact: true }).click();
  await expect(page).toHaveURL(/\/agents\/[a-f0-9-]{36}$/);
  const id = page.url().split('/').at(-1)!;
  const endpoint = `http://127.0.0.1:3001/api/agents/${id}`;
  const initial = await (await request.get(endpoint)).json();
  expect(initial.value.inputPorts[0].name).toBe('objective');
  const portId = initial.value.inputPorts[0].id;
  await page.reload();
  await page.getByRole('tab', { name: 'Ports' }).click();
  await page.getByLabel('Port name', { exact: true }).first().fill('question');
  await page.getByRole('button', { name: 'Save draft', exact: true }).click();
  await expect(page.getByText('Draft saved to the local database.')).toBeVisible();
  expect((await (await request.get(endpoint)).json()).value.inputPorts[0].id).toBe(portId);
  await page.getByRole('button', { name: 'Publish version', exact: true }).click();
  await expect(page.getByText(/This definition is immutable/)).toBeVisible();
  const published = await (await request.get(endpoint)).json();
  await expect(page.getByLabel('Port name', { exact: true }).first()).toBeDisabled();
  await page.getByRole('button', { name: 'Create new draft', exact: true }).click();
  await page.getByRole('tab', { name: 'Identity', exact: true }).click();
  await page.getByLabel('Description', { exact: true }).fill('Revised description');
  await page.getByRole('button', { name: 'Save draft', exact: true }).click();
  await expect(page.getByText('Draft saved to the local database.')).toBeVisible();
  const historical = await (
    await request.get(`${endpoint}/versions/${published.value.versionId}`)
  ).json();
  expect(historical.value.description).toBe('');
  const exported = await request.get(`${endpoint}/export`);
  const serialized = await exported.text();
  await page.goto('/agents');
  await page.getByLabel('Search agents', { exact: true }).fill(name);
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
  await page.getByRole('button', { name: `Duplicate ${name}`, exact: true }).click();
  await expect(page).toHaveURL(/\/agents\/[a-f0-9-]{36}$/);
  expect(page.url().split('/').at(-1)).not.toBe(id);
  await page.goto('/agents');
  await page.getByLabel('Import agent JSON', { exact: true }).setInputFiles({
    name: 'agent.json',
    mimeType: 'application/json',
    buffer: Buffer.from(serialized),
  });
  await expect(page).toHaveURL(/\/agents\/[a-f0-9-]{36}$/);
  const importedId = page.url().split('/').at(-1)!;
  expect(importedId).not.toBe(id);
  const imported = await (
    await request.get(`http://127.0.0.1:3001/api/agents/${importedId}`)
  ).json();
  expect(imported.value.inputPorts[0].id).toBe(portId);
  expect(imported.value.description).toBe('Revised description');
});

test('the same blank editor creates engineering, research, email and QA roles', async ({
  page,
}) => {
  for (const role of ['Engineering', 'Research', 'Email', 'QA']) {
    const name = `${role} browser ${Date.now()}`;
    await page.goto('/agents/new');
    await expect(page.getByText('Local API connected', { exact: true })).toBeVisible();
    await page.getByLabel('Agent name', { exact: true }).fill(name);
    await page
      .getByLabel('System instructions', { exact: true })
      .fill(`Perform the user-defined ${role} task.`);
    await page.getByRole('button', { name: 'Save draft', exact: true }).click();
    await expect(page).toHaveURL(/\/agents\/[a-f0-9-]{36}$/);
    await page.reload();
    await expect(page.getByLabel('Agent name', { exact: true })).toHaveValue(name);
  }
});

test('invalid schemas and duplicate port names show actionable server diagnostics', async ({
  page,
}, info) => {
  await page.goto('/agents/new');
  await expect(page.getByText('Local API connected', { exact: true })).toBeVisible();
  await page.getByLabel('Agent name', { exact: true }).fill('Structured research companion');
  await page
    .getByLabel('System instructions', { exact: true })
    .fill('Return validated structured findings.');
  await page.getByRole('tab', { name: 'Ports', exact: true }).click();
  await page.getByRole('button', { name: 'Add input', exact: true }).click();
  await page.getByRole('button', { name: 'Add input', exact: true }).click();
  await page.getByLabel('Port name', { exact: true }).nth(1).fill('input_1');
  await page.getByRole('button', { name: 'Save draft', exact: true }).click();
  await expect(page.getByLabel('Validation issues')).toContainText(/duplicate/i);
  await page.getByLabel('Port name', { exact: true }).nth(1).fill('criteria');
  await page.getByLabel('JSON Schema', { exact: true }).first().fill('{"type":"imaginary"}');
  await page.getByRole('button', { name: 'Save draft', exact: true }).click();
  await expect(page.getByLabel('Validation issues')).toContainText(/schema/i);
  await page.getByLabel('JSON Schema', { exact: true }).first().fill('{"type":"string"}');
  await page.screenshot({ path: info.outputPath('agent-builder.png'), fullPage: true });
});
