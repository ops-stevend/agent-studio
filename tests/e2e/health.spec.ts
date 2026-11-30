import { expect, test } from '@playwright/test';

test.beforeEach(async ({ request }) => {
  // Readiness includes the API; Vite may begin listening before Fastify does.
  await expect(async () => {
    const response = await request.get('http://127.0.0.1:3001/api/health');
    expect(response.status()).toBe(200);
  }).toPass({ timeout: 10_000 });
});

test('displays health returned by the real backend', async ({ page }) => {
  const payloads: unknown[] = [];
  page.on('response', (response) => {
    if (new URL(response.url()).pathname !== '/api/health' || response.status() !== 200) return;
    // React StrictMode cancels its first effect in development. Observe completed
    // response bodies, rather than selecting a response that may still be aborted.
    void response
      .json()
      .then((payload: unknown) => payloads.push(payload))
      .catch(() => {});
  });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /^Workspace overview/ })).toBeVisible();
  const system = page.getByRole('region', { name: 'System connection' });
  await expect(system.getByRole('status')).toContainText('Local API is online');
  await expect(system.getByText('swarm-studio', { exact: true })).toBeVisible();
  await expect(async () => {
    const timestamp = await system.locator('time').getAttribute('datetime');
    expect(timestamp).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    expect(payloads).toContainEqual({ status: 'ok', service: 'swarm-studio', timestamp });
  }).toPass();
});

test('reports intercepted network failure and recovers on retry', async ({ page }) => {
  // This case simulates network failure; it is separate from the live API check.
  await page.route('**/api/health', (route) => route.abort('connectionrefused'));
  await page.goto('/');

  const system = page.getByRole('region', { name: 'System connection' });
  await expect(system.getByRole('status')).toContainText('Unable to reach the local API');
  await expect(system.locator('time')).toHaveCount(0);

  await page.unroute('**/api/health');
  await system.getByRole('button', { name: 'Retry connection' }).click();
  await expect(system.getByRole('status')).toContainText('Local API is online');
  await expect(system.locator('time')).toBeVisible();
});
