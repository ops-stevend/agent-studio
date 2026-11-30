// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import { App } from '../src/App.js';
import { ToastProvider } from '../src/components/ui/index.js';
import { createQueryClient } from '../src/lib/queries.js';
import { useEditorStore } from '../src/stores/editor.js';

const settings = {
  value: { theme: 'dark', snapToGrid: true, globalConcurrency: 4, defaultWorkspaceId: null },
  revision: 0,
};
const dashboard = {
  counts: {
    agents: 7,
    swarms: 3,
    runs: 2,
    activeRuns: 1,
    pendingApprovals: 0,
    artifacts: 9,
    workspaces: 1,
  },
  recentRuns: [
    {
      id: 'run-a',
      swarmName: 'Published team',
      state: 'completed',
      createdAt: '2026-11-28T20:00:00.000Z',
    },
  ],
};
const health = { status: 'ok', service: 'swarm-studio', timestamp: '2026-11-28T20:00:00.000Z' };
const clients: ReturnType<typeof createQueryClient>[] = [];

beforeEach(() => {
  useEditorStore.getState().resetLayout();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string, options?: RequestInit) => {
      if (path === '/api/dashboard') return new Response(JSON.stringify(dashboard));
      if (path === '/api/health') return new Response(JSON.stringify(health));
      if (options?.method === 'PUT') {
        const body = JSON.parse(String(options.body));
        return new Response(JSON.stringify({ value: body.value, revision: 1 }));
      }
      return new Response(JSON.stringify(settings));
    }),
  );
});
afterEach(() => {
  cleanup();
  clients.splice(0).forEach((client) => client.clear());
  vi.unstubAllGlobals();
  localStorage.clear();
});

function renderApp(path = '/') {
  const client = createQueryClient();
  client.setDefaultOptions({ queries: { retry: false } });
  clients.push(client);
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <ToastProvider>
          <App />
        </ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('application shell', () => {
  it('renders validated backend counts and actual persisted history rather than example rows', async () => {
    renderApp();
    const counts = await screen.findByRole('region', { name: 'Persisted workspace counts' });
    expect(await within(counts).findByRole('link', { name: /Agents 7/ })).toBeVisible();
    expect(await screen.findByText('Published team')).toBeVisible();
    expect(await screen.findByText('Local API is online')).toBeVisible();
  });

  it('navigates to future modules with explicit availability and returns to settings', async () => {
    renderApp();
    const user = userEvent.setup();
    const navigation = screen.getByRole('navigation', { name: 'Primary navigation' });
    await user.click(within(navigation).getByRole('link', { name: 'Agent Library' }));
    expect(await screen.findByRole('heading', { name: /Agent Library/i, level: 1 })).toBeVisible();
    expect(screen.getAllByText(/not available|not implemented|coming/i).length).toBeGreaterThan(0);
    await user.click(within(navigation).getByRole('link', { name: 'Settings' }));
    expect(await screen.findByRole('heading', { name: /Workspace settings/i })).toBeVisible();
  });

  it('saves a real revisioned preference and applies its returned theme', async () => {
    renderApp('/settings');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Light' }));
    expect(await screen.findByText('Settings saved')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Light' })).toHaveAttribute('aria-pressed', 'true');
    expect(document.documentElement).toHaveAttribute('data-theme', 'light');
    expect(fetch).toHaveBeenCalledWith(
      '/api/settings',
      expect.objectContaining({
        method: 'PUT',
        body: expect.stringContaining('"expectedRevision":0'),
      }),
    );
  });
});
