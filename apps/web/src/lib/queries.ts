import { QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  DashboardResponseSchema,
  HealthResponseSchema,
  SettingsResponseSchema,
  UpdateSettingsRequestSchema,
  type ApplicationSettings,
} from '@swarm-studio/shared';
import { apiRequest, ApiError } from './api.js';

export function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 10_000,
        refetchOnWindowFocus: false,
        retry: (failures, error) =>
          failures < 1 && !(error instanceof ApiError && error.status >= 400 && error.status < 500),
      },
      mutations: { retry: false },
    },
  });
}
export const queryKeys = {
  dashboard: ['dashboard'] as const,
  health: ['health'] as const,
  settings: ['settings'] as const,
};
export function useDashboardQuery() {
  return useQuery({
    queryKey: queryKeys.dashboard,
    queryFn: ({ signal }) => apiRequest('/api/dashboard', DashboardResponseSchema, { signal }),
  });
}
export function useHealthQuery() {
  return useQuery({
    queryKey: queryKeys.health,
    queryFn: ({ signal }) => apiRequest('/api/health', HealthResponseSchema, { signal }),
    retry: false,
  });
}
export function useSettingsQuery() {
  return useQuery({
    queryKey: queryKeys.settings,
    queryFn: ({ signal }) => apiRequest('/api/settings', SettingsResponseSchema, { signal }),
  });
}
export function useUpdateSettingsMutation() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: { value: ApplicationSettings; expectedRevision: number }) =>
      apiRequest('/api/settings', SettingsResponseSchema, {
        method: 'PUT',
        body: UpdateSettingsRequestSchema.parse(input),
      }),
    onSuccess: (value) => {
      client.setQueryData(queryKeys.settings, value);
    },
  });
}
