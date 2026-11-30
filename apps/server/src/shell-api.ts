import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { FastifyInstance, FastifyReply } from 'fastify';
import type { Logger } from 'pino';
import {
  ConfigurationRepository,
  ConflictError,
  NotFoundError,
  ValidationError,
  type DatabaseContext,
} from '@swarm-studio/database';
import {
  DashboardResponseSchema,
  SettingsResponseSchema,
  UpdateSettingsRequestSchema,
} from '@swarm-studio/shared';

function failure(reply: FastifyReply, status: number, code: string, message: string) {
  return reply.code(status).send({ error: { code, message } });
}

/** Shell queries expose projections only, never full definitions or configuration internals. */
export async function registerShellApi(
  app: FastifyInstance<Server, IncomingMessage, ServerResponse, Logger>,
  database?: DatabaseContext,
) {
  await app.register(async (routes) => {
    routes.addHook('onRequest', async (_request, reply) => {
      reply.header('Cache-Control', 'no-store');
      if (!database)
        return failure(reply, 503, 'DATABASE_UNAVAILABLE', 'Application database is unavailable.');
    });
    routes.setErrorHandler((error, _request, reply) => {
      if (error instanceof ConflictError)
        return failure(reply, 409, 'REVISION_CONFLICT', 'Settings changed. Reload and try again.');
      if (error instanceof ValidationError || error instanceof NotFoundError)
        return failure(reply, 400, 'INVALID_SETTINGS', 'Settings are invalid.');
      // Parsing failures must not echo submitted JSON or database details.
      if (
        typeof error === 'object' &&
        error !== null &&
        'statusCode' in error &&
        error.statusCode === 400
      )
        return failure(reply, 400, 'INVALID_REQUEST', 'Request body is invalid.');
      return failure(reply, 500, 'INTERNAL_ERROR', 'The request could not be completed.');
    });

    routes.get('/api/dashboard', async () => {
      const db = database!;
      return db.transaction(() => {
        const counts = db.sqlite
          .prepare(
            `SELECT
          (SELECT count(*) FROM agent_definitions d WHERE archived_at IS NULL AND
            (draft IS NOT NULL OR EXISTS (SELECT 1 FROM agent_versions v WHERE v.definition_id = d.id))) AS agents,
          (SELECT count(*) FROM swarm_definitions d WHERE archived_at IS NULL AND
            (draft IS NOT NULL OR EXISTS (SELECT 1 FROM swarm_versions v WHERE v.definition_id = d.id))) AS swarms,
          (SELECT count(*) FROM runs) AS runs,
          (SELECT count(*) FROM runs WHERE state NOT IN ('completed', 'failed', 'cancelled')) AS activeRuns,
          (SELECT count(*) FROM approvals WHERE state = 'pending') AS pendingApprovals,
          (SELECT count(*) FROM artifacts) AS artifacts,
          (SELECT count(*) FROM workspaces) AS workspaces
        `,
          )
          .get();
        const recentRuns = db.sqlite
          .prepare(
            `SELECT r.id, json_extract(v.value, '$.name') AS swarmName,
          r.state, r.created_at AS createdAt FROM runs r JOIN swarm_versions v
          ON v.definition_id = r.swarm_definition_id AND v.version_id = r.swarm_version_id
          ORDER BY r.created_at DESC, r.id DESC LIMIT 10`,
          )
          .all();
        return DashboardResponseSchema.parse({ counts, recentRuns });
      });
    });

    routes.get('/api/settings', async () =>
      SettingsResponseSchema.parse(new ConfigurationRepository(database!).getSettings()),
    );
    routes.put('/api/settings', async (request, reply) => {
      const parsed = UpdateSettingsRequestSchema.safeParse(request.body);
      if (!parsed.success) return failure(reply, 400, 'INVALID_SETTINGS', 'Settings are invalid.');
      return SettingsResponseSchema.parse(
        new ConfigurationRepository(database!).updateSettings(
          parsed.data.value,
          parsed.data.expectedRevision,
        ),
      );
    });
  });
}
