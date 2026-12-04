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
  type SwarmDefinition,
  type PublishedAgentDefinition,
} from '@swarm-studio/domain';
import {
  CreateSwarmRequestSchema,
  UpdateSwarmRequestSchema,
  SwarmRevisionRequestSchema,
  SwarmDraftFromVersionRequestSchema,
  SwarmImportRequestSchema,
  validateSwarmDesign,
  swarmSchemaDiagnostics,
  type SwarmDiagnostic,
} from '@swarm-studio/shared/swarm-api';

import { buildAgentCatalog } from './agent-catalog.js';
import type { AgentCatalog } from '@swarm-studio/shared/agent-api';

const pageQuery = z.strictObject({
  limit: z.coerce.number().int().min(1).max(100).optional(),
  cursor: IdSchema.optional(),
});
const listQuery = pageQuery.extend({
  search: z.string().max(200).optional(),
  state: z.enum(['draft', 'published']).optional(),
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
class InvalidSwarmError extends Error {
  constructor(
    readonly diagnostics: SwarmDiagnostic[] = [
      diagnostic(
        'swarm.invalid',
        '',
        'Swarm configuration is invalid. Check the highlighted fields.',
      ),
    ],
  ) {
    super('Invalid swarm');
  }
}
function bounded(value: unknown, bytes = 4_194_304) {
  const diagnostics = checkJsonBounds(value, bytes);
  if (diagnostics.length) throw new InvalidSwarmError(diagnostics);
}
function freshDraft(source: SwarmDefinition): SwarmDefinition {
  const fields = { ...source };
  Reflect.deleteProperty(fields, 'publishedAt');
  const now = new Date().toISOString();
  return parseEntity('swarm_definition', {
    ...fields,
    id: randomUUID(),
    state: 'draft',
    versionId: null,
    revision: 0,
    metadata: { createdAt: now, updatedAt: now },
  });
}

/** Definition design only; publication here does not assert execution readiness. */
export async function registerSwarmApi(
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
          error: { code: 'REVISION_CONFLICT', message: 'Swarm changed. Reload and try again.' },
        });
      if (error instanceof NotFoundError)
        return reply
          .code(404)
          .send({ error: { code: 'NOT_FOUND', message: 'Swarm or version was not found.' } });
      if (error instanceof InvalidSwarmError)
        return reply.code(400).send({
          error: {
            code: 'INVALID_SWARM',
            message: 'Swarm configuration is invalid.',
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
        const diagnostics = error instanceof z.ZodError ? swarmSchemaDiagnostics(error) : [];
        return reply.code(400).send({
          error: { code: 'INVALID_REQUEST', message: 'Request is invalid.', diagnostics },
        });
      }
      return reply.code(500).send({
        error: { code: 'INTERNAL_ERROR', message: 'The request could not be completed.' },
      });
    });
    const repo = () => new DefinitionRepository(database!);
    function parse(value: unknown): SwarmDefinition {
      bounded(value);
      try {
        return parseEntity('swarm_definition', value);
      } catch (error) {
        if (error instanceof z.ZodError)
          throw new InvalidSwarmError(swarmSchemaDiagnostics(error, value));
        throw new InvalidSwarmError();
      }
    }
    function resolve(value: SwarmDefinition) {
      const agents: PublishedAgentDefinition[] = [];
      const seen = new Set<string>();
      for (const node of value.agentNodes) {
        const key = JSON.stringify([node.definition.definitionId, node.definition.versionId]);
        if (seen.has(key)) continue;
        seen.add(key);
        try {
          agents.push(
            repo().getAgentVersion(
              node.definition.definitionId,
              node.definition.versionId,
            ) as PublishedAgentDefinition,
          );
        } catch (error) {
          if (!(error instanceof NotFoundError)) throw error;
        }
      }
      return {
        agents,
        diagnostics: validateSwarmDesign(value, agents, {
          catalog: buildAgentCatalog(database!, catalogOverrides),
        }),
      };
    }
    function resource(id: string, includeArchived = false) {
      return repo().getSwarmRecord(id, includeArchived);
    }
    const params = (raw: unknown) => z.object({ id: IdSchema }).parse(raw);
    routes.get('/api/swarm-agent-library', async (request) => {
      const query = pageQuery
        .extend({ search: z.string().max(200).optional() })
        .parse(request.query);
      return repo().listPublishedAgentRecords(query);
    });
    routes.get('/api/swarms', async (request) => {
      const query = listQuery.parse(request.query);
      return database!.transaction(() => {
        const page = repo().listSwarms(query);
        return {
          ...page,
          items: page.items.map((value) => resource(value.id, query.includeArchived)),
        };
      });
    });
    routes.post('/api/swarms', { bodyLimit: 4_194_304 }, async (request, reply) => {
      bounded(request.body);
      const { value } = CreateSwarmRequestSchema.parse(request.body);
      const draft = freshDraft(parse(value));
      repo().createSwarm(draft);
      return reply.code(201).send(resource(draft.id));
    });
    routes.post('/api/swarms/import', { bodyLimit: 8_388_608 }, async (request, reply) => {
      bounded(request.body, 8_388_608);
      const { serialized } = SwarmImportRequestSchema.parse(request.body);
      let source: SwarmDefinition;
      try {
        source = deserializeEntity('swarm_definition', serialized);
      } catch {
        throw new InvalidSwarmError([
          diagnostic(
            'import.envelope',
            '/serialized',
            'Expected a supported swarm-studio swarm JSON envelope within entity limits.',
          ),
        ]);
      }
      const draft = freshDraft(parse(source));
      repo().createSwarm(draft);
      return reply.code(201).send(resource(draft.id));
    });
    routes.post('/api/swarms/validate', { bodyLimit: 4_194_304 }, async (request) => {
      bounded(request.body);
      const { value } = z.strictObject({ value: z.unknown() }).parse(request.body);
      const { diagnostics } = resolve(parse(value));
      return { valid: !diagnostics.some((entry) => entry.severity === 'error'), diagnostics };
    });
    routes.get('/api/swarms/:id', async (request) => resource(params(request.params).id, true));
    routes.get('/api/swarms/:id/editor', async (request) => {
      const { id } = params(request.params);
      const { versionId } = z.strictObject({ versionId: IdSchema.optional() }).parse(request.query);
      return database!.transaction(() => {
        const current = resource(id, true);
        const result = versionId
          ? { ...current, value: repo().getSwarmVersion(id, versionId) as SwarmDefinition }
          : current;
        return { resource: result, ...resolve(result.value) };
      });
    });
    routes.put('/api/swarms/:id', { bodyLimit: 4_194_304 }, async (request) => {
      bounded(request.body);
      const { id } = params(request.params);
      const { value, expectedRevision } = UpdateSwarmRequestSchema.parse(request.body);
      if (value.id !== id)
        throw new InvalidSwarmError([
          diagnostic('swarm.id', '/value/id', 'Swarm ID must match the requested swarm.'),
        ]);
      repo().updateSwarm(parse(value), expectedRevision);
      return resource(id);
    });
    routes.post('/api/swarms/:id/publish', async (request) => {
      const { id } = params(request.params);
      const { expectedRevision } = SwarmRevisionRequestSchema.parse(request.body);
      return database!.transaction(() => {
        const record = resource(id);
        if (record.revision !== expectedRevision) throw new ConflictError('Stale revision');
        const { diagnostics } = resolve(record.value);
        if (diagnostics.some((entry) => entry.severity === 'error'))
          throw new InvalidSwarmError(diagnostics);
        repo().publishSwarm(id, expectedRevision);
        return resource(id);
      });
    });
    routes.post('/api/swarms/:id/draft', async (request) => {
      const { id } = params(request.params);
      const { versionId, expectedRevision } = SwarmDraftFromVersionRequestSchema.parse(
        request.body,
      );
      return database!.transaction(() => {
        repo().editPublishedSwarm(id, versionId, expectedRevision);
        return resource(id);
      });
    });
    routes.post('/api/swarms/:id/duplicate', async (request, reply) => {
      const { id } = params(request.params);
      const { expectedRevision } = SwarmRevisionRequestSchema.parse(request.body);
      const result = database!.transaction(() => {
        const record = resource(id);
        if (record.revision !== expectedRevision) throw new ConflictError('Stale revision');
        const draft = freshDraft(parse(record.value));
        repo().createSwarm(draft);
        return resource(draft.id);
      });
      return reply.code(201).send(result);
    });
    routes.post('/api/swarms/:id/archive', async (request) => {
      const { id } = params(request.params);
      const { expectedRevision } = SwarmRevisionRequestSchema.parse(request.body);
      return database!.transaction(() => {
        repo().archiveSwarm(id, expectedRevision);
        return resource(id, true);
      });
    });
    routes.get('/api/swarms/:id/versions', async (request) => {
      const page = repo().listSwarmVersions(
        params(request.params).id,
        pageQuery.parse(request.query),
      );
      return { ...page, items: page.items };
    });
    routes.get('/api/swarms/:id/versions/:versionId', async (request) => {
      const { id, versionId } = z
        .strictObject({ id: IdSchema, versionId: IdSchema })
        .parse(request.params);
      return {
        ...resource(id, true),
        value: repo().getSwarmVersion(id, versionId),
      };
    });
    routes.get('/api/swarms/:id/export', async (request, reply) => {
      const { id } = params(request.params);
      const { versionId } = z.strictObject({ versionId: IdSchema.optional() }).parse(request.query);
      const value = versionId ? repo().getSwarmVersion(id, versionId) : resource(id, true).value;
      reply
        .header('Content-Disposition', `attachment; filename="swarm-${id}.json"`)
        .type('application/json');
      return serializeEntity('swarm_definition', value);
    });
  });
}
