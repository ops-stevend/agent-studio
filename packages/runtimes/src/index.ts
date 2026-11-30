import { z } from 'zod';
import { IdSchema, JsonSchemaSchema } from '@swarm-studio/domain/common';

/** Configuration metadata only. Execution adapters arrive in SWARM-011–013. */
export const RuntimeDescriptorSchema = z.strictObject({
  id: IdSchema,
  name: z.string().min(1),
  description: z.string(),
  executionAvailable: z.literal(false),
  unavailableReason: z.string().min(1),
  configSchema: JsonSchemaSchema,
  supports: z.strictObject({
    model: z.boolean(),
    workspace: z.boolean(),
    persistentSessions: z.boolean(),
  }),
  reasoningSchema: JsonSchemaSchema.optional(),
});
export type RuntimeDescriptor = z.infer<typeof RuntimeDescriptorSchema>;

export function createDefaultRuntimeCatalog(): RuntimeDescriptor[] {
  return [
    RuntimeDescriptorSchema.parse({
      id: 'custom',
      name: 'Custom configuration',
      description: 'Provider-independent configuration profile for an agent definition.',
      executionAvailable: false,
      unavailableReason: 'Runtime execution adapters are not implemented yet.',
      configSchema: { type: 'object', additionalProperties: true },
      supports: { model: true, workspace: true, persistentSessions: true },
    }),
  ];
}
