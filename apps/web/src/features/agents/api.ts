import { useQuery } from '@tanstack/react-query';
import {
  AgentResourceSchema,
  AgentListResponseSchema,
  AgentCatalogResponseSchema,
  AgentVersionsResponseSchema,
  AgentValidationResponseSchema,
} from '@swarm-studio/shared/agent-api';
import { apiRequest } from '../../lib/api.js';

export const agentApi = {
  resource: (id: string, versionId?: string) =>
    apiRequest(
      `/api/agents/${encodeURIComponent(id)}${versionId ? `/versions/${encodeURIComponent(versionId)}` : ''}`,
      AgentResourceSchema,
    ),
  save: (id: string | undefined, value: unknown, expectedRevision: number) =>
    apiRequest(id ? `/api/agents/${encodeURIComponent(id)}` : '/api/agents', AgentResourceSchema, {
      method: id ? 'PUT' : 'POST',
      body: id ? { value, expectedRevision } : { value },
    }),
  action: (id: string, action: string, body: unknown) =>
    apiRequest(`/api/agents/${encodeURIComponent(id)}/${action}`, AgentResourceSchema, {
      method: 'POST',
      body,
    }),
  import: (serialized: string) =>
    apiRequest('/api/agents/import', AgentResourceSchema, { method: 'POST', body: { serialized } }),
  validate: (value: unknown) =>
    apiRequest('/api/agents/validate', AgentValidationResponseSchema, {
      method: 'POST',
      body: { value },
    }),
  validatePort: (port: unknown, example?: unknown) =>
    apiRequest('/api/agents/validate-port', AgentValidationResponseSchema, {
      method: 'POST',
      body: { port, ...(example === undefined ? {} : { example }) },
    }),
};
export const useCatalog = () =>
  useQuery({
    queryKey: ['agent-catalog'],
    queryFn: ({ signal }) =>
      apiRequest('/api/agent-catalog', AgentCatalogResponseSchema, { signal }),
  });
export const useAgent = (id?: string, versionId?: string) =>
  useQuery({
    queryKey: ['agents', id, versionId],
    queryFn: () => agentApi.resource(id!, versionId),
    enabled: Boolean(id),
  });
export const useVersions = (id?: string, cursor = '') =>
  useQuery({
    queryKey: ['agent-versions', id, cursor],
    queryFn: () =>
      apiRequest(
        `/api/agents/${encodeURIComponent(id!)}/versions?limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`,
        AgentVersionsResponseSchema,
      ),
    enabled: Boolean(id),
  });
export const useAgents = (filters: URLSearchParams) =>
  useQuery({
    queryKey: ['agents', filters.toString()],
    queryFn: ({ signal }) =>
      apiRequest(`/api/agents?${filters}`, AgentListResponseSchema, { signal }),
  });
export const exportUrl = (id: string, versionId?: string) =>
  `/api/agents/${encodeURIComponent(id)}/export${versionId ? `?versionId=${encodeURIComponent(versionId)}` : ''}`;
