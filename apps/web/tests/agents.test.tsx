// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AgentLibrary } from '../src/features/agents/AgentLibrary.js';
import { AgentBuilder } from '../src/features/agents/AgentBuilder.js';
import { emptyAgent, movePort, newPort } from '../src/features/agents/form.js';

const catalog = {
  runtimes: [
    {
      id: 'custom',
      name: 'Custom configuration',
      description: 'Metadata only',
      executionAvailable: false,
      unavailableReason: 'Execution is not available.',
      configSchema: {},
      supports: { model: true, workspace: true, persistentSessions: false },
    },
  ],
  tools: [],
  credentialReferences: [],
  workspaces: [],
  presets: [{ id: 'text', name: 'Text', schema: { type: 'string' } }],
};
const clients: QueryClient[] = [];
function renderBuilder(path = '/agents/new') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  clients.push(client);
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/agents" element={<h1>Library destination</h1>} />
          <Route path="/agents/new" element={<AgentBuilder />} />
          <Route path="/agents/:id" element={<AgentBuilder />} />
          <Route path="/agents/:id/versions/:versionId" element={<AgentBuilder />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
beforeEach(() =>
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify(catalog))),
  ),
);
afterEach(() => {
  cleanup();
  clients.splice(0).forEach((client) => client.clear());
  vi.unstubAllGlobals();
});

describe('agent builder', () => {
  it('starts with an empty editable identity and preserves malformed schema buffers across tabs', async () => {
    const user = userEvent.setup();
    renderBuilder();
    expect(screen.getByLabelText('Agent name')).toHaveValue('');
    expect(screen.getByLabelText('System instructions')).toHaveValue('');
    await user.type(screen.getByLabelText('Agent name'), 'Botany specialist');
    await user.click(screen.getByRole('tab', { name: 'Ports' }));
    await user.click(screen.getByRole('button', { name: 'Add input' }));
    const portName = screen.getByLabelText('Port name');
    await user.clear(portName);
    await user.type(portName, 'specimen');
    const schema = screen.getByLabelText('JSON Schema');
    await user.clear(schema);
    await user.type(schema, '{{broken', { skipClick: true });
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeDisabled();
    await user.click(screen.getByRole('tab', { name: 'Identity' }));
    expect(screen.getByLabelText('Agent name')).toHaveValue('Botany specialist');
    await user.click(screen.getByRole('tab', { name: 'Ports' }));
    expect(screen.getByLabelText('JSON Schema')).toHaveValue('{broken');
    expect(screen.getByLabelText('Port name')).toHaveValue('specimen');
  });
  it('confirms link navigation away from dirty edits and lets users cancel', async () => {
    const user = userEvent.setup();
    renderBuilder();
    await user.type(screen.getByLabelText('Agent name'), 'Unsaved idea');
    await user.click(screen.getByRole('link', { name: 'Agent library' }));
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('Leave unsaved changes?');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByLabelText('Agent name')).toHaveValue('Unsaved idea');
    await user.click(screen.getByRole('link', { name: 'Agent library' }));
    await user.click(screen.getByRole('button', { name: 'Discard changes and leave' }));
    expect(await screen.findByRole('heading', { name: 'Library destination' })).toBeInTheDocument();
  });
  it('preserves unsaved edits after a stale revision conflict', async () => {
    const user = userEvent.setup();
    const value = {
      ...emptyAgent(),
      id: 'saved-agent',
      name: 'Original',
      systemInstructions: 'Help with plants.',
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async (path: string, options?: RequestInit) => {
        if (path === '/api/agent-catalog') return new Response(JSON.stringify(catalog));
        if (path.includes('/versions?'))
          return new Response(JSON.stringify({ items: [], nextCursor: null }));
        if (path === '/api/agents/validate')
          return new Response(JSON.stringify({ valid: true, diagnostics: [] }));
        if (options?.method === 'PUT')
          return new Response(
            JSON.stringify({ error: { code: 'conflict', message: 'Revision mismatch' } }),
            { status: 409 },
          );
        return new Response(JSON.stringify({ value, revision: 2, archivedAt: null }));
      }),
    );
    renderBuilder('/agents/saved-agent');
    const name = await screen.findByLabelText('Agent name');
    await user.clear(name);
    await user.type(name, 'My unsaved work');
    await user.click(screen.getByRole('button', { name: 'Save draft' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Your edits are preserved');
    expect(screen.getByLabelText('Agent name')).toHaveValue('My unsaved work');
  });
  it('shows published versions read only with an explicit new draft action', async () => {
    const draft = emptyAgent();
    const rest = { ...draft };
    Reflect.deleteProperty(rest, 'revision');
    const value = {
      ...rest,
      name: 'Published agent',
      state: 'published',
      versionId: 'v1',
      publishedAt: new Date().toISOString(),
      systemInstructions: 'Research plants.',
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async (path: string) =>
          new Response(
            JSON.stringify(
              path === '/api/agent-catalog'
                ? catalog
                : path.includes('/versions?')
                  ? { items: [value], nextCursor: null }
                  : { value, revision: 3, archivedAt: null },
            ),
          ),
      ),
    );
    renderBuilder(`/agents/${value.id}/versions/v1`);
    expect(await screen.findByLabelText('Agent name')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Create new draft' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Save draft' })).not.toBeInTheDocument();
  });
  it('keeps stable port identities while renaming and reordering', () => {
    const first = newPort('input', []);
    const second = newPort('input', [first]);
    const renamed = { ...first, name: 'renamed' };
    const reordered = movePort([renamed, second], 0, 1);
    expect(reordered.map((port) => port.id)).toEqual([second.id, first.id]);
    expect(reordered[1]?.name).toBe('renamed');
  });
});

describe('agent library', () => {
  it('omits empty optional filters and sends selected filters to the server', async () => {
    const user = userEvent.setup();
    const requests: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (path: string) => {
        requests.push(path);
        if (path === '/api/agent-catalog') return new Response(JSON.stringify(catalog));
        const url = new URL(path, 'http://localhost');
        for (const name of ['search', 'tag', 'state', 'runtimeId', 'cursor']) {
          if (url.searchParams.has(name) && !url.searchParams.get(name))
            return new Response(JSON.stringify({ error: 'Empty filter' }), { status: 400 });
        }
        return new Response(JSON.stringify({ items: [], nextCursor: null }));
      }),
    );
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    clients.push(client);
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <AgentLibrary />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(await screen.findByText('Space for your next idea')).toBeInTheDocument();
    const initial = new URL(
      requests.find((path) => path.startsWith('/api/agents?'))!,
      'http://localhost',
    );
    expect([...initial.searchParams.entries()]).toEqual([
      ['includeArchived', 'false'],
      ['limit', '24'],
    ]);
    await user.selectOptions(screen.getByLabelText('State'), 'draft');
    expect(await screen.findByText('Space for your next idea')).toBeInTheDocument();
    expect(
      requests.some(
        (path) => new URL(path, 'http://localhost').searchParams.get('state') === 'draft',
      ),
    ).toBe(true);
  });
});
