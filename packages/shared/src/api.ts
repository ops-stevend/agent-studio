import { z } from 'zod';
import { IdSchema, UtcTimestampSchema } from '@swarm-studio/domain/common';
import { RunStateSchema } from '@swarm-studio/domain/lifecycle';

export const HealthResponseSchema = z.strictObject({
  status: z.literal('ok'),
  service: z.literal('swarm-studio'),
  timestamp: UtcTimestampSchema,
});
const CountSchema = z.number().int().nonnegative();
export const DashboardResponseSchema = z.strictObject({
  counts: z.strictObject({
    agents: CountSchema,
    swarms: CountSchema,
    runs: CountSchema,
    activeRuns: CountSchema,
    pendingApprovals: CountSchema,
    artifacts: CountSchema,
    workspaces: CountSchema,
  }),
  recentRuns: z
    .array(
      z.strictObject({
        id: IdSchema,
        swarmName: z.string(),
        state: RunStateSchema,
        createdAt: UtcTimestampSchema,
      }),
    )
    .max(10),
});
export const ApplicationSettingsSchema = z.strictObject({
  theme: z.enum(['dark', 'light']).default('dark'),
  snapToGrid: z.boolean().default(true),
  globalConcurrency: z.number().int().min(1).max(64).default(4),
  defaultWorkspaceId: IdSchema.nullable().default(null),
});
export const SettingsResponseSchema = z.strictObject({
  value: ApplicationSettingsSchema,
  revision: z.number().int().nonnegative(),
});
export const UpdateSettingsRequestSchema = z.strictObject({
  value: ApplicationSettingsSchema,
  expectedRevision: z.number().int().nonnegative(),
});
export type DashboardResponse = z.infer<typeof DashboardResponseSchema>;
export type ApplicationSettings = z.infer<typeof ApplicationSettingsSchema>;
export type SettingsResponse = z.infer<typeof SettingsResponseSchema>;
export type HealthResponse = z.infer<typeof HealthResponseSchema>;
