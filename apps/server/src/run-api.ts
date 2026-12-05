import type { FastifyInstance } from 'fastify';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { Logger } from 'pino';
import { z } from 'zod';
import {
  DefinitionRepository,
  RuntimeRepository,
  QueueRepository,
  ExecutionStore,
  NotFoundError,
  ConflictError,
  ValidationError,
  type DatabaseContext,
} from '@swarm-studio/database';
import {
  IdSchema,
  JsonObjectSchema,
  checkJsonBounds,
  deepFreeze,
  type PublishedAgentDefinition,
} from '@swarm-studio/domain';
import type { ExecutionEngine } from '@swarm-studio/engine';
import type { RuntimeRegistry } from '@swarm-studio/runtimes/registry';
import { validateSwarmDesign } from '@swarm-studio/shared/swarm-api';
import {
  StartRunRequestSchema,
  RunInputRequestSchema,
  ActivateRunNodeRequestSchema,
} from '@swarm-studio/shared/run-api';
import type { AgentCatalog } from '@swarm-studio/shared/agent-api';
import { buildAgentCatalog } from './agent-catalog.js';

class InvalidExecution extends Error {
  constructor(
    readonly diagnostics: {
      code: string;
      message: string;
      severity: 'error' | 'warning';
      path: string;
    }[],
  ) {
    super('Execution configuration is invalid');
  }
}

/** Every start resolves stored immutable versions and server-owned capabilities. */
export async function registerRunApi(
  app: FastifyInstance<Server, IncomingMessage, ServerResponse, Logger>,
  database?: DatabaseContext,
  engine?: ExecutionEngine,
  catalogOverrides?: Partial<AgentCatalog>,
  registry?: RuntimeRegistry,
) {
  await app.register(async (routes) => {
    routes.addHook('onRequest', async (_request, reply) => {
      reply.header('Cache-Control', 'no-store');
      if (!database || !engine)
        return reply.code(503).send({
          error: { code: 'EXECUTION_UNAVAILABLE', message: 'Execution service is unavailable.' },
        });
    });
    routes.setErrorHandler((error, _request, reply) => {
      if (error instanceof InvalidExecution)
        return reply.code(400).send({
          error: {
            code: 'INVALID_EXECUTION',
            message: error.message,
            diagnostics: error.diagnostics,
          },
        });
      if (error instanceof NotFoundError)
        return reply.code(404).send({
          error: { code: 'NOT_FOUND', message: 'Run or published version was not found.' },
        });
      if (error instanceof ConflictError)
        return reply.code(409).send({
          error: {
            code: 'EXECUTION_CONFLICT',
            message: 'Execution changed or the operation is unavailable in its current state.',
          },
        });
      if (
        error instanceof z.ZodError ||
        error instanceof ValidationError ||
        error instanceof SyntaxError
      )
        return reply
          .code(400)
          .send({ error: { code: 'INVALID_REQUEST', message: 'Execution request is invalid.' } });
      // Engine errors can contain untrusted schema values: do not reflect them.
      return reply.code(400).send({
        error: {
          code: 'EXECUTION_REJECTED',
          message:
            'Execution could not proceed. Check run state, input contracts, runtime capabilities and execution limits.',
        },
      });
    });
    const id = (value: unknown) => z.strictObject({ id: IdSchema }).parse(value).id;
    function requireRun(runId: string) {
      const run = new RuntimeRepository(database!).get('swarm_run', runId);
      if (!run) throw new NotFoundError('Run not found');
      return run;
    }
    routes.post('/api/runs', async (request, reply) => {
      if (checkJsonBounds(request.body, 1_048_576).length)
        throw new ValidationError('Request exceeds bounds');
      const value = StartRunRequestSchema.parse(request.body);
      const prepared = database!.transaction(() => {
        const definitions = new DefinitionRepository(database!);
        const swarm = definitions.getSwarmVersion(value.swarmId, value.versionId);
        const agents: PublishedAgentDefinition[] = [];
        const seen = new Set<string>();
        for (const node of swarm.agentNodes) {
          const key = JSON.stringify(node.definition);
          if (seen.has(key)) continue;
          seen.add(key);
          agents.push(
            definitions.getAgentVersion(
              node.definition.definitionId,
              node.definition.versionId,
            ) as PublishedAgentDefinition,
          );
        }
        const catalog = buildAgentCatalog(database!, catalogOverrides);
        const diagnostics = validateSwarmDesign(swarm, agents, { catalog });
        for (const agent of agents) {
          const descriptor = catalog.runtimes.find((item) => item.id === agent.runtime.runtimeId);
          const unsupported =
            !descriptor?.executionAvailable ||
            agent.runtime.workspaceId !== null ||
            !registry?.get(agent.runtime.runtimeId);
          if (unsupported)
            diagnostics.push({
              severity: 'error',
              code: 'runtime.unavailable',
              path: '/agentNodes',
              message: 'This runtime configuration has no available authorized executor.',
            });
        }
        if (diagnostics.some((item) => item.severity === 'error'))
          throw new InvalidExecution(diagnostics);
        return { swarm, agents, inputs: value.inputs };
      });
      for (const agent of prepared.agents) {
        const adapter = registry!.get(agent.runtime.runtimeId)!;
        if (!registry!.validateConfiguration(adapter.id, agent.runtime).valid)
          throw new InvalidExecution([
            {
              severity: 'error',
              code: 'runtime.configuration',
              path: '/agentNodes',
              message: 'Runtime configuration does not satisfy its registered adapter.',
            },
          ]);
        const abort = new AbortController();
        const timer = setTimeout(() => abort.abort(), Math.min(agent.runtime.timeoutMs, 5000));
        timer.unref();
        try {
          const context = {
            runId: 'preflight',
            sessionId: 'preflight',
            agent: deepFreeze(JSON.parse(JSON.stringify(agent))) as PublishedAgentDefinition,
            signal: abort.signal,
          };
          const checks = (async () => {
            const available = await adapter.checkAvailability(context);
            if (available.available !== true)
              throw new InvalidExecution([
                {
                  severity: 'error',
                  code: 'runtime.unavailable',
                  path: '/agentNodes',
                  message:
                    'Runtime prerequisites are unavailable. Check its configured environment.',
                },
              ]);
            const auth = await adapter.checkAuthentication(context);
            if (!['not_required', 'authenticated'].includes(auth.status))
              throw new InvalidExecution([
                {
                  severity: 'error',
                  code: 'runtime.authentication',
                  path: '/agentNodes',
                  message:
                    'Runtime authentication is unavailable. Configure its registered credential source.',
                },
              ]);
          })();
          await Promise.race([
            checks,
            new Promise<never>((_resolve, reject) =>
              abort.signal.addEventListener(
                'abort',
                () =>
                  reject(
                    new InvalidExecution([
                      {
                        severity: 'error',
                        code: 'runtime.preflight_timeout',
                        path: '/agentNodes',
                        message: 'Runtime prerequisite checks timed out.',
                      },
                    ]),
                  ),
                { once: true },
              ),
            ),
          ]);
        } finally {
          clearTimeout(timer);
        }
      }
      const run = database!.transaction(() => engine!.startRun(prepared));
      return reply.code(201).send(run);
    });
    routes.get('/api/runs', async (request) => {
      const query = z
        .strictObject({
          limit: z.coerce.number().int().min(1).max(100).optional(),
          cursor: z.string().max(1024).optional(),
        })
        .parse(request.query);
      return new RuntimeRepository(database!).list('swarm_run', {
        ...(query.limit === undefined ? {} : { limit: query.limit }),
        ...(query.cursor === undefined ? {} : { cursor: query.cursor }),
      });
    });
    routes.get('/api/runs/:id', async (request) => {
      const runId = id(request.params);
      const run = requireRun(runId);
      const repository = new RuntimeRepository(database!);
      const record = new ExecutionStore(database!).get(runId);
      return {
        run,
        sessions: repository.list('agent_session', { runId, limit: 200 }).items,
        turns: repository.list('agent_turn', { runId, limit: 200 }).items,
        approvals: repository.list('approval', { runId, limit: 200 }).items,
        tasks: repository.list('task', { runId, limit: 200 }).items,
        events: new QueueRepository(database!).listEvents(runId, { limit: 200 }).items,
        snapshot: record?.snapshot,
        checkpoint: record?.state,
      };
    });
    routes.get('/api/runs/:id/events', async (request) => {
      const runId = id(request.params);
      requireRun(runId);
      const query = z
        .strictObject({
          afterSequence: z.coerce.number().int().nonnegative().optional(),
          limit: z.coerce.number().int().min(1).max(200).optional(),
        })
        .parse(request.query);
      return new QueueRepository(database!).listEvents(runId, {
        ...(query.limit === undefined ? {} : { limit: query.limit }),
        ...(query.afterSequence === undefined ? {} : { afterSequence: query.afterSequence }),
      });
    });
    routes.get('/api/runs/:id/tasks', async (request) => {
      const runId = id(request.params);
      requireRun(runId);
      const query = z
        .strictObject({
          limit: z.coerce.number().int().min(1).max(200).optional(),
          cursor: z.string().max(1024).optional(),
        })
        .parse(request.query);
      return new RuntimeRepository(database!).list('task', {
        runId,
        ...(query.limit === undefined ? {} : { limit: query.limit }),
        ...(query.cursor === undefined ? {} : { cursor: query.cursor }),
      });
    });
    routes.get('/api/runs/:id/messages', async (request) => {
      const runId = id(request.params);
      requireRun(runId);
      const query = z
        .strictObject({
          limit: z.coerce.number().int().min(1).max(200).optional(),
          sessionId: IdSchema.optional(),
          afterCreatedAt: z.iso.datetime().optional(),
          afterId: IdSchema.optional(),
        })
        .parse(request.query);
      if ((query.afterCreatedAt === undefined) !== (query.afterId === undefined))
        throw new ValidationError('Incomplete cursor');
      if (query.sessionId) {
        const session = new RuntimeRepository(database!).get('agent_session', query.sessionId);
        if (!session || session.runId !== runId) throw new NotFoundError('Session not found');
      }
      return new QueueRepository(database!).listMessages(runId, {
        ...(query.limit === undefined ? {} : { limit: query.limit }),
        ...(query.sessionId === undefined ? {} : { sessionId: query.sessionId }),
        ...(query.afterCreatedAt === undefined || query.afterId === undefined
          ? {}
          : { after: { createdAt: query.afterCreatedAt, id: query.afterId } }),
      });
    });
    routes.get('/api/runs/:id/inbox/:sessionId', async (request) => {
      const params = z.strictObject({ id: IdSchema, sessionId: IdSchema }).parse(request.params);
      requireRun(params.id);
      const session = new RuntimeRepository(database!).get('agent_session', params.sessionId);
      if (!session || session.runId !== params.id) throw new NotFoundError('Session not found');
      const query = z
        .strictObject({
          limit: z.coerce.number().int().min(1).max(200).optional(),
          afterSequence: z.coerce.number().int().nonnegative().optional(),
          includeProcessed: z.enum(['true', 'false']).optional(),
        })
        .parse(request.query);
      return new QueueRepository(database!).listInbox(params.id, params.sessionId, {
        ...(query.limit === undefined ? {} : { limit: query.limit }),
        ...(query.afterSequence === undefined ? {} : { afterSequence: query.afterSequence }),
        includeProcessed: query.includeProcessed === 'true',
      });
    });
    routes.get('/api/runs/:id/rejections', async (request) => {
      const runId = id(request.params);
      requireRun(runId);
      const query = z
        .strictObject({
          limit: z.coerce.number().int().min(1).max(200).optional(),
          cursor: z.string().max(1024).optional(),
        })
        .parse(request.query);
      return new QueueRepository(database!).listRejected(runId, {
        ...(query.limit === undefined ? {} : { limit: query.limit }),
        ...(query.cursor === undefined ? {} : { cursor: query.cursor }),
      });
    });
    for (const action of ['pause', 'resume', 'cancel'] as const) {
      routes.post(`/api/runs/:id/${action}`, async (request) => {
        const runId = id(request.params);
        requireRun(runId);
        return engine![action](runId);
      });
    }
    routes.post('/api/runs/:id/inputs', async (request) => {
      const runId = id(request.params);
      requireRun(runId);
      return engine!.deliverInput(runId, RunInputRequestSchema.parse(request.body));
    });
    routes.post('/api/runs/:id/activate', async (request) => {
      const runId = id(request.params);
      requireRun(runId);
      const value = ActivateRunNodeRequestSchema.parse(request.body);
      return engine!.activate(runId, {
        nodeId: value.nodeId,
        correlationId: value.correlationId,
        idempotencyKey: value.idempotencyKey,
        ...(value.taskId === undefined ? {} : { taskId: value.taskId }),
      });
    });
    routes.post('/api/runs/:id/approvals', async (request) => {
      const runId = id(request.params);
      requireRun(runId);
      const decision = z
        .strictObject({
          approvalId: IdSchema,
          fingerprint: z.string().min(1).max(256),
          decision: z.enum(['approve', 'reject']),
        })
        .parse(request.body);
      return engine!.resolveApproval(runId, { ...decision, userId: 'local-user' });
    });
    routes.post('/api/runs/:id/reconcile', async (request) => {
      const runId = id(request.params);
      requireRun(runId);
      const value = z
        .strictObject({
          turnId: IdSchema,
          outcome: z.enum(['completed', 'failed', 'cancelled']),
          outputs: JsonObjectSchema.optional(),
        })
        .parse(request.body);
      return engine!.reconcile(runId, {
        turnId: value.turnId,
        outcome: value.outcome,
        ...(value.outputs === undefined ? {} : { outputs: value.outputs }),
      });
    });
  });
}
