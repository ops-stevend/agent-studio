import { useQuery } from '@tanstack/react-query';
import {
  SwarmEditorResponseSchema,
  SwarmResourceSchema,
  SwarmValidationResponseSchema,
} from '@swarm-studio/shared/swarm-api';
import {
  AgentListResponseSchema,
  AgentVersionsResponseSchema,
} from '@swarm-studio/shared/agent-api';
import { apiRequest } from '../../lib/api.js';
import type { SwarmDefinition } from '@swarm-studio/domain';
export const studioApi = {
  save: (id: string, value: SwarmDefinition, expectedRevision: number) =>
    apiRequest(`/api/swarms/${encodeURIComponent(id)}`, SwarmResourceSchema, {
      method: 'PUT',
      body: { value, expectedRevision },
    }),
  create: (value: SwarmDefinition) =>
    apiRequest('/api/swarms', SwarmResourceSchema, { method: 'POST', body: { value } }),
  action: (id: string, action: string, body: unknown) =>
    apiRequest(`/api/swarms/${encodeURIComponent(id)}/${action}`, SwarmResourceSchema, {
      method: 'POST',
      body,
    }),
  validate: (value: SwarmDefinition) =>
    apiRequest('/api/swarms/validate', SwarmValidationResponseSchema, {
      method: 'POST',
      body: { value },
    }),
};
export const useSwarmEditor = (id?: string, versionId?: string) =>
  useQuery({
    queryKey: ['swarm-editor', id, versionId],
    queryFn: ({ signal }) =>
      apiRequest(
        `/api/swarms/${encodeURIComponent(id!)}/editor${versionId ? `?versionId=${encodeURIComponent(versionId)}` : ''}`,
        SwarmEditorResponseSchema,
        { signal },
      ),
    enabled: Boolean(id),
  });
export const usePublishedAgents = (search: string, cursor = '') =>
  useQuery({
    queryKey: ['studio-agents', search, cursor],
    queryFn: ({ signal }) =>
      apiRequest(
        `/api/swarm-agent-library?${new URLSearchParams({ limit: '100', ...(search ? { search } : {}), ...(cursor ? { cursor } : {}) })}`,
        AgentListResponseSchema,
        { signal },
      ),
  });
export const useUpgradeVersions = (id?: string, cursor = '') =>
  useQuery({
    queryKey: ['studio-agent-versions', id, cursor],
    queryFn: () =>
      apiRequest(
        `/api/agents/${encodeURIComponent(id!)}/versions?limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`,
        AgentVersionsResponseSchema,
      ),
    enabled: Boolean(id),
  });
