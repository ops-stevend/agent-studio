import { expect, test } from '@playwright/test';

function contrast(foreground: number[], background: number[]) {
  const luminance = (color: number[]) =>
    color
      .slice(0, 3)
      .map((channel) => {
        const value = channel / 255;
        return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
      })
      .reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index]!, 0);
  const a = luminance(foreground);
  const b = luminance(background);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

test('primary dialog labels meet text contrast in both themes', async ({ page }) => {
  await page.goto('/settings');
  await page.getByRole('button', { name: 'Dark', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Reset workspace layout' }).click();
  const confirm = page
    .getByRole('alertdialog')
    .getByRole('button', { name: 'Reset layout', exact: true });
  for (const theme of ['dark', 'light']) {
    await page.evaluate((value) => {
      document.documentElement.dataset.theme = value;
    }, theme);
    const colors = await confirm.evaluate((element) => {
      const style = getComputedStyle(element);
      return {
        foreground: style.color.match(/[\d.]+/g)!.map(Number),
        background: style.backgroundColor.match(/[\d.]+/g)!.map(Number),
      };
    });
    expect(contrast(colors.foreground, colors.background)).toBeGreaterThanOrEqual(4.5);
  }
});

test('all workspace destinations navigate and direct deep links load', async ({ page }) => {
  await page.goto('/');
  const navigation = page.getByRole('navigation', { name: 'Primary navigation' });
  const destinations = [
    ['Agent Library', '/agents'],
    ['Agent Builder', '/agents/new'],
    ['Swarm Library', '/swarms'],
    ['Swarm Studio', '/studio'],
    ['Tool Registry', '/tools'],
    ['Mission Control', '/mission-control'],
    ['Knowledge Hub', '/knowledge'],
    ['Settings', '/settings'],
  ] as const;
  for (const [label, path] of destinations) {
    await navigation.getByRole('link', { name: label, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`${path}$`));
    await expect(page.locator('main h1')).toBeVisible();
    await expect(
      page
        .getByRole('navigation', { name: 'Primary navigation' })
        .getByRole('link', { name: 'Agent Library', exact: true }),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: 'Go to anything', exact: true })).toBeVisible();
  }
  await page.reload();
  await expect(page.getByRole('heading', { name: /^Workspace settings/ })).toBeVisible();
});

test('inspector keyboard resizing and reset confirmation preserve accessible focus', async ({
  page,
}) => {
  await page.goto('/studio');
  await expect(page.getByText('Local API connected', { exact: true })).toBeVisible();
  await page.getByLabel('Swarm name', { exact: true }).fill(`Inspector test ${Date.now()}`);
  await page.getByRole('button', { name: 'Create swarm', exact: true }).click();
  const separator = page.getByRole('separator', { name: 'Resize node inspector' });
  await separator.focus();
  await page.keyboard.press('End');
  await expect(separator).toHaveAttribute('aria-valuenow', '520');
  await page.keyboard.press('Home');
  await expect(separator).toHaveAttribute('aria-valuenow', '240');
  const reset = page.getByRole('button', { name: 'Reset workspace layout' });
  await reset.click();
  const dialog = page.getByRole('alertdialog', { name: 'Reset workspace layout?' });
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
  await expect(reset).toBeFocused();
  await reset.click();
  await dialog.getByRole('button', { name: 'Reset layout', exact: true }).click();
  await expect(separator).toHaveAttribute('aria-valuenow', '320');
  await expect(page.getByRole('status', { name: 'Notifications' })).toContainText(
    'Workspace layout reset',
  );
});

test('command navigation, collapse, and console controls work', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Collapse navigation' }).click();
  await expect(page.getByRole('button', { name: 'Expand navigation' })).toBeVisible();
  await page.keyboard.press('Control+k');
  const search = page.getByRole('dialog', { name: 'Navigate workspace' });
  await expect(search).toBeVisible();
  await search.getByRole('textbox', { name: 'Search workspace destinations' }).fill('knowledge');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/knowledge$/);
  await expect(search).not.toBeVisible();
  await page.getByRole('button', { name: 'Close execution console' }).click();
  await expect(page.getByRole('region', { name: 'Execution console' })).not.toBeVisible();
  await page.getByRole('button', { name: /^Console/ }).click();
  await expect(page.getByRole('region', { name: 'Execution console' })).toBeVisible();
});

test('theme changes persist in the actual backend across reload', async ({ page, request }) => {
  const initial = await (await request.get('http://127.0.0.1:3001/api/settings')).json();
  const nextTheme = initial.value.theme === 'dark' ? 'light' : 'dark';
  await page.goto('/settings');
  await page
    .getByRole('button', { name: nextTheme === 'light' ? 'Light' : 'Dark', exact: true })
    .click();
  await expect(page.getByRole('status', { name: 'Notifications' })).toContainText('Settings saved');
  const saved = await (await request.get('http://127.0.0.1:3001/api/settings')).json();
  expect(saved.value.theme).toBe(nextTheme);
  expect(saved.revision).toBeGreaterThan(initial.revision);
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', nextTheme);
});

test('dashboard counts come from the API and common viewport sizes do not overflow', async ({
  page,
  request,
}, info) => {
  const actual = await (await request.get('http://127.0.0.1:3001/api/dashboard')).json();
  await page.goto('/');
  await expect(
    page.getByRole('region', { name: 'System connection' }).getByRole('status'),
  ).toContainText('Local API is online');
  await expect(
    page
      .getByRole('region', { name: 'Persisted workspace counts' })
      .getByRole('link', { name: /^Agents/ }),
  ).toContainText(String(actual.counts.agents));
  for (const width of [1440, 1280, 900, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    await expect(page.locator('main h1')).toBeVisible();
    await expect(
      page
        .getByRole('navigation', { name: 'Primary navigation' })
        .getByRole('link', { name: 'Agent Library', exact: true }),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: 'Go to anything', exact: true })).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    await page.screenshot({ path: info.outputPath(`shell-${width}.png`), fullPage: true });
  }
});
