import {
  AgentIdentitySchema,
  CommunicationChannelSchema,
  DefinitionReferenceSchema,
  IdSchema,
  MessageEnvelopeSchema,
  checkJsonBounds,
  validatePayload,
  type CommunicationChannel,
  type ExecutionIdentity,
  type MessageEnvelope,
} from '@swarm-studio/domain';

type AgentIdentity = Extract<ExecutionIdentity, { kind: 'agent' }>;
type SwarmReference = { definitionId: string; versionId: string };
export interface CommunicationOperation {
  kind: 'communication.send';
  parameters: {
    swarm: SwarmReference;
    channel: CommunicationChannel;
    message: MessageEnvelope;
  };
}
export interface CommunicationUsage {
  runId: string;
  channelId: string;
  /** Cumulative accepted/reserved sends in this run/channel, across session replacements. */
  acceptedCount: number;
  /** Accepted/reserved timestamps for the entire current rate window, including duplicates. */
  recentAcceptedAtMs: number[];
}
/**
 * Engine-only inputs, resolved from the pinned run, authenticated session, and approval service.
 * Never construct this context from model arguments, incoming messages, or frontend state.
 * A typed object is not authentication. The caller owns the trust boundary and snapshot integrity.
 */
export interface TrustedCommunicationContext {
  runId: string;
  swarm: SwarmReference;
  authenticatedSender: AgentIdentity;
  /** Authoritative current sessions: exactly one per node, unique session identifiers. */
  sessions: AgentIdentity[];
  nowMs: number;
  usage: CommunicationUsage;
  policyApproval: 'required' | 'not_required' | null;
  approval: {
    id: string;
    state:
      | 'pending'
      | 'approved'
      | 'rejected'
      | 'revision_requested'
      | 'task_cancelled'
      | 'run_cancelled'
      | 'expired'
      | 'consumed';
    expiresAtMs: number | null;
    operation: CommunicationOperation;
  } | null;
}
export interface CommunicationDiagnostic {
  severity: 'error';
  code: string;
  message: string;
  entityIds: string[];
}
export type CommunicationDecision =
  | { status: 'denied'; diagnostics: CommunicationDiagnostic[] }
  | { status: 'approval_required'; operation: CommunicationOperation }
  | {
      status: 'authorized';
      operation: CommunicationOperation;
      channelId: string;
      activatesRecipient: boolean;
      effects: { recordAcceptance: true; consumeApprovalId?: string };
    };
const deny = (code: string, message: string, entityIds: string[] = []): CommunicationDecision => ({
  status: 'denied',
  diagnostics: [{ severity: 'error', code, message, entityIds }],
});
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const object = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const keys = (value: Record<string, unknown>, expected: string[]): boolean =>
  Object.keys(value).length === expected.length &&
  expected.every((key) => Object.hasOwn(value, key));
const clock = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const identityEqual = (a: AgentIdentity, b: AgentIdentity): boolean =>
  a.runId === b.runId && a.nodeId === b.nodeId && a.sessionId === b.sessionId;
function canonical(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  return `{${Object.keys(value)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonical((value as Record<string, unknown>)[key])}`)
    .join(',')}}`;
}
function validContext(value: unknown): value is TrustedCommunicationContext {
  if (
    !object(value) ||
    !keys(value, [
      'runId',
      'swarm',
      'authenticatedSender',
      'sessions',
      'nowMs',
      'usage',
      'policyApproval',
      'approval',
    ]) ||
    !IdSchema.safeParse(value.runId).success ||
    !DefinitionReferenceSchema.safeParse(value.swarm).success ||
    !AgentIdentitySchema.safeParse(value.authenticatedSender).success ||
    !clock(value.nowMs) ||
    !Array.isArray(value.sessions) ||
    value.sessions.length === 0 ||
    !value.sessions.every((session) => AgentIdentitySchema.safeParse(session).success) ||
    ![null, 'required', 'not_required'].includes(value.policyApproval as string | null)
  )
    return false;
  const sessions = value.sessions as AgentIdentity[];
  if (
    sessions.some((session) => session.runId !== value.runId) ||
    new Set(sessions.map((session) => session.nodeId)).size !== sessions.length ||
    new Set(sessions.map((session) => session.sessionId)).size !== sessions.length
  )
    return false;
  const usage = value.usage;
  if (
    !object(usage) ||
    !keys(usage, ['runId', 'channelId', 'acceptedCount', 'recentAcceptedAtMs']) ||
    !IdSchema.safeParse(usage.runId).success ||
    !IdSchema.safeParse(usage.channelId).success ||
    !clock(usage.acceptedCount) ||
    !Array.isArray(usage.recentAcceptedAtMs) ||
    usage.recentAcceptedAtMs.length > usage.acceptedCount ||
    !usage.recentAcceptedAtMs.every((time) => clock(time) && time <= (value.nowMs as number))
  )
    return false;
  const approval = value.approval;
  return (
    approval === null ||
    (object(approval) &&
      keys(approval, ['id', 'state', 'expiresAtMs', 'operation']) &&
      IdSchema.safeParse(approval.id).success &&
      [
        'pending',
        'approved',
        'rejected',
        'revision_requested',
        'task_cancelled',
        'run_cancelled',
        'expired',
        'consumed',
      ].includes(approval.state as string) &&
      (approval.expiresAtMs === null || clock(approval.expiresAtMs)) &&
      object(approval.operation))
  );
}
/**
 * Pure policy evaluation only. No message delivery, scheduling, approval authentication, or durability.
 * Future callers must atomically reserve usage, consume the exact approval, and persist the message;
 * reusing snapshots can otherwise authorize concurrent sends or replay. Data edges confer no grant.
 * Channels must come from the engine-resolved immutable run definition, never model-provided policy.
 * Size applies to the normalized pending envelope serialized as compact UTF-8 JSON. Resource bounds
 * also cap candidate envelopes at 1 MiB. The caller must persist that same normalized envelope.
 */
export function evaluateCommunication(
  channels: unknown,
  candidate: unknown,
  context: unknown,
): CommunicationDecision {
  try {
    return evaluate(channels, candidate, context);
  } catch {
    return deny('communication.invalid', 'Expected bounded plain JSON policy inputs');
  }
}
function evaluate(channels: unknown, candidate: unknown, context: unknown): CommunicationDecision {
  if (
    checkJsonBounds(channels, 4_194_304).length ||
    checkJsonBounds(candidate, 1_048_576).length ||
    checkJsonBounds(context, 4_194_304).length ||
    !validContext(context)
  )
    return deny(
      'communication.context',
      'Expected bounded policy inputs and valid trusted execution context',
    );
  if (!Array.isArray(channels))
    return deny('communication.policy', 'Expected communication channel definitions');
  const parsedChannels: CommunicationChannel[] = [];
  for (const raw of channels) {
    const parsed = CommunicationChannelSchema.safeParse(raw);
    if (!parsed.success)
      return deny('communication.policy', 'Invalid communication channel definition');
    // Retain legitimate own payload-schema keys rather than recursive parser normalization.
    parsedChannels.push({
      ...parsed.data,
      ...(Object.hasOwn(raw as object, 'payloadSchema')
        ? { payloadSchema: clone((raw as CommunicationChannel).payloadSchema!) }
        : {}),
    });
  }
  if (new Set(parsedChannels.map((channel) => channel.id)).size !== parsedChannels.length)
    return deny('communication.duplicate', 'Communication channel identifiers must be unique');
  const parsed = MessageEnvelopeSchema.safeParse(candidate);
  if (!parsed.success) return deny('communication.message', 'Invalid message envelope');
  const message = { ...parsed.data, payload: clone((candidate as MessageEnvelope).payload) };
  if (
    message.delivery !== 'pending' ||
    message.deliveredAt !== null ||
    message.processedAt !== null
  )
    return deny('communication.lifecycle', 'A proposed message must be pending and unprocessed');
  const sender = context.authenticatedSender;
  if (
    message.sender.kind !== 'agent' ||
    message.runId !== context.runId ||
    !identityEqual(message.sender, sender) ||
    sender.runId !== context.runId ||
    !context.sessions.some((session) => identityEqual(session, sender)) ||
    !context.sessions.some((session) => identityEqual(session, message.recipient))
  )
    return deny(
      'communication.identity',
      'Message identities must match authenticated run sessions',
    );
  const matches = parsedChannels.filter(
    (channel) =>
      channel.senderId === sender.nodeId && channel.recipientId === message.recipient.nodeId,
  );
  if (matches.length !== 1)
    return deny(
      'communication.direction',
      'Exactly one directional communication channel is required',
    );
  const channel = matches[0]!;
  const ids = [channel.id, sender.nodeId, message.recipient.nodeId];
  if (!channel.enabled)
    return deny('communication.disabled', 'Communication channel is disabled', ids);
  if (!channel.allowedMessageTypes.includes(message.type))
    return deny('communication.type', 'Message type is not allowed by this channel', ids);
  if (checkJsonBounds(message, channel.maxMessageBytes).length)
    return deny(
      'communication.size',
      'Message envelope exceeds channel size or JSON resource limits',
      ids,
    );
  if (
    channel.payloadSchema !== undefined &&
    validatePayload(channel.payloadSchema, message.payload).length
  )
    return deny('communication.payload', 'Message payload does not match the channel schema', ids);
  const usage = context.usage;
  if (usage.runId !== context.runId || usage.channelId !== channel.id)
    return deny('communication.usage', 'Usage snapshot must match this run and channel', ids);
  if (channel.maxMessages !== null && usage.acceptedCount >= channel.maxMessages)
    return deny('communication.count', 'Channel message count limit is exhausted', ids);
  if (
    channel.rateLimit &&
    usage.recentAcceptedAtMs.filter((time) => time > context.nowMs - channel.rateLimit!.windowMs)
      .length >= channel.rateLimit.count
  )
    return deny('communication.rate', 'Channel message rate limit is exhausted', ids);
  if (channel.approval === 'policy' && context.policyApproval === null)
    return deny(
      'communication.approval_policy',
      'Channel approval policy requires trusted resolution',
      ids,
    );
  const requiresApproval =
    channel.approval === 'always' ||
    (channel.approval === 'policy' && context.policyApproval === 'required');
  const operation: CommunicationOperation = {
    kind: 'communication.send',
    parameters: { swarm: clone(context.swarm), channel: clone(channel), message },
  };
  if (requiresApproval) {
    const approval = context.approval;
    if (approval === null) return { status: 'approval_required', operation };
    if (
      approval.state !== 'approved' ||
      (approval.expiresAtMs !== null && approval.expiresAtMs <= context.nowMs) ||
      canonical(approval.operation) !== canonical(operation)
    )
      return deny(
        'communication.approval',
        'Approval must be current, unconsumed, and bound to this exact operation',
        ids,
      );
    return {
      status: 'authorized',
      operation,
      channelId: channel.id,
      activatesRecipient: channel.activatesRecipient,
      effects: { recordAcceptance: true, consumeApprovalId: approval.id },
    };
  }
  return {
    status: 'authorized',
    operation,
    channelId: channel.id,
    activatesRecipient: channel.activatesRecipient,
    effects: { recordAcceptance: true },
  };
}
