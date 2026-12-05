import { z } from 'zod';
import {
  IdSchema,
  JsonObjectSchema,
  JsonValueSchema,
  MessageTypeSchema,
  ArtifactReferenceSchema,
  type JsonObject,
  type RuntimeConfigurationSchema,
} from './common.js';
import type { PublishedAgentDefinition } from './definitions.js';
import type { RuntimeExecutor, RuntimeInvocation, RuntimeResult } from './runtime-executor.js';
import { checkJsonBounds } from './json-bounds.js';
import { OrchestrationActionSchema } from './orchestration-actions.js';
import {
  RuntimeDiagnosticSchema,
  RuntimeUsageSchema,
  type RuntimeDiagnostic,
  type RuntimeUsage,
  type RuntimeManagedSession,
  type RuntimeMetadata,
} from './runtime-metadata.js';
export * from './runtime-metadata.js';

export interface RuntimeLifecycleContext {
  runId: string;
  sessionId: string;
  agent: PublishedAgentDefinition;
  signal: AbortSignal;
}
export interface RuntimeConfigurationValidation {
  valid: boolean;
  diagnostics: RuntimeDiagnostic[];
}
export interface RuntimeAvailability {
  available: boolean;
  diagnostics: RuntimeDiagnostic[];
}
export interface RuntimeAuthentication {
  status: 'not_required' | 'authenticated' | 'unavailable';
  diagnostics: RuntimeDiagnostic[];
}
/** Browser-safe contracts only; implementations and SDKs belong to runtimes. */
export interface RuntimeAdapter extends RuntimeExecutor {
  version: string;
  metadata: RuntimeMetadata;
  validateConfiguration(
    configuration: z.infer<typeof RuntimeConfigurationSchema>,
  ): RuntimeConfigurationValidation;
  checkAvailability(context: RuntimeLifecycleContext): Promise<RuntimeAvailability>;
  checkAuthentication(context: RuntimeLifecycleContext): Promise<RuntimeAuthentication>;
  createSession(context: RuntimeLifecycleContext): Promise<RuntimeManagedSession>;
  resumeSession?(
    context: RuntimeLifecycleContext,
    session: RuntimeManagedSession,
  ): Promise<RuntimeManagedSession>;
  disposeSession(context: RuntimeLifecycleContext, session: RuntimeManagedSession): Promise<void>;
  executeStream?(input: RuntimeInvocation): AsyncIterable<RuntimeExecutionEvent>;
  cancel?(context: RuntimeLifecycleContext, session: RuntimeManagedSession): Promise<void>;
  getUsage?(
    context: RuntimeLifecycleContext,
    session: RuntimeManagedSession,
  ): Promise<RuntimeUsage>;
}
export const RuntimeResultMetadataSchema = z.strictObject({
  artifacts: z.array(ArtifactReferenceSchema).max(256).optional(),
  summary: z.string().max(16_384).optional(),
  usage: RuntimeUsageSchema.optional(),
  /** Must equal the adapter-owned lifecycle binding; never accepts a new binding. */
  providerSessionId: z.string().min(1).max(2048).optional(),
  diagnostics: z.array(RuntimeDiagnosticSchema).max(128).optional(),
});
export const RuntimeResultSchema = RuntimeResultMetadataSchema.extend({
  outputs: JsonObjectSchema,
  messages: z
    .array(
      z.strictObject({
        recipientNodeId: IdSchema,
        type: MessageTypeSchema,
        payload: JsonValueSchema,
      }),
    )
    .max(1000)
    .optional(),
  completion: z.enum(['completed', 'waiting_for_input']),
  actions: z.array(OrchestrationActionSchema).max(1000).optional(),
});
/** Informational only: no partial event authorizes an engine effect. */
export const RuntimeExecutionEventSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('text_delta'), text: z.string().max(16_384) }),
  z.strictObject({ type: z.literal('diagnostic'), diagnostic: RuntimeDiagnosticSchema }),
  z.strictObject({ type: z.literal('usage'), usage: RuntimeUsageSchema }),
  z.strictObject({ type: z.literal('result'), result: RuntimeResultSchema }),
]);
export type RuntimeExecutionEvent =
  | { type: 'text_delta'; text: string }
  | { type: 'diagnostic'; diagnostic: RuntimeDiagnostic }
  | { type: 'usage'; usage: RuntimeUsage }
  | { type: 'result'; result: RuntimeResult };
export function validateRuntimeResult(value: unknown): RuntimeResult {
  if (checkJsonBounds(value, 1_048_576).length)
    throw new Error('Runtime result exceeds JSON bounds');
  return RuntimeResultSchema.parse(value);
}
export type RuntimeResultMetadata = z.infer<typeof RuntimeResultMetadataSchema>;
/** Strict metadata validation with a total bound before recursive schema parsing. */
export function validateRuntimeResultMetadata(value: unknown): RuntimeResultMetadata {
  if (checkJsonBounds(value, 131_072).length)
    throw new Error('Runtime metadata exceeds JSON bounds');
  return RuntimeResultMetadataSchema.parse(value);
}
export const RuntimeWorkspaceContextSchema = z.strictObject({
  workspaceId: IdSchema,
  /** Trusted host-resolved root, never taken from provider output. */
  rootPath: z.string().min(1).max(4096),
  writable: z.boolean(),
  metadata: JsonObjectSchema.optional(),
});
export type RuntimeWorkspaceContext = z.infer<typeof RuntimeWorkspaceContextSchema>;
export interface RuntimeCommunicationDestination {
  nodeId: string;
  sessionId: string;
  messageTypes: import('./common.js').MessageType[];
}
export type RuntimeAllowedTool = z.infer<typeof import('./common.js').ToolGrantSchema>;
export type RuntimeTaskContext = JsonObject;
