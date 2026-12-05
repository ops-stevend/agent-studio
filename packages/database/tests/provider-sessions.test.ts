import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrateDatabase } from '../src/migrations.js';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { openDatabase, type DatabaseContext } from '../src/connection.js';
import { ProviderSessionRepository } from '../src/provider-sessions.js';
import { QueueRepository } from '../src/queue.js';
import { seed, timestamp } from './fixtures.js';

let context: DatabaseContext;
let directory: string;
let fixture: ReturnType<typeof seed>;
let providers: ProviderSessionRepository;
let queue: QueueRepository;
const later = '2026-11-28T20:00:01.000Z';
const input = {
  runId: 'run-a',
  sessionId: 'session-a',
  runtimeId: 'test-only',
  adapterVersion: '1.0.0',
  externalId: 'opaque/provider thread:1',
  now: timestamp,
};
beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'swarm-provider-'));
  context = openDatabase(join(directory, 'test.sqlite'));
  fixture = seed(context);
  fixture.runtime.update('swarm_run', { ...fixture.run, state: 'queued' }, 0);
  providers = new ProviderSessionRepository(context);
  queue = new QueueRepository(context);
});
afterEach(() => {
  context.close();
  rmSync(directory, { recursive: true, force: true });
});
function lease() {
  queue.createJob({
    id: 'job',
    runId: 'run-a',
    sessionId: 'session-a',
    kind: 'turn',
    payload: {},
    idempotencyKey: 'job',
    availableAt: timestamp,
  });
  return queue.claimNext({ owner: 'owner', now: timestamp, leaseMs: 1000, globalConcurrency: 4 })!;
}

it('fences durable version pinning/binding without completing work and survives reopen', () => {
  const active = lease();
  queue.withLease(active, timestamp, () => providers.pinVersion(input));
  expect(fixture.runtime.get('agent_session', 'session-a')!.adapterVersion).toBe('1.0.0');
  expect(providers.get('session-a')).toBeUndefined();
  const binding = queue.withLease(active, timestamp, () => providers.bind(input));
  expect(binding).toMatchObject({
    runId: input.runId,
    sessionId: input.sessionId,
    runtimeId: input.runtimeId,
    externalId: input.externalId,
    adapterVersion: input.adapterVersion,
    status: 'active',
  });
  expect(queue.getJob('job').state).toBe('running');
  expect(fixture.runtime.get('agent_session', 'session-a')!.providerSession).toEqual({
    externalId: input.externalId,
    status: 'active',
    adapterVersion: '1.0.0',
  });
  context.close();
  context = openDatabase(join(directory, 'test.sqlite'));
  providers = new ProviderSessionRepository(context);
  expect(providers.get('session-a')).toEqual(binding);
  expect(providers.bind(input)).toEqual(binding);
});

it('prevents provider-ID reuse across sessions/runs even after expiry and replacement', () => {
  providers.bind(input);
  providers.setStatus({ ...input, status: 'expired' });
  const replacement = providers.bind({ ...input, externalId: 'next' });
  fixture.runtime.createSession({ ...fixture.session, id: 'session-other' });
  expect(() => providers.bind({ ...input, sessionId: 'session-other' })).toThrow(
    'another managed owner',
  );
  fixture.runtime.createRun({ ...fixture.run, id: 'run-other' });
  fixture.runtime.createSession({
    ...fixture.session,
    id: 'session-cross-run',
    runId: 'run-other',
  });
  expect(() =>
    providers.bind({ ...input, sessionId: 'session-cross-run', runId: 'run-other' }),
  ).toThrow('another managed owner');
  expect(() => providers.bind({ ...input, runId: 'run-other' })).toThrow('runtime and run');
  expect(() => providers.bind({ ...input, runtimeId: 'other-runtime' })).toThrow('runtime and run');
  expect(providers.list('session-a')).toHaveLength(2);
  expect(providers.get('session-a')).toEqual(replacement);
  expect(() => providers.bind(input)).toThrow('Historical');
});

it('keeps adapter version pinned before creation, after expiry, and after replacement', () => {
  providers.pinVersion(input);
  expect(() => providers.bind({ ...input, adapterVersion: '2' })).toThrow('version is immutable');
  providers.bind(input);
  expect(() => providers.bind({ ...input, externalId: 'next' })).toThrow('terminal');
  providers.setStatus({ ...input, status: 'closed' });
  expect(() => providers.bind({ ...input, externalId: 'next', adapterVersion: '2' })).toThrow(
    'version is immutable',
  );
  providers.bind({ ...input, externalId: 'next' });
  providers.setStatus({ ...input, status: 'closed', now: later });
  expect(providers.get('session-a')!.status).toBe('active');
  expect(
    providers.list('session-a').find((binding) => binding.externalId === input.externalId)!
      .updatedAt,
  ).toBe(later);
  expect(() => providers.setStatus({ ...input, status: 'active' })).toThrow('Terminal');
});

it('rolls back binding and pin on callback failure or promise and fences cancellation from a separate connection', () => {
  const active = lease();
  expect(() =>
    queue.withLease(active, timestamp, () => {
      providers.bind(input);
      throw new Error('invalid stream');
    }),
  ).toThrow('invalid stream');
  expect(providers.get('session-a')).toBeUndefined();
  expect(fixture.runtime.get('agent_session', 'session-a')!.adapterVersion).toBeNull();
  expect(() => queue.withLease(active, timestamp, async () => providers.bind(input))).toThrow(
    'synchronous',
  );
  expect(() =>
    queue.withLease(active, timestamp, () => {
      providers.bind(input);
      return Promise.resolve('bad');
    }),
  ).toThrow('Promise');
  expect(providers.list('session-a')).toEqual([]);
  const second = openDatabase(context.path);
  try {
    new QueueRepository(second).cancelRunJobs('run-a', timestamp);
  } finally {
    second.close();
  }
  expect(() => queue.withLease(active, timestamp, () => providers.bind(input))).toThrow('revoked');
  expect(providers.list('session-a')).toEqual([]);
});

it('rejects expired/replaced leases and non-runnable runs, while allowing pausing run journal effects', () => {
  const active = lease();
  expect(() => queue.withLease(active, later, () => providers.bind(input))).toThrow('expired');
  queue.interruptExpired(later);
  queue.requeueInterrupted('job', { now: later, availableAt: later });
  const next = queue.claimNext({
    owner: 'owner',
    now: later,
    leaseMs: 1000,
    globalConcurrency: 4,
  })!;
  expect(() => queue.withLease(active, timestamp, () => providers.bind(input))).toThrow('revoked');
  const run = fixture.runtime.getVersioned('swarm_run', 'run-a')!;
  fixture.runtime.update('swarm_run', { ...run.value, state: 'running' }, run.revision);
  const running = fixture.runtime.getVersioned('swarm_run', 'run-a')!;
  fixture.runtime.update('swarm_run', { ...running.value, state: 'pausing' }, running.revision);
  queue.withLease(next, later, () => providers.bind({ ...input, now: later }));
  const pausing = fixture.runtime.getVersioned('swarm_run', 'run-a')!;
  fixture.runtime.update('swarm_run', { ...pausing.value, state: 'paused' }, pausing.revision);
  expect(() =>
    queue.withLease(next, later, () =>
      providers.setStatus({ ...input, now: later, status: 'closed' }),
    ),
  ).toThrow('Run cannot');
  expect(providers.get('session-a')!.status).toBe('active');
});

it('guards generic repository mutations and direct ownership/history changes', () => {
  expect(() =>
    fixture.runtime.createSession({
      ...fixture.session,
      id: 'bad',
      providerSession: { externalId: 'arbitrary', status: 'active', adapterVersion: '1' },
    }),
  ).toThrow('must be bound');
  expect(() =>
    fixture.runtime.update(
      'agent_session',
      {
        ...fixture.session,
        providerSession: { externalId: 'arbitrary', status: 'active', adapterVersion: '1' },
      },
      0,
    ),
  ).toThrow('pinned execution');
  providers.bind(input);
  const stored = fixture.runtime.getVersioned('agent_session', 'session-a')!;
  expect(() =>
    fixture.runtime.update(
      'agent_session',
      { ...stored.value, adapterVersion: '2' },
      stored.revision,
    ),
  ).toThrow('pinned execution');
  expect(() =>
    context.sqlite.prepare('UPDATE provider_sessions SET session_id=?').run('bad'),
  ).toThrow('immutable');
  expect(() => context.sqlite.prepare('DELETE FROM provider_sessions').run()).toThrow('immutable');
  expect(() =>
    context.sqlite
      .prepare(
        "UPDATE sessions SET value=json_set(value,'$.providerSession.externalId','unowned') WHERE id='session-a'",
      )
      .run(),
  ).toThrow('registered ownership');
  expect(() =>
    context.sqlite
      .prepare(
        "UPDATE sessions SET value=json_set(value,'$.providerSession',NULL) WHERE id='session-a'",
      )
      .run(),
  ).toThrow('cannot be cleared');
  expect(() => providers.bind({ ...input, externalId: 'x'.repeat(2049) })).toThrow();
});

it('upgrades legacy mappings without inventing adapter versions or discarding expired references', () => {
  const path = join(directory, 'legacy.sqlite');
  const oldMigrations = join(directory, 'old-migrations');
  mkdirSync(oldMigrations);
  for (const name of [
    '0000_initial.sql',
    '0001_durable_execution.sql',
    '0002_agent_collaboration.sql',
  ])
    copyFileSync(
      fileURLToPath(new URL(`../migrations/${name}`, import.meta.url)),
      join(oldMigrations, name),
    );
  const legacy = openDatabase(path, { migrate: false });
  try {
    migrateDatabase(legacy.sqlite, oldMigrations);
    seed(legacy);
    legacy.sqlite
      .prepare(
        "UPDATE sessions SET value=json_set(value,'$.providerSession',json(?)) WHERE id='session-a'",
      )
      .run(JSON.stringify({ externalId: 'legacy thread', status: 'expired' }));
    expect(migrateDatabase(legacy.sqlite)).toEqual(['0003_provider_sessions.sql']);
    const repository = new ProviderSessionRepository(legacy);
    expect(repository.get('session-a')).toMatchObject({
      externalId: 'legacy thread',
      status: 'expired',
      adapterVersion: null,
    });
    expect(() => repository.bind({ ...input, externalId: 'replacement' })).toThrow(
      'version is immutable',
    );
    expect(repository.get('session-a')!.externalId).toBe('legacy thread');
    expect(migrateDatabase(legacy.sqlite)).toEqual([]);
  } finally {
    legacy.close();
  }
});
