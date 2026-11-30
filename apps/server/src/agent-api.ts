import { randomUUID } from 'node:crypto';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { FastifyInstance } from 'fastify';
import type { Logger } from 'pino';
import { z } from 'zod';
import {
  DefinitionRepository,
  ConflictError,
  NotFoundError,
  ValidationError,
  type DatabaseContext,
} from '@swarm-studio/database';
import {
  checkJsonBounds,
  deserializeEntity,
  serializeEntity,
  parseEntity,
  IdSchema,
  PortDefinitionSchema,
  validatePayload,
  type AgentDefinition,
} from '@swarm-studio/domain';
import {
  AgentCatalogSchema,
  CreateAgentRequestSchema,
  UpdateAgentRequestSchema,
  RevisionRequestSchema,
  DraftFromVersionRequestSchema,
  AgentImportRequestSchema,
  ValidatePortRequestSchema,
  validateAgentConfiguration,
  createPortPresets,
  type AgentCatalog,
  type AgentDiagnostic,
} from '@swarm-studio/shared/agent-api';
import { createDefaultRuntimeCatalog } from '@swarm-studio/runtimes';
import { createDefaultToolCatalog } from '@swarm-studio/tools';

const pageQuery = z.strictObject({
  limit: z.coerce.number().int().min(1).max(100).optional(),
  cursor: IdSchema.optional(),
});
const listQuery = pageQuery.extend({
  search: z.string().max(200).optional(),
  tag: z.string().max(200).optional(),
  state: z.enum(['draft', 'published']).optional(),
  runtimeId: IdSchema.optional(),
  includeArchived: z
    .enum(['true', 'false'])
    .transform((value) => value === 'true')
    .optional(),
});
const diagnostic = (code: string, path: string, message: string) => ({
  severity: 'error' as const,
  code,
  path,
  message,
});
class InvalidAgentError extends Error {
  constructor(
    readonly diagnostics: AgentDiagnostic[] = [
      diagnostic(
        'agent.invalid',
        '',
        'Agent configuration is invalid. Check the highlighted fields.',
      ),
    ],
  ) {
    super('Invalid agent');
  }
}
function bounded(value: unknown, bytes = 4_194_304) {
  const diagnostics = checkJsonBounds(value, bytes);
  if (diagnostics.length) throw new InvalidAgentError(diagnostics);
}
function freshDraft(source: AgentDefinition): AgentDefinition {
  const fields = { ...source };
  Reflect.deleteProperty(fields, 'publishedAt');
  const now = new Date().toISOString();
  return parseEntity('agent_definition', {
    ...fields,
    id: randomUUID(),
    state: 'draft',
    versionId: null,
    revision: 0,
    metadata: { createdAt: now, updatedAt: now },
  });
}

/** Configuration metadata only: these routes never instantiate or invoke runtime adapters. */
export async function registerAgentApi(
  app: FastifyInstance<Server, IncomingMessage, ServerResponse, Logger>,
  database?: DatabaseContext,
  catalogOverrides?: Partial<AgentCatalog>,
) {
  await app.register(async (routes) => {
    routes.addHook('onRequest', async (_request, reply) => {
      reply.header('Cache-Control', 'no-store');
      if (!database)
        return reply.code(503).send({
          error: {
            code: 'DATABASE_UNAVAILABLE',
            message: 'Application database is unavailable.',
          },
        });
    });
    routes.setErrorHandler((error, _request, reply) => {
      if (error instanceof ConflictError)
        return reply.code(409).send({
          error: { code: 'REVISION_CONFLICT', message: 'Agent changed. Reload and try again.' },
        });
      if (error instanceof NotFoundError)
        return reply
          .code(404)
          .send({ error: { code: 'NOT_FOUND', message: 'Agent or version was not found.' } });
      if (error instanceof InvalidAgentError)
        return reply.code(400).send({
          error: {
            code: 'INVALID_AGENT',
            message: 'Agent configuration is invalid.',
            diagnostics: error.diagnostics,
          },
        });
      if (
        error instanceof z.ZodError ||
        error instanceof ValidationError ||
        error instanceof SyntaxError ||
        (typeof error === 'object' &&
          error !== null &&
          'statusCode' in error &&
          (error.statusCode === 400 || error.statusCode === 413))
      ) {
        // Zod/domain messages can contain submitted identifiers or schema constants: do not echo them.
        const diagnostics =
          error instanceof z.ZodError
            ? error.issues.map((issue) =>
                diagnostic(
                  issue.code,
                  `/${issue.path.map(String).join('/')}`,
                  'Invalid field. Check its type, required value, uniqueness, or schema.',
                ),
              )
            : [];
        return reply.code(400).send({
          error: { code: 'INVALID_REQUEST', message: 'Request is invalid.', diagnostics },
        });
      }
      return reply.code(500).send({
        error: { code: 'INTERNAL_ERROR', message: 'The request could not be completed.' },
      });
    });
    const repo = () => new DefinitionRepository(database!);
    const catalog = (): AgentCatalog => {
      const credentials = database!.sqlite
        .prepare(
          "SELECT json_extract(value, '$.id') AS id, json_extract(value, '$.provider') AS provider, json_extract(value, '$.label') AS label FROM credential_references ORDER BY id",
        )
        .all();
      const workspaces = database!.sqlite
        .prepare(
          "SELECT json_extract(value, '$.id') AS id, json_extract(value, '$.name') AS name FROM workspaces ORDER BY id",
        )
        .all();
      return AgentCatalogSchema.parse({
        runtimes: createDefaultRuntimeCatalog(),
        tools: createDefaultToolCatalog(),
        presets: createPortPresets(),
        ...catalogOverrides,
        credentialReferences: credentials,
        workspaces,
      });
    };
    function validate(value: unknown): AgentDefinition {
      bounded(value);
      let agent: AgentDefinition;
      try {
        agent = parseEntity('agent_definition', value);
      } catch (error) {
        if (error instanceof z.ZodError) throw error;
        throw new InvalidAgentError();
      }
      const diagnostics = validateAgentConfiguration(agent, catalog());
      if (diagnostics.some((item) => item.severity === 'error'))
        throw new InvalidAgentError(diagnostics.filter((item) => item.severity === 'error'));
      return agent;
    }
    // Block historical unsafe configuration as well as rejecting new unsafe writes.
    function safe<T extends AgentDefinition>(value: T): T {
      const issues = validateAgentConfiguration(value, catalog());
      if (issues.some((item) => item.code === 'runtime.credential_material'))
        throw new InvalidAgentError([
          diagnostic(
            'runtime.secret',
            '/runtime/configuration',
            'Stored runtime configuration contains credential material. Remove inline credentials before accessing this agent.',
          ),
        ]);
      return value;
    }
    function resource(id: string, includeArchived = false) {
      const record = repo().getAgentRecord(id, includeArchived);
      return { ...record, value: safe(record.value) };
    }
    const params = (raw: unknown) => z.object({ id: IdSchema }).parse(raw);
    routes.get('/api/agent-catalog', async () => catalog());
    routes.get('/api/agents', async (request) => {
      const query = listQuery.parse(request.query);
      return database!.transaction(() => {
        const page = repo().listAgents(query);
        return {
          ...page,
          items: page.items.map((value) => resource(value.id, query.includeArchived)),
        };
      });
    });
    routes.post('/api/agents', { bodyLimit: 4_194_304 }, async (request, reply) => {
      bounded(request.body);
      const { value } = CreateAgentRequestSchema.parse(request.body);
      const draft = freshDraft(validate(value));
      repo().createAgent(draft);
      return reply.code(201).send(resource(draft.id));
    });
    routes.post('/api/agents/import', { bodyLimit: 8_388_608 }, async (request, reply) => {
      bounded(request.body, 8_388_608);
      const { serialized } = AgentImportRequestSchema.parse(request.body);
      let source: AgentDefinition;
      try {
        source = deserializeEntity('agent_definition', serialized);
      } catch {
        throw new InvalidAgentError([
          diagnostic(
            'import.envelope',
            '/serialized',
            'Expected a supported swarm-studio agent JSON envelope within entity limits.',
          ),
        ]);
      }
      const draft = freshDraft(validate(source));
      repo().createAgent(draft);
      return reply.code(201).send(resource(draft.id));
    });
    routes.post('/api/agents/validate', { bodyLimit: 4_194_304 }, async (request) => {
      bounded(request.body);
      const { value } = z.strictObject({ value: z.unknown() }).parse(request.body);
      const agent = validate(value);
      return { valid: true, diagnostics: validateAgentConfiguration(agent, catalog()) };
    });
    routes.post('/api/agents/validate-port', async (request) => {
      bounded(request.body);
      const body = ValidatePortRequestSchema.parse(request.body);
      const port = PortDefinitionSchema.parse(body.port);
      const diagnostics = Object.hasOwn(body, 'example')
        ? validatePayload(port.schema, body.example)
        : [];
      return { valid: diagnostics.length === 0, diagnostics };
    });
    routes.get('/api/agents/:id', async (request) => resource(params(request.params).id, true));
    routes.put('/api/agents/:id', { bodyLimit: 4_194_304 }, async (request) => {
      bounded(request.body);
      const { id } = params(request.params);
      const { value, expectedRevision } = UpdateAgentRequestSchema.parse(request.body);
      if (value.id !== id)
        throw new InvalidAgentError([
          diagnostic('agent.id', '/value/id', 'Agent ID must match the requested agent.'),
        ]);
      repo().updateAgent(validate(value), expectedRevision);
      return resource(id);
    });
    routes.post('/api/agents/:id/publish', async (request) => {
      const { id } = params(request.params);
      const { expectedRevision } = RevisionRequestSchema.parse(request.body);
      return database!.transaction(() => {
        validate(resource(id).value);
        repo().publishAgent(id, expectedRevision);
        return resource(id);
      });
    });
    routes.post('/api/agents/:id/draft', async (request) => {
      const { id } = params(request.params);
      const { versionId, expectedRevision } = DraftFromVersionRequestSchema.parse(request.body);
      return database!.transaction(() => {
        safe(repo().getAgentVersion(id, versionId) as AgentDefinition);
        repo().editPublishedAgent(id, versionId, expectedRevision);
        return resource(id);
      });
    });
    routes.post('/api/agents/:id/duplicate', async (request, reply) => {
      const { id } = params(request.params);
      const { expectedRevision } = RevisionRequestSchema.parse(request.body);
      const result = database!.transaction(() => {
        const record = resource(id);
        if (record.revision !== expectedRevision) throw new ConflictError('Stale revision');
        const draft = freshDraft(validate(record.value));
        repo().createAgent(draft);
        return resource(draft.id);
      });
      return reply.code(201).send(result);
    });
    routes.post('/api/agents/:id/archive', async (request) => {
      const { id } = params(request.params);
      const { expectedRevision } = RevisionRequestSchema.parse(request.body);
      return database!.transaction(() => {
        repo().archiveAgent(id, expectedRevision);
        return resource(id, true);
      });
    });
    routes.get('/api/agents/:id/versions', async (request) => {
      const page = repo().listAgentVersions(
        params(request.params).id,
        pageQuery.parse(request.query),
      );
      return { ...page, items: page.items.map((value) => safe(value as AgentDefinition)) };
    });
    routes.get('/api/agents/:id/versions/:versionId', async (request) => {
      const { id, versionId } = z
        .strictObject({ id: IdSchema, versionId: IdSchema })
        .parse(request.params);
      return {
        ...resource(id, true),
        value: safe(repo().getAgentVersion(id, versionId) as AgentDefinition),
      };
    });
    routes.get('/api/agents/:id/export', async (request, reply) => {
      const { id } = params(request.params);
      const { versionId } = z.strictObject({ versionId: IdSchema.optional() }).parse(request.query);
      const value = versionId
        ? safe(repo().getAgentVersion(id, versionId) as AgentDefinition)
        : resource(id, true).value;
      reply
        .header('Content-Disposition', `attachment; filename="agent-${id}.json"`)
        .type('application/json');
      return serializeEntity('agent_definition', value);
    });
  });
}
