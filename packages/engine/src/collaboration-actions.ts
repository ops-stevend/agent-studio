import {
  ExecutionLimitsSchema,
  TASK_TRANSITIONS,
  OrchestrationActionsSchema,
  type ArtifactReference,
  type AgentIdentity,
  type JsonObject,
  type JsonValue,
  type OrchestrationAction,
  type PublishedAgentDefinition,
  type RuntimeResult,
  type Task,
} from '@swarm-studio/domain';
import { RuntimeRepository, ValidationError, type DatabaseContext } from '@swarm-studio/database';

export class ActionRejected extends Error {
  constructor(
    readonly code: string,
    readonly recipientNodeId: string | null = null,
  ) {
    super(code);
  }
}
export interface ActionContext {
  database: DatabaseContext;
  runId: string;
  jobId: string;
  nodeId: string;
  sessionId: string;
  taskId: string | null;
  now: string;
  agent: PublishedAgentDefinition;
  agentForNode(nodeId: string): { agent: PublishedAgentDefinition; sessionId: string } | undefined;
  send(
    recipientNodeId: string,
    type: NonNullable<RuntimeResult['messages']>[number]['type'],
    payload: JsonValue,
    taskId: string | null,
    position: number,
  ): void;
  emit(portId: string, value: JsonValue): void;
  requestHuman(
    action: Extract<OrchestrationAction, { type: 'request_approval' | 'escalate_to_human' }>,
    taskId: string | null,
    position: number,
  ): void;
  event(type: string, payload: JsonObject): void;
}
/** Called only inside a fenced result transaction; any rejection rolls back the whole result. */
export function applyOrchestrationActions(context: ActionContext, proposed: unknown): void {
  const actions = OrchestrationActionsSchema.parse(proposed);
  const repo = new RuntimeRepository(context.database);
  const run = repo.get('swarm_run', context.runId)!;
  const sender: AgentIdentity = {
    kind: 'agent',
    runId: context.runId,
    nodeId: context.nodeId,
    sessionId: context.sessionId,
  };
  const artifacts = (refs: ArtifactReference[]) => {
    for (const ref of refs) {
      const artifact = repo.get('artifact', ref.artifactId);
      if (
        !artifact ||
        artifact.runId !== context.runId ||
        artifact.checksum !== ref.checksum ||
        artifact.mimeType !== ref.mimeType
      )
        throw new ActionRejected('artifact.unauthorized');
    }
  };
  function task(id?: string): Task {
    const taskId = id ?? context.taskId;
    const value = taskId ? repo.get('task', taskId) : undefined;
    if (!value || value.runId !== context.runId) throw new ActionRejected('task.unavailable');
    return value;
  }
  function role(value: Task, which: 'assigned' | 'requester') {
    const identity = which === 'assigned' ? value.assignedAgent : value.requestingIdentity;
    if (
      identity?.kind !== 'agent' ||
      identity.sessionId !== sender.sessionId ||
      identity.nodeId !== sender.nodeId
    )
      throw new ActionRejected('task.unauthorized');
  }
  function update(value: Task, patch: Partial<Task>) {
    if (
      patch.state &&
      patch.state !== value.state &&
      !TASK_TRANSITIONS[value.state].includes(patch.state)
    )
      throw new ActionRejected('task.invalid_transition');
    const record = repo.getVersioned('task', value.id)!;
    try {
      repo.update('task', { ...value, ...patch, updatedAt: context.now }, record.revision);
    } catch (error) {
      if (error instanceof ValidationError) throw new ActionRejected('task.invalid_transition');
      throw error;
    }
    context.event('task.changed', {
      taskId: value.id,
      state: patch.state ?? value.state,
      revisionCount: patch.revisionCount ?? value.revisionCount,
    });
  }
  actions.forEach((action, index) => {
    if (action.type === 'send_message') {
      context.send(
        action.recipientNodeId,
        action.messageType,
        action.payload,
        context.taskId,
        index,
      );
      return;
    }
    if (action.type === 'emit_output') {
      context.emit(action.portId, action.value);
      return;
    }
    if (action.type === 'delegate_task') {
      const recipient = context.agentForNode(action.recipientNodeId);
      if (!recipient || recipient.sessionId === context.sessionId)
        throw new ActionRejected('task.invalid_assignee', action.recipientNodeId);
      const parentId = action.parentTaskId === undefined ? context.taskId : action.parentTaskId;
      const parent = parentId ? task(parentId) : null;
      if (parent) {
        const authorized = [parent.assignedAgent, parent.requestingIdentity].some(
          (identity) => identity?.kind === 'agent' && identity.sessionId === sender.sessionId,
        );
        if (!authorized || ['completed', 'failed', 'cancelled'].includes(parent.state))
          throw new ActionRejected('task.invalid_parent');
      }
      const sources = [
        run.limits,
        context.agent.limits,
        recipient.agent.limits,
        ...(parent ? [parent.limits] : []),
      ];
      const limits = ExecutionLimitsSchema.parse(
        Object.fromEntries(
          Object.entries(run.limits).map(([key, value]) => {
            const entries = sources
              .map((source) => source[key as keyof typeof source])
              .filter((entry): entry is number => typeof entry === 'number');
            return [key, entries.length ? Math.min(...entries) : value];
          }),
        ),
      );
      const id = `${context.jobId}.task.${index}`;
      const assigned = {
        kind: 'agent' as const,
        runId: context.runId,
        nodeId: action.recipientNodeId,
        sessionId: recipient.sessionId,
      };
      repo.createTask({
        id,
        runId: context.runId,
        parentTaskId: parentId,
        objective: action.objective,
        requirements: action.requirements,
        acceptanceCriteria: action.acceptanceCriteria,
        assignedAgent: assigned,
        requestingIdentity: sender,
        state: 'assigned',
        limits,
        createdAt: context.now,
        updatedAt: context.now,
      });
      context.send(
        action.recipientNodeId,
        'task_assignment',
        {
          taskId: id,
          objective: action.objective,
          requirements: action.requirements,
          acceptanceCriteria: action.acceptanceCriteria,
        },
        id,
        index,
      );
      context.event('task.created', { taskId: id, assignedNodeId: action.recipientNodeId });
      return;
    }
    if (action.type === 'request_information') {
      const current = action.taskId || context.taskId ? task(action.taskId) : null;
      if (current) {
        const related = [current.assignedAgent, current.requestingIdentity].some(
          (identity) => identity?.kind === 'agent' && identity.sessionId === sender.sessionId,
        );
        if (!related) throw new ActionRejected('task.unauthorized');
      }
      context.send(
        action.recipientNodeId,
        'information_request',
        { question: action.question, ...(current ? { taskId: current.id } : {}) },
        current?.id ?? null,
        index,
      );
      return;
    }
    if (action.type === 'request_approval' || action.type === 'escalate_to_human') {
      const current = action.taskId || context.taskId ? task(action.taskId) : null;
      if (current) {
        const related = [current.assignedAgent, current.requestingIdentity].some(
          (identity) => identity?.kind === 'agent' && identity.sessionId === sender.sessionId,
        );
        if (!related) throw new ActionRejected('task.unauthorized');
      }
      artifacts(action.artifacts);
      context.requestHuman(action, current?.id ?? null, index);
      return;
    }
    const current = task(action.taskId);
    if (['completed', 'failed', 'cancelled'].includes(current.state))
      throw new ActionRejected('task.terminal');
    if (action.type === 'request_revision' || action.type === 'complete_task')
      role(current, 'requester');
    else role(current, 'assigned');
    if (action.type === 'acknowledge_task') {
      update(current, { state: 'acknowledged' });
      return;
    }
    if (action.type === 'report_progress') {
      update(current, { state: 'in_progress', submissionSummary: action.summary });
      return;
    }
    if (action.type === 'fail_task') {
      update(current, {
        state: 'failed',
        completionVerdict: 'failed',
        submissionSummary: action.reason,
      });
      return;
    }
    if (action.type === 'submit_result' || action.type === 'request_review') {
      artifacts(action.artifacts);
      update(current, {
        state: 'awaiting_review',
        submissionSummary: action.summary,
        artifacts: action.artifacts,
      });
      if (current.requestingIdentity.kind !== 'agent')
        throw new ActionRejected('task.reviewer_unavailable');
      context.send(
        current.requestingIdentity.nodeId,
        'review_request',
        { taskId: current.id, summary: action.summary, artifacts: action.artifacts },
        current.id,
        index,
      );
      return;
    }
    if (action.type === 'request_revision') {
      if (current.state !== 'awaiting_review') throw new ActionRejected('task.not_awaiting_review');
      for (const finding of action.findings)
        if (finding.artifactId !== null) {
          const artifact = repo.get('artifact', finding.artifactId);
          if (!artifact || artifact.runId !== context.runId)
            throw new ActionRejected('artifact.unauthorized');
        }
      const findings = action.findings.map((finding, ordinal) => ({
        ...finding,
        id: `${context.jobId}.finding.${index}.${ordinal}`,
        reviewer: sender,
        createdAt: context.now,
      }));
      if (
        current.revisionCount >=
        Math.min(
          current.limits.maxRevisions,
          run.limits.maxRevisions,
          context.agent.limits.maxRevisions,
        )
      ) {
        update(current, {
          state: 'failed',
          completionVerdict: 'failed',
          submissionSummary: 'Review revision limit exhausted',
          reviewFindings: [...current.reviewFindings, ...findings],
        });
        context.event('task.revision_limit', {
          taskId: current.id,
          revisionCount: current.revisionCount,
        });
        return;
      }
      update(current, {
        state: 'revision_requested',
        revisionCount: current.revisionCount + 1,
        reviewFindings: [...current.reviewFindings, ...findings],
      });
      if (!current.assignedAgent) throw new ActionRejected('task.assignee_unavailable');
      context.send(
        current.assignedAgent.nodeId,
        'review_feedback',
        { taskId: current.id, findings: action.findings, revisionCount: current.revisionCount + 1 },
        current.id,
        index,
      );
      return;
    }
    update(current, {
      state: 'completed',
      completionVerdict: 'accepted',
      submissionSummary: action.summary,
    });
  });
}
