import { useQuery } from '@tanstack/react-query';
import {
  SwarmResourceSchema,
  SwarmListResponseSchema,
  SwarmVersionsResponseSchema,
} from '@swarm-studio/shared/swarm-api';
import { apiRequest } from '../../lib/api.js';

export const swarmApi = {
  action: (id: string, action: string, body: unknown) =>
    apiRequest(`/api/swarms/${encodeURIComponent(id)}/${action}`, SwarmResourceSchema, {
      method: 'POST',
      body,
    }),
  import: (serialized: string) =>
    apiRequest('/api/swarms/import', SwarmResourceSchema, { method: 'POST', body: { serialized } }),
};
export const useSwarms = (filters: URLSearchParams) =>
  useQuery({
    queryKey: ['swarms', filters.toString()],
    queryFn: ({ signal }) =>
      apiRequest(`/api/swarms?${filters}`, SwarmListResponseSchema, { signal }),
  });
export const exportUrl = (id: string) => `/api/swarms/${encodeURIComponent(id)}/export`;
export const useSwarmVersions = (id?: string, cursor = '') =>
  useQuery({
    queryKey: ['swarm-versions', id, cursor],
    queryFn: ({ signal }) =>
      apiRequest(
        `/api/swarms/${encodeURIComponent(id!)}/versions?${new URLSearchParams({ limit: '24', ...(cursor ? { cursor } : {}) })}`,
        SwarmVersionsResponseSchema,
        { signal },
      ),
    enabled: Boolean(id),
  });
