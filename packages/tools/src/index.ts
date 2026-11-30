import { z } from 'zod';
import { IdSchema, JsonSchemaSchema } from '@swarm-studio/domain/common';

/** Describes grants for editing; never supplies an executor or authorizes an action. */
export const ToolDescriptorSchema = z.strictObject({
  id: IdSchema,
  version: z.string().min(1),
  name: z.string().min(1),
  description: z.string(),
  executionAvailable: z.literal(false),
  unavailableReason: z.string().min(1),
  resourcePermissionsSchema: JsonSchemaSchema,
});
export type ToolDescriptor = z.infer<typeof ToolDescriptorSchema>;

/** No integrations are registered before SWARM-014. */
export function createDefaultToolCatalog(): ToolDescriptor[] {
  return [];
}
