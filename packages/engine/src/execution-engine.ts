import { randomUUID, createHash } from 'node:crypto';
import {
  createRunSnapshot,
  deepFreeze,
  validatePayload,
  JsonObjectSchema,
  IdSchema,
  PublishedAgentDefinitionSchema,
  MessageEnvelopeSchema,
  OrchestrationActionsSchema,
  type MessageEnvelope,
  type PublishedAgentDefinition,
  type PublishedRunSnapshot,
  type JsonObject,
  type JsonValue,
  type PortDefinition,
  type ControlNode,
  type RuntimeAdapter,
  validateRuntimeResult,
  validateRuntimeResultMetadata,
  type RuntimeResult,
  type SwarmRun,
  type RunState,
  type AgentSession,
  type AgentTurn,
  type ExecutionEvent,
} from '@swarm-studio/domain';
import {
  RuntimeRepository,
  QueueRepository,
  ExecutionStore,
  ConflictError,
  type DatabaseContext,
  type JobLease,
  type DurableJob,
} from '@swarm-studio/database';
import { projectConnectionPayload, applyMapping, routePayload } from './flow-operators.js';
import { evaluateCommunication } from './communication-policy.js';
import { ActionRejected, applyOrchestrationActions } from './collaboration-actions.js';
import { RuntimeExecutionError } from './runtime-error.js';
import { executeRuntimeTurn } from './runtime-turn.js';
import { RuntimeRegistry } from '@swarm-studio/runtimes/registry';
import {
  checkpointJson,
  readCheckpoint,
  type EngineCheckpoint,
  type PendingInput,
  type EngineDiagnostic,
} from './checkpoint.js';

type Snapshot = PublishedRunSnapshot;
type Activation = {
  nodeId: string;
  correlationId: string;
  inputs: JsonObject;
  messageIds: string[];
  turnId: string | null;
  partial: boolean;
  taskId?: string | null;
};
const terminal = (state: RunState): boolean => ['completed', 'failed', 'cancelled'].includes(state);
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const json = (value: unknown): JsonObject => JsonObjectSchema.parse(value);
const objectEntries = (values: [string, JsonValue][]): JsonObject => Object.fromEntries(values);

export interface EngineOptions {
  adapters: readonly RuntimeAdapter[];
  clock?: () => number;
  globalConcurrency?: number;
  leaseMs?: number;
}
export interface TickSummary {
  claimed: number;
  completed: number;
  failed: number;
}
export interface RunExecutionView {
  run: SwarmRun;
  sessions: AgentSession[];
  turns: AgentTurn[];
  events: ExecutionEvent[];
  diagnostics: EngineDiagnostic[];
}

/** Durable single-host orchestrator. No provider SDKs or AI scheduling decisions. */
export class ExecutionEngine {
  private readonly runtime: RuntimeRepository;
  private readonly queue: QueueRepository;
  private readonly store: ExecutionStore;
  private readonly executors: Map<string, RuntimeAdapter>;
  private readonly registry: RuntimeRegistry;
  private readonly clock: () => number;
  private readonly globalConcurrency: number;
  private readonly leaseMs: number;
  private readonly owner = randomUUID();
  private stopped = false;
  private readonly active = new Map<string, { runId: string; abort: AbortController }>();

  constructor(
    private readonly database: DatabaseContext,
    options: EngineOptions,
  ) {
    this.runtime = new RuntimeRepository(database);
    this.queue = new QueueRepository(database);
    this.store = new ExecutionStore(database);
    const registry = new RuntimeRegistry(options.adapters);
    this.registry = registry;
    this.executors = new Map(registry.list().map((adapter) => [adapter.id, adapter]));
    this.clock = options.clock ?? Date.now;
    this.globalConcurrency = options.globalConcurrency ?? 4;
    this.leaseMs = options.leaseMs ?? 30_000;
    if (
      !Number.isSafeInteger(this.globalConcurrency) ||
      this.globalConcurrency < 1 ||
      this.globalConcurrency > 100
    )
      throw new Error('Global concurrency must be between 1 and 100');
    if (!Number.isSafeInteger(this.leaseMs) || this.leaseMs < 100)
      throw new Error('Lease must be at least 100ms');
  }
  private now(): number {
    const now = this.clock();
    if (!Number.isSafeInteger(now) || now < 0) throw new Error('Invalid engine clock');
    return now;
  }
  private iso(now = this.now()): string {
    return new Date(now).toISOString();
  }
  private run(runId: string): SwarmRun {
    const run = this.runtime.get('swarm_run', runId);
    if (!run) throw new Error('Run not found');
    return run;
  }
  private load(runId: string) {
    const record = this.store.get(runId);
    if (!record) throw new Error('Execution checkpoint not found');
    return {
      record,
      state: readCheckpoint(record.state),
      snapshot: clone(record.snapshot) as Snapshot,
    };
  }
  private save(runId: string, state: EngineCheckpoint): void {
    const record = this.store.get(runId);
    if (!record) throw new Error('Execution checkpoint not found');
    this.store.update(runId, checkpointJson(state), record.revision, this.iso());
  }
  private updateRun(runId: string, patch: Partial<SwarmRun>): SwarmRun {
    const current = this.runtime.getVersioned('swarm_run', runId);
    if (!current) throw new Error('Run not found');
    const next = { ...current.value, ...patch, updatedAt: this.iso() };
    const result = this.runtime.update('swarm_run', next, current.revision).value;
    if (result.state !== current.value.state)
      this.event(runId, 'run.state_changed', { from: current.value.state, to: result.state });
    return result;
  }
  private event(runId: string, type: string, payload: JsonObject, correlationId = runId): void {
    this.queue.appendEvent({
      id: randomUUID(),
      runId,
      correlationId,
      causationId: null,
      sessionId: null,
      turnId: null,
      taskId: null,
      type,
      occurredAt: this.iso(),
      actor: { kind: 'system', componentId: 'execution-engine' },
      payload,
    });
  }
  private session(sessionId: string, state: AgentSession['state']): void {
    const current = this.runtime.getVersioned('agent_session', sessionId);
    if (!current || current.value.state === state) return;
    this.runtime.update(
      'agent_session',
      { ...current.value, state, updatedAt: this.iso() },
      current.revision,
    );
  }
  private turn(turnId: string, state: AgentTurn['state'], patch: Partial<AgentTurn> = {}): void {
    const current = this.runtime.getVersioned('agent_turn', turnId);
    if (!current) throw new Error('Turn not found');
    this.runtime.update(
      'agent_turn',
      { ...current.value, ...patch, state, updatedAt: this.iso() },
      current.revision,
    );
  }
  private agent(snapshot: Snapshot, nodeId: string): PublishedAgentDefinition | undefined {
    const node = snapshot.swarm.agentNodes.find((node) => node.id === nodeId);
    if (!node) return undefined;
    const agent = snapshot.agents.find(
      (agent) =>
        agent.id === node.definition.definitionId && agent.versionId === node.definition.versionId,
    );
    if (!agent) throw new Error('Pinned agent missing');
    return PublishedAgentDefinitionSchema.parse({
      ...agent,
      name: node.overrides.name ?? agent.name,
      systemInstructions:
        agent.systemInstructions +
        (node.overrides.instructionsAppend ? `\n${node.overrides.instructionsAppend}` : ''),
      limits: { ...agent.limits, ...node.overrides.limits },
    });
  }
  private control(snapshot: Snapshot, nodeId: string): ControlNode | undefined {
    return snapshot.swarm.controlNodes.find((node) => node.id === nodeId);
  }
  private ports(
    snapshot: Snapshot,
    nodeId: string,
    direction: 'input' | 'output',
  ): PortDefinition[] {
    const node = this.agent(snapshot, nodeId) ?? this.control(snapshot, nodeId);
    if (!node) throw new Error('Unknown execution node');
    return direction === 'input' ? node.inputPorts : node.outputPorts;
  }
  private validateValue(port: PortDefinition, value: JsonValue): void {
    if (validatePayload(port.schema, value).length)
      throw new Error(`Payload violates port ${port.id}`);
  }
  private validatePublic(snapshot: Snapshot, inputs: JsonObject, requireAll: boolean): void {
    for (const [portId, value] of Object.entries(inputs)) {
      const binding = snapshot.swarm.inputs.find((binding) => binding.port.id === portId);
      if (!binding) throw new Error(`Unknown public input ${portId}`);
      this.validateValue(binding.port, value);
    }
    if (requireAll)
      for (const binding of snapshot.swarm.inputs) {
        if (
          binding.port.required &&
          !Object.hasOwn(inputs, binding.port.id) &&
          !Object.hasOwn(binding.port, 'default')
        )
          throw new Error(`Missing required public input ${binding.port.id}`);
      }
  }
  startRun(input: { swarm: unknown; agents: readonly unknown[]; inputs: JsonObject }): SwarmRun {
    const snapshot = createRunSnapshot(input.swarm, input.agents);
    const mutableSnapshot = clone(snapshot) as Snapshot;
    const inputs = json(input.inputs);
    this.validatePublic(mutableSnapshot, inputs, true);
    for (const instance of mutableSnapshot.swarm.agentNodes) {
      const agent = this.agent(mutableSnapshot, instance.id)!;
      if (!this.executors.has(agent.runtime.runtimeId))
        throw new Error(`Executor unavailable: ${agent.runtime.runtimeId}`);
      const adapter = this.executors.get(agent.runtime.runtimeId)!;
      if (!this.registry.validateConfiguration(adapter.id, agent.runtime).valid)
        throw new Error('Runtime configuration is invalid');
      if (agent.memory.mode === 'session' && !adapter.metadata.capabilities.persistentSessions)
        throw new Error('Runtime session persistence is unsupported');
      if (agent.runtime.workspaceId !== null)
        throw new Error('Workspace execution requires an enforceable workspace adapter');
      if (agent.tools.length) throw new Error('Tool execution is unavailable before SWARM-014');
      if (
        agent.limits.maxCostUsd !== null ||
        agent.limits.maxTokens !== null ||
        agent.limits.costAccounting === 'required'
      )
        throw new Error('Token and monetary budgets require a usage-reporting runtime');
    }
    if (
      snapshot.swarm.executionPolicy.limits.maxCostUsd !== null ||
      snapshot.swarm.executionPolicy.limits.maxTokens !== null ||
      snapshot.swarm.executionPolicy.limits.costAccounting === 'required'
    )
      throw new Error('Token and monetary budgets require usage accounting');
    return this.database.transaction(() => {
      const runId = randomUUID();
      const now = this.iso();
      this.runtime.createRun({
        id: runId,
        swarm: { definitionId: snapshot.swarm.id, versionId: snapshot.swarm.versionId },
        agentVersions: snapshot.swarm.agentNodes.map((node) => ({
          nodeId: node.id,
          definition: node.definition,
        })),
        state: 'created',
        inputs,
        outputs: {},
        limits: snapshot.swarm.executionPolicy.limits,
        createdAt: now,
        updatedAt: now,
      });
      const state: EngineCheckpoint = {
        version: 1,
        inputs: [],
        nodes: [],
        triggers: [],
        outputValues: [],
        end: null,
        diagnostics: [],
        receipts: [],
        channelUsage: [],
        approvals: [],
      };
      for (const node of mutableSnapshot.swarm.agentNodes) {
        const agent = this.agent(mutableSnapshot, node.id)!;
        const sessionId = randomUUID();
        this.runtime.createSession({
          id: sessionId,
          runId,
          nodeId: node.id,
          agentVersion: node.definition,
          runtimeId: agent.runtime.runtimeId,
          adapterVersion: this.executors.get(agent.runtime.runtimeId)!.version,
          state: 'created',
          createdAt: now,
          updatedAt: now,
        });
        this.session(sessionId, 'ready');
        state.nodes.push({
          nodeId: node.id,
          sessionId,
          activations: 0,
          completed: false,
          skipped: false,
          waiting: false,
        });
      }
      for (const node of mutableSnapshot.swarm.controlNodes)
        state.nodes.push({
          nodeId: node.id,
          sessionId: null,
          activations: 0,
          completed: false,
          skipped: false,
          waiting: false,
        });
      this.store.create({ runId, snapshot, state: checkpointJson(state), now });
      this.updateRun(runId, { state: 'queued' });
      const correlationId = randomUUID();
      this.publicInputs(runId, mutableSnapshot, state, inputs, correlationId, true);
      for (const node of state.nodes) {
        const ports = this.ports(mutableSnapshot, node.nodeId, 'input');
        const agent = this.agent(mutableSnapshot, node.nodeId);
        const instance = mutableSnapshot.swarm.agentNodes.find((item) => item.id === node.nodeId);
        const mode = agent?.activation.mode;
        for (const port of ports) {
          if (state.inputs.some((item) => item.nodeId === node.nodeId && item.portId === port.id))
            continue;
          const defaults = instance?.overrides.inputDefaults ?? {};
          const value = Object.hasOwn(defaults, port.id) ? defaults[port.id] : port.default;
          if (value !== undefined)
            this.addInput(mutableSnapshot, state, {
              nodeId: node.nodeId,
              portId: port.id,
              correlationId,
              value,
              trigger: mode !== 'manual' && mode !== 'message',
              // Passive configured defaults establish readiness, not an unscheduled work obligation.
              required: mode === 'manual' || mode === 'message' ? false : port.required,
            });
        }
        if (!ports.length && (!agent || mode === 'required_inputs' || mode === 'any_input'))
          state.triggers.push({ nodeId: node.nodeId, correlationId, messageIds: [] });
      }
      this.schedule(runId, mutableSnapshot, state);
      this.save(runId, state);
      this.event(runId, 'run.created', {
        simulated: mutableSnapshot.agents.every(
          (agent) => this.executors.get(agent.runtime.runtimeId)?.kind === 'test_demo',
        ),
      });
      return this.run(runId);
    });
  }
  private publicInputs(
    runId: string,
    snapshot: Snapshot,
    state: EngineCheckpoint,
    values: JsonObject,
    correlationId: string,
    defaults: boolean,
  ): void {
    for (const binding of snapshot.swarm.inputs) {
      const value = Object.hasOwn(values, binding.port.id)
        ? values[binding.port.id]
        : defaults
          ? binding.port.default
          : undefined;
      if (value === undefined) continue;
      for (const target of binding.targets)
        this.addInput(snapshot, state, {
          nodeId: target.nodeId,
          portId: target.portId,
          correlationId,
          value,
          trigger: true,
          required: binding.port.required,
        });
    }
    this.event(runId, 'input.accepted', { correlationId, portIds: Object.keys(values) });
  }
  private addInput(
    snapshot: Snapshot,
    state: EngineCheckpoint,
    input: Omit<PendingInput, 'id' | 'createdAtMs'>,
  ): void {
    const port = this.ports(snapshot, input.nodeId, 'input').find(
      (port) => port.id === input.portId,
    );
    if (!port) throw new Error('Input references unknown port');
    this.validateValue(port, input.value);
    if (state.inputs.length >= 20_000) throw new Error('Pending input limit exceeded');
    state.inputs.push({ ...clone(input), id: randomUUID(), createdAtMs: this.now() });
  }
  private schedule(runId: string, snapshot: Snapshot, state: EngineCheckpoint): void {
    const run = this.run(runId);
    if (!['queued', 'running'].includes(run.state)) return;
    for (const node of state.nodes) {
      const agent = this.agent(snapshot, node.nodeId);
      if (node.sessionId && this.runtime.get('agent_session', node.sessionId)?.state === 'failed')
        continue;
      const control = this.control(snapshot, node.nodeId);
      const ports = this.ports(snapshot, node.nodeId, 'input');
      const groups = new Set([
        ...state.inputs
          .filter((item) => item.nodeId === node.nodeId && item.trigger)
          .map((item) => JSON.stringify([item.correlationId, item.taskId ?? null])),
        ...state.triggers
          .filter((item) => item.nodeId === node.nodeId)
          .map((item) => JSON.stringify([item.correlationId, item.taskId ?? null])),
      ]);
      for (const group of groups) {
        const [correlationId, taskId] = JSON.parse(group) as [string, string | null];
        let pending = state.inputs.filter(
          (item) =>
            item.nodeId === node.nodeId &&
            item.correlationId === correlationId &&
            (item.taskId ?? null) === taskId,
        );
        const triggers = state.triggers.filter(
          (item) =>
            item.nodeId === node.nodeId &&
            item.correlationId === correlationId &&
            (item.taskId ?? null) === taskId,
        );
        if (agent?.activation.mode === 'manual' && !triggers.length) continue;
        if (
          agent?.activation.mode === 'message' &&
          !triggers.some((item) => item.messageIds.length || item.explicit)
        )
          continue;
        // A fresh, durable task trigger may use configured typed defaults. These values
        // stay inside this exact task/correlation group and never create a trigger.
        if (agent && taskId !== null && triggers.length) {
          const defaults =
            snapshot.swarm.agentNodes.find((item) => item.id === node.nodeId)?.overrides
              .inputDefaults ?? {};
          for (const port of ports) {
            if (pending.some((item) => item.portId === port.id)) continue;
            const value = Object.hasOwn(defaults, port.id) ? defaults[port.id] : port.default;
            if (value !== undefined)
              this.addInput(snapshot, state, {
                nodeId: node.nodeId,
                portId: port.id,
                correlationId,
                taskId,
                value,
                trigger: false,
                required: port.required,
              });
          }
          pending = state.inputs.filter(
            (item) =>
              item.nodeId === node.nodeId &&
              item.correlationId === correlationId &&
              (item.taskId ?? null) === taskId,
          );
        }
        const missing = ports.filter(
          (port) => port.required && !pending.some((item) => item.portId === port.id),
        );
        const timedOut =
          control?.kind === 'join' &&
          pending.length > 0 &&
          this.now() >= Math.min(...pending.map((item) => item.createdAtMs)) + control.timeoutMs;
        if (missing.length && !timedOut) continue;
        if (timedOut && control?.kind === 'join' && control.onTimeout === 'fail') {
          this.fail(runId, 'join.timeout', 'Join timed out with missing required inputs', state);
          return;
        }
        if (agent && node.activations > 0 && !agent.activation.allowReactivation) {
          if (pending.some((item) => item.required))
            this.fail(
              runId,
              'activation.disabled',
              'Required work targets a completed non-reactivating agent',
              state,
            );
          continue;
        }
        if (
          node.activations >= snapshot.swarm.executionPolicy.maxNodeActivations ||
          (agent && node.activations >= agent.limits.maxTurns) ||
          state.nodes.reduce((sum, item) => sum + item.activations, 0) >= run.limits.maxTurns
        ) {
          this.fail(runId, 'limit.activations', 'Activation or turn limit exhausted', state);
          return;
        }
        const selected: PendingInput[] = [];
        const inputs: [string, JsonValue][] = [];
        for (const port of ports) {
          const arrivals = pending.filter((item) => item.portId === port.id);
          if (!arrivals.length) continue;
          const chosen = port.cardinality === 'many' ? arrivals : arrivals.slice(0, 1);
          selected.push(...chosen);
          inputs.push([
            port.id,
            port.cardinality === 'many' ? chosen.map((item) => item.value) : chosen[0]!.value,
          ]);
        }
        state.inputs = state.inputs.filter(
          (item) => !selected.some((value) => value.id === item.id),
        );
        state.triggers = state.triggers.filter((item) => !triggers.includes(item));
        node.activations++;
        node.completed = false;
        node.skipped = false;
        node.waiting = false;
        const turnId = node.sessionId ? randomUUID() : null;
        const activation: Activation = {
          nodeId: node.nodeId,
          correlationId,
          taskId,
          inputs: objectEntries(inputs),
          messageIds: triggers.flatMap((item) => item.messageIds),
          turnId,
          partial: missing.length > 0,
        };
        if (turnId && node.sessionId) {
          this.runtime.createTurn({
            id: turnId,
            runId,
            sessionId: node.sessionId,
            nodeId: node.nodeId,
            correlationId,
            taskId,
            sequence: node.activations,
            state: 'queued',
            inputs: activation.inputs,
            createdAt: this.iso(),
            updatedAt: this.iso(),
          });
        }
        if (turnId) {
          const inbox = this.queue.assignInboxToTurn(turnId, { now: this.iso(), limit: 200 });
          activation.messageIds = inbox.map((item) => item.message.id);
        }
        this.queue.createJob({
          id: randomUUID(),
          runId,
          sessionId: node.sessionId,
          turnId,
          kind: 'swarm.activation',
          payload: json(activation),
          idempotencyKey: `${runId}:${node.nodeId}:${node.activations}`,
          availableAt: this.iso(),
          maxAttempts: agent?.lifecycle.retry.maxAttempts ?? 1,
        });
        this.event(
          runId,
          'node.queued',
          { nodeId: node.nodeId, activation: node.activations },
          correlationId,
        );
      }
    }
  }
  async tick(): Promise<TickSummary> {
    if (this.stopped) return { claimed: 0, completed: 0, failed: 0 };
    this.recover();
    this.maintain();
    const leases: JobLease[] = [];
    for (let i = 0; i < this.globalConcurrency; i++) {
      const lease = this.queue.claimNext({
        owner: this.owner,
        now: this.iso(),
        leaseMs: this.leaseMs,
        globalConcurrency: this.globalConcurrency,
        kinds: ['swarm.activation', 'swarm.continuation'],
      });
      if (!lease) break;
      leases.push(lease);
    }
    const outcomes = await Promise.all(leases.map((lease) => this.execute(lease)));
    if (!this.stopped) this.maintain();
    return {
      claimed: leases.length,
      completed: outcomes.filter(Boolean).length,
      failed: outcomes.filter((value) => !value).length,
    };
  }
  private maintain(): void {
    for (const record of this.store.list())
      this.database.transaction(() => {
        const run = this.run(record.runId);
        if (terminal(run.state) || run.state === 'interrupted') return;
        const { snapshot, state } = this.load(run.id);
        if (this.now() >= Date.parse(run.createdAt) + run.limits.maxDurationMs) {
          this.fail(run.id, 'limit.duration', 'Run duration limit exhausted', state);
          this.save(run.id, state);
          return;
        }
        for (const approval of [...state.approvals])
          if (this.now() >= approval.deadline) {
            const current = this.runtime.getVersioned('approval', approval.id);
            if (current && ['pending', 'approved'].includes(current.value.state))
              this.runtime.update(
                'approval',
                { ...current.value, state: 'expired', decision: null },
                current.revision,
              );
            state.approvals = state.approvals.filter((item) => item.id !== approval.id);
            this.fail(run.id, 'approval.timeout', 'Human approval timed out', state);
          }
        if (run.state === 'queued')
          this.updateRun(run.id, { state: 'running', startedAt: run.startedAt ?? this.iso() });
        if (['running', 'queued'].includes(this.run(run.id).state))
          this.schedule(run.id, snapshot, state);
        this.save(run.id, state);
        this.settle(run.id);
      });
  }
  private async execute(lease: JobLease): Promise<boolean> {
    const activation = lease.job.payload as unknown as Activation;
    const abort = new AbortController();
    this.active.set(lease.job.id, { runId: lease.job.runId, abort });
    const timer = setInterval(
      () => {
        try {
          if (!this.queue.heartbeat(lease, this.iso(), this.leaseMs)) abort.abort();
        } catch {
          abort.abort();
        }
      },
      Math.max(25, Math.floor(this.leaseMs / 3)),
    );
    timer.unref();
    let timeout: ReturnType<typeof setTimeout> | undefined;
    let deadlineExpired = false;
    let runtimeOutcome: 'known' | 'uncertain' = 'known';
    try {
      const { snapshot } = this.load(lease.job.runId);
      const agent =
        lease.job.kind === 'swarm.continuation'
          ? undefined
          : this.agent(snapshot, activation.nodeId);
      this.database.transaction(() => {
        if (activation.turnId) {
          const old = this.runtime.get('agent_turn', activation.turnId)!;
          if (activation.messageIds.length)
            this.queue.assignInboxToTurn(activation.turnId, {
              messageIds: activation.messageIds,
              now: this.iso(),
              limit: 200,
            });
          if (old.state === 'queued')
            this.turn(activation.turnId, 'running', { startedAt: this.iso() });
          if (lease.job.sessionId) {
            if (this.runtime.get('agent_session', lease.job.sessionId)?.state === 'waiting')
              this.session(lease.job.sessionId, 'ready');
            this.session(lease.job.sessionId, 'running');
          }
        }
        this.event(
          lease.job.runId,
          'node.running',
          { nodeId: activation.nodeId, jobId: lease.job.id },
          activation.correlationId,
        );
      });
      let result: RuntimeResult;
      if (agent) {
        const executor = this.executors.get(agent.runtime.runtimeId);
        if (!executor || !lease.job.sessionId || !activation.turnId)
          throw new Error('Executor or execution session unavailable');
        runtimeOutcome = executor.replaySafety === 'safe' ? 'known' : 'uncertain';
        const turn = this.runtime.get('agent_turn', activation.turnId)!;
        const input = {
          runId: lease.job.runId,
          sessionId: lease.job.sessionId,
          turnId: activation.turnId,
          correlationId: activation.correlationId,
          agent: deepFreeze(clone(agent)) as PublishedAgentDefinition,
          inputs: clone(activation.inputs),
          messages: activation.messageIds.map((id) => this.queue.getMessage(id)),
          currentTask: activation.taskId
            ? (deepFreeze(
                clone(this.runtime.get('task', activation.taskId)!),
              ) as import('@swarm-studio/domain').Task)
            : null,
          inbox: activation.messageIds.map((id) => ({
            message: this.queue.getMessage(id),
            taskId: this.inboxTask(lease.job.runId, lease.job.sessionId!, id),
          })),
          attempt: lease.job.attempts,
          turnIndex: turn.sequence,
          signal: abort.signal,
          limits: deepFreeze(clone(agent.limits)),
          allowedTools: clone(agent.tools),
          destinations: snapshot.swarm.communicationChannels
            .filter((channel) => channel.enabled && channel.senderId === activation.nodeId)
            .map((channel) => ({
              nodeId: channel.recipientId,
              sessionId: this.load(lease.job.runId).state.nodes.find(
                (node) => node.nodeId === channel.recipientId,
              )!.sessionId!,
              messageTypes: [...channel.allowedMessageTypes],
            })),
          workspace: null,
        };
        const remaining = Math.min(
          agent.runtime.timeoutMs,
          agent.limits.maxDurationMs,
          Date.parse(this.run(lease.job.runId).createdAt) +
            this.run(lease.job.runId).limits.maxDurationMs -
            this.now(),
        );
        timeout = setTimeout(
          () => {
            deadlineExpired = true;
            abort.abort();
          },
          Math.max(1, remaining),
        );
        timeout.unref();
        const invocation = executeRuntimeTurn({
          database: this.database,
          queue: this.queue,
          lease,
          adapter: executor,
          input,
          now: () => this.iso(),
          event: (type, payload) =>
            this.queue.appendEvent({
              id: randomUUID(),
              runId: lease.job.runId,
              sessionId: lease.job.sessionId,
              turnId: activation.turnId,
              taskId: activation.taskId ?? null,
              correlationId: activation.correlationId,
              causationId: activation.turnId,
              type,
              occurredAt: this.iso(),
              actor: {
                kind: 'agent',
                runId: lease.job.runId,
                nodeId: activation.nodeId,
                sessionId: lease.job.sessionId!,
              },
              payload,
            }),
          usage: (usage) =>
            this.runtime.createUsage({
              id: `${lease.job.id}.usage.${lease.job.attempts}`,
              runId: lease.job.runId,
              sessionId: lease.job.sessionId,
              turnId: activation.turnId,
              toolInvocationId: null,
              runtimeId: executor.id,
              ...usage,
              recordedAt: this.iso(),
            }),
        });
        result = await Promise.race([
          invocation,
          new Promise<RuntimeResult>((_resolve, reject) => {
            const cancelled = () =>
              reject(
                new RuntimeExecutionError('Execution was aborted or timed out', {
                  code: deadlineExpired ? 'runtime.timeout' : 'execution.aborted',
                  category: deadlineExpired ? 'timeout' : 'cancelled',
                  retryable: false,
                  outcome: executor.replaySafety === 'safe' ? 'known' : 'uncertain',
                }),
              );
            if (abort.signal.aborted) cancelled();
            else abort.signal.addEventListener('abort', cancelled, { once: true });
          }),
        ]);
      } else
        result =
          lease.job.kind === 'swarm.continuation'
            ? { outputs: {}, completion: 'completed' }
            : this.controlResult(lease.job.runId, snapshot, activation);
      this.queue.commitLease(lease, this.iso(), () => {
        const { state, snapshot: currentSnapshot } = this.load(lease.job.runId);
        if (lease.job.kind === 'swarm.continuation')
          this.continueApproval(lease.job, currentSnapshot, state);
        else this.commitResult(lease.job, activation, currentSnapshot, state, result);
        this.schedule(lease.job.runId, currentSnapshot, state);
        this.save(lease.job.runId, state);
      });
      this.database.transaction(() => this.settle(lease.job.runId));
      return true;
    } catch (caught) {
      const error =
        deadlineExpired && caught instanceof RuntimeExecutionError
          ? new RuntimeExecutionError('Runtime deadline exhausted.', {
              code: 'runtime.timeout',
              category: 'timeout',
              retryable: false,
              outcome: runtimeOutcome,
            })
          : caught;
      if (this.stopped) return false;
      if (
        error instanceof ConflictError ||
        this.run(lease.job.runId).state === 'cancelled' ||
        this.run(lease.job.runId).state === 'cancelling'
      )
        return false;
      if (
        error instanceof ActionRejected ||
        (error instanceof Error && error.name === 'ZodError')
      ) {
        if (lease.job.sessionId)
          this.queue.recordRejected({
            id: randomUUID(),
            runId: lease.job.runId,
            senderSessionId: lease.job.sessionId,
            recipientNodeId: error instanceof ActionRejected ? error.recipientNodeId : null,
            reason: error instanceof ActionRejected ? error.code : 'action.invalid',
            occurredAt: this.iso(),
            details: { jobId: lease.job.id, turnId: activation.turnId },
          });
      }
      try {
        this.executionFailure(lease, activation, error);
      } catch (failure) {
        if (!(failure instanceof ConflictError)) throw failure;
      }
      return false;
    } finally {
      clearInterval(timer);
      if (timeout) clearTimeout(timeout);
      this.active.delete(lease.job.id);
    }
  }
  private controlResult(runId: string, snapshot: Snapshot, activation: Activation): RuntimeResult {
    const control = this.control(snapshot, activation.nodeId);
    if (!control) throw new Error('Control node missing');
    const entries = Object.entries(activation.inputs);
    const value: JsonValue = entries.length === 1 ? entries[0]![1] : activation.inputs;
    let outputs: JsonObject = {};
    if (control.kind === 'router') {
      if (entries.length !== 1)
        throw new Error('Router activation requires exactly one selected input');
      const result = routePayload(control, value, entries[0]![0]);
      if (!result.ok) throw new Error(result.diagnostics.map((item) => item.code).join(','));
      if (result.value.outputPortId !== null)
        outputs = objectEntries([[result.value.outputPortId, value]]);
    } else if (control.kind === 'transform') {
      const result = applyMapping(control.mapping, value);
      if (!result.ok) throw new Error(result.diagnostics.map((item) => item.code).join(','));
      outputs = objectEntries(control.outputPorts.map((port) => [port.id, result.value]));
    } else if (control.kind === 'join') {
      outputs = objectEntries(control.outputPorts.map((port) => [port.id, activation.inputs]));
    } else if (control.kind === 'human_approval') {
      // The actual suspended operation is created in the fenced result transaction.
      return { outputs: {}, completion: 'waiting_for_input' };
    } else if (control.kind !== 'end') {
      outputs = objectEntries(control.outputPorts.map((port) => [port.id, value]));
    }
    void runId;
    return { outputs, completion: 'completed' };
  }
  private commitResult(
    job: DurableJob,
    activation: Activation,
    snapshot: Snapshot,
    state: EngineCheckpoint,
    result: RuntimeResult,
  ): void {
    let parsed: RuntimeResult;
    try {
      parsed = validateRuntimeResult(result);
    } catch {
      throw new ActionRejected('result.invalid');
    }
    const normalized = json(parsed);
    const { artifacts, summary, usage, providerSessionId, diagnostics } = parsed;
    const metadata = validateRuntimeResultMetadata({
      ...(artifacts === undefined ? {} : { artifacts }),
      ...(summary === undefined ? {} : { summary }),
      ...(usage === undefined ? {} : { usage }),
      ...(providerSessionId === undefined ? {} : { providerSessionId }),
      ...(diagnostics === undefined ? {} : { diagnostics }),
    });
    for (const reference of metadata.artifacts ?? []) {
      const artifact = this.runtime.get('artifact', reference.artifactId);
      if (
        !artifact ||
        artifact.runId !== job.runId ||
        artifact.checksum !== reference.checksum ||
        artifact.mimeType !== reference.mimeType ||
        (artifact.taskId !== null && artifact.taskId !== (activation.taskId ?? null))
      )
        throw new ActionRejected('artifact.unauthorized');
    }
    if (Object.keys(metadata).length)
      this.queue.appendEvent({
        id: randomUUID(),
        runId: job.runId,
        sessionId: job.sessionId,
        turnId: activation.turnId,
        taskId: activation.taskId ?? null,
        correlationId: activation.correlationId,
        causationId: activation.turnId,
        type: 'runtime.result',
        occurredAt: this.iso(),
        actor: { kind: 'system', componentId: 'runtime-host' },
        payload: json(metadata),
      });
    const legacy = normalized.messages ?? [];
    if (!Array.isArray(legacy)) throw new ActionRejected('message.invalid');
    const legacyActions = legacy.map((value) => {
      if (
        value === null ||
        typeof value !== 'object' ||
        Array.isArray(value) ||
        Object.keys(value).some((key) => !['recipientNodeId', 'type', 'payload'].includes(key))
      )
        throw new ActionRejected('message.invalid');
      return {
        type: 'send_message',
        recipientNodeId: value.recipientNodeId,
        messageType: value.type,
        payload: value.payload,
      };
    });
    if (normalized.actions !== undefined && !Array.isArray(normalized.actions))
      throw new ActionRejected('action.invalid');
    const actions = OrchestrationActionsSchema.parse([
      ...Object.entries(json(normalized.outputs)).map(([portId, value]) => ({
        type: 'emit_output',
        portId,
        value,
      })),
      ...legacyActions,
      ...((normalized.actions ?? ([] as JsonValue[])) as JsonValue[]),
    ]);
    const outputs: JsonObject = {};
    for (const action of actions)
      if (action.type === 'emit_output') {
        if (Object.hasOwn(outputs, action.portId)) throw new ActionRejected('output.duplicate');
        outputs[action.portId] = action.value;
      }
    const completion = normalized.completion as RuntimeResult['completion'];
    const control = this.control(snapshot, activation.nodeId);
    const ports = this.ports(snapshot, activation.nodeId, 'output');
    for (const [portId, value] of Object.entries(outputs)) {
      const port = ports.find((port) => port.id === portId);
      if (!port) throw new ActionRejected('output.undeclared');
      try {
        this.validateValue(port, value);
      } catch {
        throw new ActionRejected('output.invalid_payload');
      }
    }
    if (
      completion === 'completed' &&
      (!control || !['end', 'human_approval', 'router'].includes(control.kind))
    )
      for (const port of ports)
        if (port.required && !Object.hasOwn(outputs, port.id))
          throw new ActionRejected('output.required');
    const node = state.nodes.find((item) => item.nodeId === activation.nodeId)!;
    if (control?.kind === 'human_approval') {
      const id = randomUUID();
      const parameters = json({
        nodeId: control.id,
        correlationId: activation.correlationId,
        inputs: activation.inputs,
        taskId: activation.taskId ?? null,
      });
      const fingerprint = createHash('sha256').update(JSON.stringify(parameters)).digest('hex');
      const deadline = this.now() + control.timeoutMs;
      this.runtime.createApproval({
        id,
        runId: job.runId,
        taskId: activation.taskId ?? null,
        requester: { kind: 'system', componentId: 'execution-engine' },
        source: 'control_node',
        operation: { id: job.id, kind: 'control.approve', parameters, fingerprint },
        reason: control.prompt,
        artifacts: [],
        createdAt: this.iso(),
        expiresAt: this.iso(deadline),
        onExpiry: 'reject',
        state: 'pending',
      });
      state.approvals.push({
        id,
        nodeId: control.id,
        correlationId: activation.correlationId,
        inputs: activation.inputs,
        taskId: activation.taskId ?? null,
        deadline,
        fingerprint,
      });
      node.waiting = true;
    } else {
      node.completed = completion === 'completed';
      node.waiting = completion === 'waiting_for_input';
      if (control?.kind === 'end') state.end = control.outcome;
      const agent = this.agent(snapshot, activation.nodeId);
      if (agent && job.sessionId)
        applyOrchestrationActions(
          {
            database: this.database,
            runId: job.runId,
            jobId: job.id,
            nodeId: activation.nodeId,
            sessionId: job.sessionId,
            taskId: activation.taskId ?? null,
            now: this.iso(),
            agent,
            agentForNode: (nodeId) => {
              const target = this.agent(snapshot, nodeId);
              const sessionId = state.nodes.find((item) => item.nodeId === nodeId)?.sessionId;
              return target && sessionId ? { agent: target, sessionId } : undefined;
            },
            send: (recipientNodeId, type, payload, taskId, position) =>
              this.sendMessage(
                job,
                activation,
                snapshot,
                state,
                { recipientNodeId, type, payload },
                taskId,
                position,
              ),
            emit: (portId, value) =>
              this.output(
                job.runId,
                snapshot,
                state,
                activation,
                portId,
                value,
                completion === 'completed',
              ),
            requestHuman: (action, taskId, position) =>
              this.createAgentApproval(
                job,
                activation,
                state,
                'agent_request',
                json({ type: action.type, reason: action.reason, details: action.details, taskId }),
                taskId,
                position,
                action.reason,
                action.artifacts,
              ),
            event: (type, payload) =>
              this.event(job.runId, type, payload, activation.correlationId),
          },
          actions,
        );
      else
        for (const [portId, value] of Object.entries(outputs))
          this.output(
            job.runId,
            snapshot,
            state,
            activation,
            portId,
            value,
            completion === 'completed',
          );
    }
    if (activation.turnId)
      this.turn(activation.turnId, 'completed', { outputs, endedAt: this.iso() });
    if (job.sessionId) this.session(job.sessionId, node.waiting ? 'waiting' : 'ready');
    this.event(
      job.runId,
      'node.completed',
      {
        nodeId: node.nodeId,
        outputPortIds: Object.keys(outputs),
        waiting: node.waiting,
        partial: activation.partial,
      },
      activation.correlationId,
    );
  }
  private output(
    runId: string,
    snapshot: Snapshot,
    state: EngineCheckpoint,
    activation: Activation,
    portId: string,
    value: JsonValue,
    completed = true,
  ): void {
    const previous = state.outputValues.find(
      (item) => item.nodeId === activation.nodeId && item.portId === portId,
    );
    if (previous) previous.value = clone(value);
    else state.outputValues.push({ nodeId: activation.nodeId, portId, value: clone(value) });
    const outputs = clone(this.run(runId).outputs);
    for (const binding of snapshot.swarm.outputs)
      if (binding.source.nodeId === activation.nodeId && binding.source.portId === portId) {
        this.validateValue(binding.port, value);
        Object.defineProperty(outputs, binding.port.id, {
          value: clone(value),
          enumerable: true,
          writable: true,
          configurable: true,
        });
      }
    this.updateRun(runId, { outputs });
    const sourcePort = this.ports(snapshot, activation.nodeId, 'output').find(
      (port) => port.id === portId,
    )!;
    for (const edge of snapshot.swarm.dataConnections)
      if (
        edge.source.nodeId === activation.nodeId &&
        edge.source.portId === portId &&
        (completed || edge.delivery === 'on_output')
      ) {
        const target = this.ports(snapshot, edge.target.nodeId, 'input').find(
          (port) => port.id === edge.target.portId,
        );
        const projection = projectConnectionPayload(edge, sourcePort, target, value);
        if (!projection.ok)
          throw new Error(projection.diagnostics.map((item) => item.code).join(','));
        if (projection.value.status === 'skipped') continue;
        const correlationId = edge.correlation === 'new' ? randomUUID() : activation.correlationId;
        if (edge.queue === 'latest')
          state.inputs = state.inputs.filter(
            (item) =>
              !(
                item.nodeId === edge.target.nodeId &&
                item.portId === edge.target.portId &&
                item.correlationId === correlationId &&
                (item.taskId ?? null) === (activation.taskId ?? null)
              ),
          );
        this.addInput(snapshot, state, {
          nodeId: edge.target.nodeId,
          portId: edge.target.portId,
          correlationId,
          value: projection.value.payload!,
          taskId: activation.taskId ?? null,
          trigger: edge.activation !== 'none',
          required: edge.required,
        });
        this.event(
          runId,
          'data.delivered',
          { connectionId: edge.id, targetNodeId: edge.target.nodeId, portId: edge.target.portId },
          correlationId,
        );
      }
  }
  private inboxTask(runId: string, sessionId: string, messageId: string): string | null {
    let afterSequence: number | undefined;
    do {
      const page = this.queue.listInbox(runId, sessionId, {
        limit: 200,
        includeProcessed: true,
        ...(afterSequence ? { afterSequence } : {}),
      });
      const record = page.items.find((item) => item.message.id === messageId);
      if (record) return record.taskId;
      afterSequence = page.nextCursor ?? undefined;
    } while (afterSequence !== undefined);
    throw new ActionRejected('inbox.unavailable');
  }
  private sendMessage(
    job: DurableJob,
    activation: Activation,
    snapshot: Snapshot,
    state: EngineCheckpoint,
    proposed: { recipientNodeId: string; type: MessageEnvelope['type']; payload: JsonValue },
    taskId: string | null,
    position: number,
    approved?: { id: string; message: MessageEnvelope },
  ): void {
    const senderNode = state.nodes.find((item) => item.nodeId === activation.nodeId);
    if (!senderNode?.sessionId) throw new ActionRejected('communication.sender');
    const recipientNode = state.nodes.find((item) => item.nodeId === proposed.recipientNodeId);
    if (!recipientNode?.sessionId)
      throw new ActionRejected('communication.recipient', proposed.recipientNodeId);
    const sender = {
      kind: 'agent' as const,
      runId: job.runId,
      nodeId: activation.nodeId,
      sessionId: senderNode.sessionId,
    };
    const channel = snapshot.swarm.communicationChannels.find(
      (item) =>
        item.senderId === activation.nodeId && item.recipientId === proposed.recipientNodeId,
    );
    const usage = state.channelUsage.find((item) => item.channelId === channel?.id);
    const message =
      approved?.message ??
      MessageEnvelopeSchema.parse({
        id: `${job.id}.message.${position}`,
        runId: job.runId,
        correlationId: activation.correlationId,
        causationId: activation.turnId,
        sender,
        recipient: {
          kind: 'agent',
          runId: job.runId,
          nodeId: recipientNode.nodeId,
          sessionId: recipientNode.sessionId,
        },
        type: proposed.type,
        payload: proposed.payload,
        createdAt: this.iso(),
      });
    // Pending exact operations reserve their channel and global budget until continued or denied.
    const reservations = state.approvals
      .filter((item) => item.kind === 'communication' && item.id !== approved?.id)
      .map((item) => {
        const parameters = json(item.operation!.parameters);
        const reservedChannel = json(parameters.channel);
        const reservedMessage = MessageEnvelopeSchema.parse(parameters.message);
        return {
          channelId: reservedChannel.id,
          senderNodeId:
            reservedMessage.sender.kind === 'agent' ? reservedMessage.sender.nodeId : null,
          at: Date.parse(reservedMessage.createdAt),
        };
      });
    const channelReservations = reservations.filter((item) => item.channelId === channel?.id);
    const senderCount = state.channelUsage
      .filter((item) =>
        snapshot.swarm.communicationChannels.some(
          (channel) => channel.id === item.channelId && channel.senderId === activation.nodeId,
        ),
      )
      .reduce((sum, item) => sum + item.timestamps.length, 0);
    if (
      senderCount + reservations.filter((item) => item.senderNodeId === activation.nodeId).length >=
        this.agent(snapshot, activation.nodeId)!.limits.maxMessages ||
      state.channelUsage.reduce((sum, item) => sum + item.timestamps.length, 0) +
        reservations.length >=
        this.run(job.runId).limits.maxMessages
    )
      throw new ActionRejected('communication.limit', proposed.recipientNodeId);
    const approval = approved ? this.runtime.get('approval', approved.id) : null;
    const decision = evaluateCommunication(snapshot.swarm.communicationChannels, message, {
      runId: job.runId,
      swarm: this.run(job.runId).swarm,
      authenticatedSender: sender,
      sessions: state.nodes
        .filter((item) => item.sessionId)
        .map((item) => ({
          kind: 'agent',
          runId: job.runId,
          nodeId: item.nodeId,
          sessionId: item.sessionId!,
        })),
      nowMs: this.now(),
      usage: {
        runId: job.runId,
        channelId: channel?.id ?? 'missing',
        acceptedCount: (usage?.timestamps.length ?? 0) + channelReservations.length,
        recentAcceptedAtMs: [
          ...(usage?.timestamps ?? []),
          ...channelReservations.map((item) => item.at),
        ],
      },
      policyApproval: null,
      approval: approval
        ? {
            id: approval.id,
            state: approval.state,
            expiresAtMs: approval.expiresAt === null ? null : Date.parse(approval.expiresAt),
            operation: approval.operation.parameters,
          }
        : null,
    });
    if (decision.status === 'denied')
      throw new ActionRejected(
        decision.diagnostics.map((item) => item.code).join(','),
        proposed.recipientNodeId,
      );
    if (decision.status === 'approval_required') {
      this.createAgentApproval(
        job,
        activation,
        state,
        'communication',
        json(decision.operation),
        taskId,
        position,
        'Authorize this exact agent message',
        [],
      );
      return;
    }
    this.queue.routeMessageWithJob(decision.operation.parameters.message, undefined, { taskId });
    if (usage) usage.timestamps.push(this.now());
    else state.channelUsage.push({ channelId: decision.channelId, timestamps: [this.now()] });
    if (decision.effects.consumeApprovalId) {
      const record = this.runtime.getVersioned('approval', decision.effects.consumeApprovalId)!;
      this.runtime.update(
        'approval',
        { ...record.value, state: 'consumed', consumedAt: this.iso() },
        record.revision,
      );
    }
    if (decision.activatesRecipient)
      state.triggers.push({
        nodeId: recipientNode.nodeId,
        correlationId: activation.correlationId,
        taskId,
        messageIds: [message.id],
      });
    this.event(
      job.runId,
      'message.accepted',
      { messageId: message.id, channelId: decision.channelId },
      activation.correlationId,
    );
  }
  private createAgentApproval(
    job: DurableJob,
    activation: Activation,
    state: EngineCheckpoint,
    kind: 'communication' | 'agent_request',
    operation: JsonObject,
    taskId: string | null,
    position: number,
    reason: string,
    artifacts: import('@swarm-studio/domain').ArtifactReference[],
  ): void {
    const id = `${job.id}.approval.${position}`;
    const fingerprint = createHash('sha256').update(JSON.stringify(operation)).digest('hex');
    const deadline =
      Date.parse(this.run(job.runId).createdAt) + this.run(job.runId).limits.maxDurationMs;
    const node = state.nodes.find((item) => item.nodeId === activation.nodeId)!;
    this.runtime.createApproval({
      id,
      runId: job.runId,
      taskId,
      requester: {
        kind: 'agent',
        runId: job.runId,
        nodeId: activation.nodeId,
        sessionId: node.sessionId!,
      },
      source: kind === 'communication' ? 'communication' : 'agent_escalation',
      operation: {
        id: `${job.id}.operation.${position}`,
        kind: kind === 'communication' ? 'communication.send' : 'agent.request',
        parameters: operation,
        fingerprint,
      },
      reason,
      artifacts,
      createdAt: this.iso(),
      expiresAt: this.iso(deadline),
      onExpiry: 'reject',
      state: 'pending',
    });
    state.approvals.push({
      id,
      nodeId: activation.nodeId,
      correlationId: activation.correlationId,
      inputs: {},
      deadline,
      fingerprint,
      kind,
      taskId,
      operation,
    });
    node.waiting = true;
    this.event(job.runId, 'approval.requested', { approvalId: id, kind }, activation.correlationId);
  }
  private continueApproval(job: DurableJob, snapshot: Snapshot, state: EngineCheckpoint): void {
    const approvalId = IdSchema.parse(job.payload.approvalId);
    const record = this.runtime.getVersioned('approval', approvalId);
    if (
      !record ||
      record.value.runId !== job.runId ||
      record.value.state !== 'approved' ||
      (record.value.expiresAt !== null && this.now() >= Date.parse(record.value.expiresAt))
    )
      throw new ActionRejected('approval.invalid');
    if (
      record.value.requester.kind !== 'agent' ||
      record.value.requester.nodeId !== job.payload.nodeId ||
      record.value.requester.sessionId !== job.sessionId ||
      record.value.taskId !== (job.payload.taskId ?? null)
    )
      throw new ActionRejected('approval.context');
    const recordFingerprint = createHash('sha256')
      .update(JSON.stringify(record.value.operation.parameters))
      .digest('hex');
    if (
      recordFingerprint !== record.value.operation.fingerprint ||
      job.payload.fingerprint !== recordFingerprint
    )
      throw new ActionRejected('approval.mutated');
    const activation = job.payload as unknown as Activation;
    if (record.value.operation.kind === 'communication.send') {
      const operation = record.value.operation.parameters;
      const parameters = json(operation.parameters);
      const message = MessageEnvelopeSchema.parse(parameters.message);
      if (message.correlationId !== activation.correlationId)
        throw new ActionRejected('approval.context');
      this.sendMessage(
        job,
        activation,
        snapshot,
        state,
        { recipientNodeId: message.recipient.nodeId, type: message.type, payload: message.payload },
        activation.taskId ?? null,
        0,
        { id: approvalId, message },
      );
    } else if (record.value.operation.kind === 'agent.request') {
      this.runtime.update(
        'approval',
        { ...record.value, state: 'consumed', consumedAt: this.iso() },
        record.revision,
      );
      this.event(job.runId, 'agent.request_resolved', { approvalId }, activation.correlationId);
    } else throw new ActionRejected('approval.operation');
    state.approvals = state.approvals.filter((item) => item.id !== approvalId);
    const node = state.nodes.find((item) => item.nodeId === activation.nodeId)!;
    node.waiting = state.approvals.some((item) => item.nodeId === node.nodeId);
    if (node.sessionId && !node.waiting) this.session(node.sessionId, 'ready');
  }
  private executionFailure(lease: JobLease, activation: Activation, error: unknown): void {
    this.database.transaction(() => {
      const { state, snapshot } = this.load(lease.job.runId);
      const agent = this.agent(snapshot, activation.nodeId);
      const executor = agent ? this.executors.get(agent.runtime.runtimeId) : undefined;
      const failure =
        error instanceof RuntimeExecutionError
          ? error
          : new RuntimeExecutionError('Execution failed validation or an internal handler', {
              code: 'execution.invalid',
              category: agent ? 'malformed_output' : 'provider',
              retryable: false,
              outcome: executor?.replaySafety === 'uncertain' ? 'uncertain' : 'known',
            });
      if (failure.outcome === 'uncertain') {
        // Complete the fenced queue mutation before exposing reconciliation status.
        this.queue.failLease(lease, this.iso(), failure.code);
        if (activation.turnId)
          this.turn(activation.turnId, 'interrupted', {
            failure: {
              code: failure.code,
              message: 'Execution outcome is uncertain; reconciliation required',
              details: {},
            },
          });
        if (lease.job.sessionId) this.session(lease.job.sessionId, 'interrupted');
        this.updateRun(lease.job.runId, {
          state: 'interrupted',
          failure: {
            code: failure.code,
            message: 'Reconcile the uncertain external outcome before recovery',
            details: {},
          },
        });
        state.diagnostics = [
          {
            code: failure.code,
            message: 'Execution outcome is uncertain; it was not repeated',
            nodeId: activation.nodeId,
          },
        ];
      } else if (
        failure.retryable &&
        lease.job.attempts < lease.job.maxAttempts &&
        executor?.replaySafety === 'safe'
      ) {
        const retry = agent!.lifecycle.retry;
        const delay = Math.min(
          retry.maxDelayMs,
          retry.initialDelayMs *
            (retry.backoff === 'exponential' ? 2 ** (lease.job.attempts - 1) : 1),
        );
        this.queue.retryLease(lease, {
          now: this.iso(),
          availableAt: this.iso(this.now() + delay),
          reason: failure.code,
        });
        this.event(
          lease.job.runId,
          'node.retry_queued',
          { nodeId: activation.nodeId, attempt: lease.job.attempts, delayMs: delay },
          activation.correlationId,
        );
      } else {
        this.queue.failLease(lease, this.iso(), failure.code);
        if (activation.turnId)
          this.turn(activation.turnId, 'failed', {
            endedAt: this.iso(),
            failure: { code: failure.code, message: 'Execution failed', details: {} },
          });
        if (lease.job.sessionId)
          this.session(
            lease.job.sessionId,
            agent?.lifecycle.onError === 'pause' ? 'ready' : 'failed',
          );
        if (agent?.lifecycle.onError === 'pause') {
          const node = state.nodes.find((item) => item.nodeId === activation.nodeId)!;
          node.waiting = true;
          state.diagnostics.push({
            code: failure.code,
            message:
              'Agent failed and requested pause; supply inputs or manually activate to retry',
            nodeId: activation.nodeId,
          });
          this.updateRun(lease.job.runId, { state: 'pausing' });
        } else if (snapshot.swarm.executionPolicy.failure === 'isolate') {
          state.diagnostics.push({
            code: 'branch.failed',
            message: failure.code,
            nodeId: activation.nodeId,
          });
        } else this.fail(lease.job.runId, failure.code, 'Node execution failed', state);
      }
      this.save(lease.job.runId, state);
      this.settle(lease.job.runId);
    });
  }
  private fail(runId: string, code: string, message: string, state: EngineCheckpoint): void {
    const run = this.run(runId);
    if (terminal(run.state)) return;
    state.diagnostics.push({ code, message });
    this.updateRun(runId, {
      state: 'failed',
      endedAt: this.iso(),
      failure: { code, message, details: {} },
    });
    this.queue.cancelRunJobs(runId, this.iso());
    for (const active of this.active.values()) if (active.runId === runId) active.abort.abort();
    for (const turn of this.allRecords('agent_turn', runId))
      if (['queued', 'running', 'waiting_for_approval'].includes(turn.state))
        this.turn(turn.id, 'cancelled', { endedAt: this.iso() });
    for (const session of this.allRecords('agent_session', runId))
      if (!['completed', 'failed', 'cancelled', 'interrupted'].includes(session.state))
        this.session(session.id, 'cancelled');
  }
  /** Prove inactive branches from closed activating sources; external obligations never disappear. */
  private inactiveNodes(snapshot: Snapshot, state: EngineCheckpoint): Set<string> {
    const arcs = [
      ...snapshot.swarm.dataConnections
        .filter((edge) => edge.enabled && edge.activation !== 'none')
        .map((edge) => ({ source: edge.source.nodeId, target: edge.target.nodeId })),
      ...snapshot.swarm.communicationChannels
        .filter((channel) => channel.enabled && channel.activatesRecipient)
        .map((channel) => ({ source: channel.senderId, target: channel.recipientId })),
    ];
    const closed = new Set(
      state.nodes
        .filter(
          (node) =>
            node.completed &&
            !node.waiting &&
            !state.inputs.some((input) => input.nodeId === node.nodeId && input.required) &&
            !state.triggers.some((trigger) => trigger.nodeId === node.nodeId),
        )
        .map((node) => node.nodeId),
    );
    const candidates = new Set(
      state.nodes
        .filter(
          (node) =>
            node.activations === 0 &&
            !node.waiting &&
            this.agent(snapshot, node.nodeId)?.activation.mode !== 'manual' &&
            !snapshot.swarm.inputs.some((binding) =>
              binding.targets.some((target) => target.nodeId === node.nodeId),
            ) &&
            !state.inputs.some((input) => input.nodeId === node.nodeId) &&
            !state.triggers.some((trigger) => trigger.nodeId === node.nodeId) &&
            !state.approvals.some((approval) => approval.nodeId === node.nodeId),
        )
        .map((node) => node.nodeId),
    );
    let changed = true;
    while (changed) {
      changed = false;
      for (const nodeId of candidates) {
        const incoming = arcs.filter((arc) => arc.target === nodeId);
        if (
          !incoming.length ||
          incoming.some((arc) => !closed.has(arc.source) && !candidates.has(arc.source))
        ) {
          candidates.delete(nodeId);
          changed = true;
        }
      }
    }
    // A disconnected feedback component has no closed-source evidence and cannot be skipped.
    const proven = new Set<string>();
    const frontier = [...closed];
    for (const source of frontier)
      for (const arc of arcs) {
        if (arc.source === source && candidates.has(arc.target) && !proven.has(arc.target)) {
          proven.add(arc.target);
          frontier.push(arc.target);
        }
      }
    return proven;
  }
  private settle(runId: string): void {
    let run = this.run(runId);
    if (terminal(run.state) || run.state === 'interrupted') return;
    const jobs = this.queue.listJobs(runId);
    const active = jobs.some((job) => job.state === 'running');
    const queued = jobs.some((job) => job.state === 'queued');
    if (run.state === 'pausing') {
      if (!active) this.updateRun(runId, { state: 'paused' });
      return;
    }
    if (['paused', 'waiting_for_input', 'waiting_for_approval'].includes(run.state)) return;
    if (run.state === 'cancelling') {
      if (!active) this.updateRun(runId, { state: 'cancelled', endedAt: this.iso() });
      return;
    }
    if (active || queued) return;
    const { snapshot, state } = this.load(runId);
    if (run.state === 'queued')
      run = this.updateRun(runId, { state: 'running', startedAt: run.startedAt ?? this.iso() });
    if (state.approvals.length) {
      this.updateRun(runId, { state: 'waiting_for_approval' });
      return;
    }
    if (state.end === 'failed') {
      this.fail(runId, 'end.failed', 'End control requested failure', state);
      this.save(runId, state);
      return;
    }
    if (state.end === 'cancelled') {
      this.cancel(runId);
      return;
    }
    if (state.diagnostics.some((item) => item.code === 'branch.failed')) {
      this.fail(runId, 'run.branch_failed', 'An isolated branch failed', state);
      this.save(runId, state);
      return;
    }
    const requiredPending = state.inputs.filter((item) => item.required);
    const waiting = state.nodes.some((item) => item.waiting);
    const condition = snapshot.swarm.executionPolicy.completion;
    const outputsReady =
      snapshot.swarm.outputs.length > 0 &&
      snapshot.swarm.outputs.every(
        (item) => !item.port.required || Object.hasOwn(run.outputs, item.port.id),
      );
    const inactive = this.inactiveNodes(snapshot, state);
    const allTerminal =
      state.nodes.length > 0 &&
      state.nodes.every((item) => item.completed || inactive.has(item.nodeId));
    const evidence =
      condition === 'end_node'
        ? state.end === 'completed'
        : condition === 'outputs_ready'
          ? outputsReady
          : allTerminal;
    const tasks = this.allRecords('task', runId);
    if (tasks.some((task) => task.state === 'failed')) {
      this.fail(
        runId,
        'task.failed',
        'A delegated task failed or exhausted its review limit',
        state,
      );
      this.save(runId, state);
      return;
    }
    const unresolvedTasks = tasks.some((task) => !['completed', 'cancelled'].includes(task.state));
    if (
      evidence &&
      !unresolvedTasks &&
      !requiredPending.length &&
      !waiting &&
      !state.triggers.length
    ) {
      for (const node of state.nodes)
        if (inactive.has(node.nodeId)) {
          node.skipped = true;
          this.event(runId, 'node.skipped', {
            nodeId: node.nodeId,
            reason: 'Activating sources closed without delivering work',
          });
        }
      this.save(runId, state);
      this.updateRun(runId, { state: 'completed', endedAt: this.iso() });
      for (const node of state.nodes)
        if (node.sessionId) {
          const session = this.runtime.get('agent_session', node.sessionId)!;
          if (['ready', 'waiting', 'suspended'].includes(session.state))
            this.session(node.sessionId, 'completed');
        }
      return;
    }
    const diagnostics: EngineDiagnostic[] = [];
    let futureTimeout = false;
    let external = waiting || unresolvedTasks;
    for (const node of state.nodes) {
      const inputs = state.inputs.filter((item) => item.nodeId === node.nodeId);
      const agent = this.agent(snapshot, node.nodeId);
      const control = this.control(snapshot, node.nodeId);
      if (agent?.activation.mode === 'manual' && (!node.completed || inputs.length > 0))
        external = true;
      if (!inputs.length && !node.completed) {
        const required = this.ports(snapshot, node.nodeId, 'input').filter((port) => port.required);
        if (
          required.some((port) =>
            snapshot.swarm.inputs.some((binding) =>
              binding.targets.some(
                (target) => target.nodeId === node.nodeId && target.portId === port.id,
              ),
            ),
          )
        )
          external = true;
        if (required.length)
          diagnostics.push({
            code: 'input.missing',
            message: 'Node has not received its required inputs',
            nodeId: node.nodeId,
            portIds: required.map((port) => port.id),
          });
      }
      for (const correlationId of new Set(inputs.map((item) => item.correlationId))) {
        const group = inputs.filter((item) => item.correlationId === correlationId);
        const missing = this.ports(snapshot, node.nodeId, 'input').filter(
          (port) => port.required && !group.some((item) => item.portId === port.id),
        );
        if (
          control?.kind === 'join' &&
          this.now() < Math.min(...group.map((item) => item.createdAtMs)) + control.timeoutMs
        )
          futureTimeout = true;
        if (
          missing.some((port) =>
            snapshot.swarm.inputs.some((binding) =>
              binding.targets.some(
                (target) => target.nodeId === node.nodeId && target.portId === port.id,
              ),
            ),
          )
        )
          external = true;
        diagnostics.push({
          code: 'input.incomplete',
          message: 'Correlated activation is waiting for required inputs or a trigger',
          nodeId: node.nodeId,
          correlationId,
          portIds: missing.map((item) => item.id),
        });
      }
    }
    state.diagnostics = diagnostics.length
      ? diagnostics
      : [
          {
            code: external ? 'run.waiting' : 'run.deadlock',
            message: external
              ? 'Execution awaits explicit input or manual activation'
              : 'Completion is unsatisfied and no executable work or external input remains',
          },
        ];
    this.save(runId, state);
    if (futureTimeout) return;
    if (external) this.updateRun(runId, { state: 'waiting_for_input' });
    else {
      this.fail(runId, 'run.deadlock', 'Graph stalled without satisfying completion', state);
      this.save(runId, state);
    }
  }
  private allRecords<K extends 'agent_session' | 'agent_turn' | 'task'>(kind: K, runId: string) {
    let cursor: string | undefined;
    const values: (K extends 'agent_session'
      ? AgentSession
      : K extends 'agent_turn'
        ? AgentTurn
        : import('@swarm-studio/domain').Task)[] = [];
    do {
      const page = this.runtime.list(kind, { runId, limit: 200, ...(cursor ? { cursor } : {}) });
      values.push(...(page.items as typeof values));
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    return values;
  }
  getRun(runId: string): RunExecutionView {
    const events: ExecutionEvent[] = [];
    let afterSequence = 0;
    let nextPage = true;
    while (nextPage) {
      const page = this.queue.listEvents(runId, { afterSequence, limit: 200 });
      events.push(...page.items);
      nextPage = page.nextCursor !== null;
      afterSequence = page.nextCursor ?? afterSequence;
    }
    return {
      run: this.run(runId),
      sessions: this.allRecords('agent_session', runId),
      turns: this.allRecords('agent_turn', runId),
      events,
      diagnostics: this.load(runId).state.diagnostics,
    };
  }
  pause(runId: string): SwarmRun {
    return this.database.transaction(() => {
      const run = this.run(runId);
      if (run.state === 'paused' || run.state === 'pausing') return run;
      if (run.state === 'queued')
        this.updateRun(runId, { state: 'running', startedAt: run.startedAt ?? this.iso() });
      this.updateRun(runId, { state: 'pausing' });
      this.settle(runId);
      return this.run(runId);
    });
  }
  resume(runId: string): SwarmRun {
    return this.database.transaction(() => {
      const run = this.run(runId);
      if (!['paused', 'waiting_for_input', 'waiting_for_approval'].includes(run.state))
        throw new Error('Run cannot resume from this state');
      const { state, snapshot } = this.load(runId);
      if (
        state.approvals.some((item) => this.runtime.get('approval', item.id)?.state !== 'approved')
      )
        throw new Error('Pending approvals must be resolved before resume');
      this.updateRun(runId, { state: 'queued' });
      this.schedule(runId, snapshot, state);
      this.save(runId, state);
      return this.run(runId);
    });
  }
  cancel(runId: string): SwarmRun {
    return this.database.transaction(() => {
      const run = this.run(runId);
      if (terminal(run.state)) return run;
      this.updateRun(runId, { state: run.state === 'created' ? 'cancelled' : 'cancelling' });
      this.queue.cancelRunJobs(runId, this.iso());
      for (const active of this.active.values()) if (active.runId === runId) active.abort.abort();
      for (const turn of this.allRecords('agent_turn', runId))
        if (['queued', 'running', 'waiting_for_approval', 'interrupted'].includes(turn.state))
          this.turn(turn.id, 'cancelled', { endedAt: this.iso() });
      for (const session of this.allRecords('agent_session', runId))
        if (!['completed', 'failed', 'cancelled'].includes(session.state))
          this.session(session.id, 'cancelled');
      for (const task of this.allRecords('task', runId))
        if (!['completed', 'failed', 'cancelled'].includes(task.state)) {
          const current = this.runtime.getVersioned('task', task.id)!;
          this.runtime.update(
            'task',
            { ...task, state: 'cancelled', completionVerdict: null, updatedAt: this.iso() },
            current.revision,
          );
        }
      const { state } = this.load(runId);
      for (const pending of state.approvals) {
        const current = this.runtime.getVersioned('approval', pending.id);
        if (current && ['pending', 'approved'].includes(current.value.state))
          this.runtime.update(
            'approval',
            {
              ...current.value,
              state: 'run_cancelled',
              decision: {
                action: 'cancel_run',
                userId: 'local-user',
                decidedAt: this.iso(),
                reason: 'Run cancelled by operator',
              },
            },
            current.revision,
          );
      }
      state.approvals = [];
      this.save(runId, state);
      if (this.run(runId).state === 'cancelling')
        this.updateRun(runId, { state: 'cancelled', endedAt: this.iso() });
      return this.run(runId);
    });
  }
  deliverInput(
    runId: string,
    input: { correlationId: string; inputs: JsonObject; idempotencyKey: string },
  ): SwarmRun {
    IdSchema.parse(input.correlationId);
    IdSchema.parse(input.idempotencyKey);
    return this.database.transaction(() => {
      const run = this.run(runId);
      if (terminal(run.state) || ['interrupted', 'cancelling'].includes(run.state))
        throw new Error('Run cannot accept input');
      const { snapshot, state } = this.load(runId);
      const values = json(input.inputs);
      this.validatePublic(snapshot, values, false);
      if (
        !this.queue.recordDelivery(
          runId,
          input.idempotencyKey,
          json({ kind: 'input', correlationId: input.correlationId, inputs: values }),
          this.iso(),
        )
      )
        return run;
      this.publicInputs(runId, snapshot, state, values, input.correlationId, false);
      if (['waiting_for_input', 'waiting_for_approval'].includes(run.state))
        this.updateRun(runId, { state: 'queued' });
      this.schedule(runId, snapshot, state);
      this.save(runId, state);
      return this.run(runId);
    });
  }
  activate(
    runId: string,
    input: {
      nodeId: string;
      correlationId: string;
      idempotencyKey: string;
      taskId?: string | null;
    },
  ): SwarmRun {
    IdSchema.parse(input.nodeId);
    if (input.taskId != null) IdSchema.parse(input.taskId);
    IdSchema.parse(input.correlationId);
    IdSchema.parse(input.idempotencyKey);
    return this.database.transaction(() => {
      const run = this.run(runId);
      if (terminal(run.state) || ['interrupted', 'cancelling'].includes(run.state))
        throw new Error('Run cannot activate');
      const { snapshot, state } = this.load(runId);
      if (!state.nodes.some((node) => node.nodeId === input.nodeId))
        throw new Error('Unknown activation node');
      if (input.taskId) {
        const task = this.runtime.get('task', input.taskId);
        if (
          !task ||
          task.runId !== runId ||
          ![task.assignedAgent, task.requestingIdentity].some(
            (identity) => identity?.kind === 'agent' && identity.nodeId === input.nodeId,
          )
        )
          throw new Error('Task does not belong to this activation');
      }
      if (
        !this.queue.recordDelivery(
          runId,
          input.idempotencyKey,
          json({
            kind: 'activation',
            nodeId: input.nodeId,
            correlationId: input.correlationId,
            taskId: input.taskId ?? null,
          }),
          this.iso(),
        )
      )
        return run;
      state.triggers.push({
        nodeId: input.nodeId,
        correlationId: input.correlationId,
        taskId: input.taskId ?? null,
        explicit: true,
        messageIds: [],
      });
      if (['waiting_for_input', 'waiting_for_approval'].includes(run.state))
        this.updateRun(runId, { state: 'queued' });
      this.schedule(runId, snapshot, state);
      this.save(runId, state);
      return this.run(runId);
    });
  }
  resolveApproval(
    runId: string,
    input: {
      approvalId: string;
      fingerprint: string;
      decision: 'approve' | 'reject';
      userId?: string;
    },
  ): SwarmRun {
    return this.database.transaction(() => {
      const run = this.run(runId);
      if (terminal(run.state) || ['interrupted', 'cancelling'].includes(run.state))
        throw new Error('Run cannot resolve approval');
      const { snapshot, state } = this.load(runId);
      const pending = state.approvals.find((item) => item.id === input.approvalId);
      const record = this.runtime.getVersioned('approval', input.approvalId);
      if (
        !pending ||
        !record ||
        record.value.runId !== runId ||
        record.value.state !== 'pending' ||
        pending.fingerprint !== input.fingerprint ||
        record.value.operation.fingerprint !== input.fingerprint
      )
        throw new Error('Approval does not match the pending operation');
      if (this.now() >= pending.deadline) throw new Error('Approval expired');
      const decision = {
        action: input.decision,
        userId: input.userId ?? 'local-user',
        decidedAt: this.iso(),
        reason: 'Local operator decision',
      };
      const resolved = this.runtime.update(
        'approval',
        {
          ...record.value,
          state: input.decision === 'approve' ? 'approved' : 'rejected',
          decision,
        },
        record.revision,
      );
      if (input.decision === 'reject' || !pending.kind)
        state.approvals = state.approvals.filter((item) => item.id !== pending.id);
      if (input.decision === 'reject')
        this.fail(
          runId,
          'approval.rejected',
          'Human approval rejected the control operation',
          state,
        );
      else if (pending.kind) {
        this.queue.createJob({
          id: randomUUID(),
          runId,
          sessionId: state.nodes.find((item) => item.nodeId === pending.nodeId)!.sessionId,
          turnId: null,
          kind: 'swarm.continuation',
          payload: json({
            nodeId: pending.nodeId,
            correlationId: pending.correlationId,
            taskId: pending.taskId ?? null,
            turnId: null,
            inputs: {},
            messageIds: [],
            partial: false,
            approvalId: pending.id,
            fingerprint: pending.fingerprint,
          }),
          idempotencyKey: `approval:${pending.id}`,
          availableAt: this.iso(),
          maxAttempts: 3,
        });
        if (['waiting_for_input', 'waiting_for_approval'].includes(run.state))
          this.updateRun(runId, { state: 'queued' });
      } else {
        this.runtime.update(
          'approval',
          { ...resolved.value, state: 'consumed', consumedAt: this.iso() },
          resolved.revision,
        );
        const control = this.control(snapshot, pending.nodeId)!;
        const activation: Activation = {
          nodeId: pending.nodeId,
          correlationId: pending.correlationId,
          taskId: pending.taskId ?? null,
          inputs: pending.inputs,
          messageIds: [],
          turnId: null,
          partial: false,
        };
        const entries = Object.entries(pending.inputs);
        const value: JsonValue = entries.length === 1 ? entries[0]![1] : pending.inputs;
        for (const port of control.outputPorts) {
          this.validateValue(port, value);
          this.output(runId, snapshot, state, activation, port.id, value);
        }
        const node = state.nodes.find((item) => item.nodeId === pending.nodeId)!;
        node.waiting = false;
        node.completed = true;
        if (['waiting_for_input', 'waiting_for_approval'].includes(run.state))
          this.updateRun(runId, { state: 'queued' });
        this.schedule(runId, snapshot, state);
      }
      this.save(runId, state);
      return this.run(runId);
    });
  }
  /** Trusted operator reconciliation records an established outcome; it never reruns the operation. */
  reconcile(
    runId: string,
    input: { turnId: string; outcome: 'completed' | 'failed' | 'cancelled'; outputs?: JsonObject },
  ): SwarmRun {
    return this.database.transaction(() => {
      if (this.run(runId).state !== 'interrupted')
        throw new Error('Only interrupted runs require reconciliation');
      const turn = this.runtime.get('agent_turn', input.turnId);
      if (!turn || turn.runId !== runId || turn.state !== 'interrupted')
        throw new Error('Turn is not awaiting reconciliation');
      const job = this.queue.listJobs(runId).find((job) => job.turnId === turn.id);
      if (!job) throw new Error('Interrupted job not found');
      const { snapshot, state } = this.load(runId);
      if (input.outcome === 'cancelled') return this.cancel(runId);
      this.queue.reconcileJob(job.id, this.iso(), input.outcome);
      if (input.outcome === 'failed') {
        this.turn(turn.id, 'failed', {
          endedAt: this.iso(),
          failure: {
            code: 'reconciliation.failed',
            message: 'Operator confirmed failure',
            details: {},
          },
        });
        this.session(turn.sessionId, 'failed');
        this.fail(
          runId,
          'reconciliation.failed',
          'Operator confirmed interrupted operation failed',
          state,
        );
      } else {
        this.queue.reconcileInboxTurn(turn.id, {
          messageIds: (job.payload as unknown as Activation).messageIds,
          now: this.iso(),
        });
        this.updateRun(runId, { state: 'queued', failure: null });
        this.commitResult(job, job.payload as unknown as Activation, snapshot, state, {
          outputs: json(input.outputs ?? {}),
          completion: 'completed',
        });
        const unresolved = this.allRecords('agent_turn', runId).some(
          (item) => item.state === 'interrupted',
        );
        if (unresolved) this.updateRun(runId, { state: 'interrupted' });
        else this.schedule(runId, snapshot, state);
        state.diagnostics = state.diagnostics.filter((item) => item.nodeId !== turn.nodeId);
      }
      this.event(
        runId,
        'turn.reconciled',
        { turnId: turn.id, outcome: input.outcome },
        turn.correlationId,
      );
      this.save(runId, state);
      return this.run(runId);
    });
  }
  /** Abort local invocations; leases remain durable and recovery classifies their outcomes. */
  stop(): void {
    this.stopped = true;
    for (const active of this.active.values()) active.abort.abort();
  }
  recover(): { requeued: number; interrupted: number } {
    let requeued = 0;
    let interrupted = 0;
    this.queue.interruptExpired(this.iso());
    const stale = this.store
      .list()
      .flatMap((record) =>
        this.queue.listJobs(record.runId).filter((job) => job.state === 'interrupted'),
      );
    for (const job of stale)
      this.database.transaction(() => {
        const run = this.run(job.runId);
        if (terminal(run.state)) return;
        const { snapshot, state } = this.load(job.runId);
        const activation = job.payload as unknown as Activation;
        if (job.kind === 'swarm.continuation' && job.attempts >= job.maxAttempts) {
          this.queue.reconcileJob(job.id, this.iso(), 'failed');
          this.fail(
            job.runId,
            'recovery.continuation_limit',
            'Approval continuation recovery limit exhausted',
            state,
          );
          this.save(job.runId, state);
          return;
        }
        if (
          run.state === 'interrupted' &&
          state.diagnostics.some(
            (item) => item.code === 'recovery.reconciliation' && item.nodeId === activation.nodeId,
          ) &&
          (!activation.turnId ||
            this.runtime.get('agent_turn', activation.turnId)?.state === 'interrupted')
        )
          return;
        if (activation.turnId) {
          const turn = this.runtime.get('agent_turn', activation.turnId);
          if (turn && ['completed', 'failed', 'cancelled'].includes(turn.state)) return;
        }
        const agent = this.agent(snapshot, activation.nodeId);
        const safe =
          job.kind === 'swarm.continuation' ||
          !agent ||
          this.executors.get(agent.runtime.runtimeId)?.replaySafety === 'safe';
        if (
          safe &&
          job.attempts < job.maxAttempts &&
          !terminal(this.run(job.runId).state) &&
          this.run(job.runId).state !== 'interrupted'
        ) {
          this.queue.requeueInterrupted(job.id, { now: this.iso(), availableAt: this.iso() });
          this.event(job.runId, 'job.recovered', { jobId: job.id });
          requeued++;
        } else {
          if (activation.turnId) {
            const turn = this.runtime.get('agent_turn', activation.turnId)!;
            if (turn.state === 'queued') this.turn(turn.id, 'running');
            if (['queued', 'running', 'waiting_for_approval'].includes(turn.state))
              this.turn(turn.id, 'interrupted');
          }
          if (job.sessionId) {
            const session = this.runtime.get('agent_session', job.sessionId)!;
            if (session.state === 'ready') this.session(session.id, 'running');
            this.session(job.sessionId, 'interrupted');
          }
          if (!terminal(this.run(job.runId).state) && this.run(job.runId).state !== 'interrupted')
            this.updateRun(job.runId, {
              state: 'interrupted',
              failure: {
                code: 'recovery.reconciliation',
                message: safe
                  ? 'Recovery retry budget exhausted; explicit reconciliation required'
                  : 'Unknown external outcome; explicit reconciliation required',
                details: {},
              },
            });
          state.diagnostics.push({
            code: 'recovery.reconciliation',
            message: 'Interrupted work was not replayed',
            nodeId: activation.nodeId,
          });
          this.save(job.runId, state);
          interrupted++;
        }
      });
    return { requeued, interrupted };
  }
}
