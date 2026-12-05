import { useState } from 'react';
import { useQuery, useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { SwarmRunSchema } from '@swarm-studio/domain';
import {
  RunListResponseSchema,
  RunDetailResponseSchema,
  RunMessagesResponseSchema,
  RunInboxResponseSchema,
  RunRejectionsResponseSchema,
} from '@swarm-studio/shared/run-api';
import { apiRequest } from '../../lib/api.js';
import { JsonViewer } from '../../components/ui/json-viewer.js';
import { Button } from '../../components/ui/button.js';

export function RunWorkspace() {
  const [params] = useSearchParams();
  const [swarmId, setSwarmId] = useState(params.get('swarmId') ?? '');
  const [versionId, setVersionId] = useState(params.get('versionId') ?? '');
  const [inputs, setInputs] = useState('{}');
  const [selected, setSelected] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [sessionId, setSessionId] = useState('');
  const cache = useQueryClient();
  const runs = useQuery({
    queryKey: ['runs'],
    queryFn: () => apiRequest('/api/runs', RunListResponseSchema),
    refetchInterval: 1000,
  });
  const detail = useQuery({
    queryKey: ['run', selected],
    enabled: !!selected,
    queryFn: () => apiRequest(`/api/runs/${selected}`, RunDetailResponseSchema),
    refetchInterval: 1000,
  });
  const effectiveSession = detail.data?.sessions.some((session) => session.id === sessionId)
    ? sessionId
    : detail.data?.sessions[0]?.id;
  const messages = useInfiniteQuery({
    queryKey: ['run-messages', selected],
    enabled: !!selected,
    initialPageParam: null as { createdAt: string; id: string } | null,
    queryFn: ({ pageParam }) =>
      apiRequest(
        `/api/runs/${selected}/messages?limit=50${pageParam ? `&afterCreatedAt=${encodeURIComponent(pageParam.createdAt)}&afterId=${encodeURIComponent(pageParam.id)}` : ''}`,
        RunMessagesResponseSchema,
      ),
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    refetchInterval: 1000,
  });
  const inbox = useInfiniteQuery({
    queryKey: ['run-inbox', selected, effectiveSession],
    enabled: !!selected && !!effectiveSession,
    initialPageParam: 0,
    queryFn: ({ pageParam }) =>
      apiRequest(
        `/api/runs/${selected}/inbox/${effectiveSession}?includeProcessed=true&limit=50&afterSequence=${pageParam}`,
        RunInboxResponseSchema,
      ),
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    refetchInterval: 1000,
  });
  const rejections = useInfiniteQuery({
    queryKey: ['run-rejections', selected],
    enabled: !!selected,
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) =>
      apiRequest(
        `/api/runs/${selected}/rejections?limit=50${pageParam ? `&cursor=${encodeURIComponent(pageParam)}` : ''}`,
        RunRejectionsResponseSchema,
      ),
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    refetchInterval: 1000,
  });
  async function perform(action: 'start' | 'pause' | 'resume' | 'cancel') {
    setBusy(true);
    setError('');
    try {
      const run = await apiRequest(
        action === 'start' ? '/api/runs' : `/api/runs/${selected}/${action}`,
        SwarmRunSchema,
        {
          method: 'POST',
          ...(action === 'start'
            ? { body: { swarmId, versionId, inputs: JSON.parse(inputs) } }
            : {}),
        },
      );
      setSelected(run.id);
      await cache.invalidateQueries({ queryKey: ['runs'] });
      await cache.invalidateQueries({ queryKey: ['run', run.id] });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Execution request failed.');
    } finally {
      setBusy(false);
    }
  }
  async function decide(approvalId: string, fingerprint: string, decision: 'approve' | 'reject') {
    setBusy(true);
    setError('');
    try {
      await apiRequest(`/api/runs/${selected}/approvals`, SwarmRunSchema, {
        method: 'POST',
        body: { approvalId, fingerprint, decision },
      });
      await cache.invalidateQueries({ queryKey: ['run', selected] });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Approval decision failed.');
    } finally {
      setBusy(false);
    }
  }
  const state = detail.data?.run.state;
  return (
    <div className="page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Execution</p>
          <h1>Runs</h1>
          <p className="page-description">
            Execute published swarms using the simulated demo runtime. Live AI providers and full
            Mission Control arrive in later milestones.
          </p>
        </div>
      </div>
      <section className="panel" style={{ padding: 20, marginBottom: 20 }} aria-label="Start a run">
        <h2>Start a published swarm</h2>
        <p>Use the exact published version from Swarm Studio. Input JSON uses exposed port IDs.</p>
        <label>
          Swarm ID
          <input
            className="ui-input"
            value={swarmId}
            onChange={(event) => setSwarmId(event.target.value)}
          />
        </label>
        <label>
          Published version ID
          <input
            className="ui-input"
            value={versionId}
            onChange={(event) => setVersionId(event.target.value)}
          />
        </label>
        <label htmlFor="run-input-json">Input JSON</label>
        <textarea
          id="run-input-json"
          className="ui-input"
          rows={4}
          value={inputs}
          onChange={(event) => setInputs(event.target.value)}
        />
        <Button disabled={busy || !swarmId || !versionId} onClick={() => void perform('start')}>
          Start run
        </Button>
      </section>
      {error && (
        <p role="alert" className="error-banner">
          {error}
        </p>
      )}
      {runs.isError && <p role="alert">Runs could not be loaded.</p>}
      <section className="panel" style={{ padding: 20, marginBottom: 20 }} aria-label="Saved runs">
        <h2>Saved runs</h2>
        {!runs.data?.items.length && <p>No runs yet.</p>}
        {runs.data?.items.map((run) => (
          <p key={run.id}>
            <Button variant="ghost" onClick={() => setSelected(run.id)}>
              {run.id} · {run.state}
            </Button>
          </p>
        ))}
        {runs.data?.nextCursor && (
          <p>
            Showing the first 50 runs. Additional history is available through the paginated run
            API.
          </p>
        )}
      </section>
      {selected && (
        <section className="panel" style={{ padding: 20 }} aria-label="Run details">
          <h2>Run details</h2>
          {detail.isError && <p role="alert">Run details could not be loaded.</p>}
          {detail.data && (
            <>
              <p role="status">Run status: {state}</p>
              <div style={{ display: 'flex', gap: 8 }}>
                <Button
                  variant="secondary"
                  disabled={
                    busy ||
                    !['running', 'queued', 'waiting_for_input', 'waiting_for_approval'].includes(
                      state ?? '',
                    )
                  }
                  onClick={() => void perform('pause')}
                >
                  Pause
                </Button>
                <Button
                  variant="secondary"
                  disabled={busy || state !== 'paused'}
                  onClick={() => void perform('resume')}
                >
                  Resume
                </Button>
                <Button
                  variant="secondary"
                  disabled={busy || ['completed', 'failed', 'cancelled'].includes(state ?? '')}
                  onClick={() => void perform('cancel')}
                >
                  Cancel
                </Button>
              </div>
              <h3>Outputs</h3>
              {detail.data.approvals
                .filter((item) => item.state === 'pending')
                .map((approval) => (
                  <section key={approval.id} aria-label="Pending approval">
                    <h3>{approval.reason}</h3>
                    <JsonViewer value={approval.operation} label="Proposed operation" />
                    <Button
                      disabled={busy}
                      onClick={() =>
                        void decide(approval.id, approval.operation.fingerprint, 'approve')
                      }
                    >
                      Approve operation
                    </Button>
                    <Button
                      variant="secondary"
                      disabled={busy}
                      onClick={() =>
                        void decide(approval.id, approval.operation.fingerprint, 'reject')
                      }
                    >
                      Reject operation
                    </Button>
                  </section>
                ))}
              <JsonViewer value={detail.data.run.outputs} label="Run outputs" />
              {detail.data.run.failure && (
                <JsonViewer value={detail.data.run.failure} label="Run failure" />
              )}
              <h3>Recorded turns</h3>
              <JsonViewer value={detail.data.turns} label="Recorded turns" />
              <h3>Delegated tasks</h3>
              <p>
                Tasks retain their objective, assignee, requester, findings, revision count and
                completion verdict. First 200 tasks; further history is available through the tasks
                API.
              </p>
              <JsonViewer value={detail.data.tasks} label="Delegated tasks" />
              <h3>Message history</h3>
              {messages.isError ? (
                <p role="alert">Message history could not be loaded.</p>
              ) : (
                <JsonViewer
                  value={messages.data?.pages.flatMap((page) => page.items) ?? []}
                  label="Message history"
                />
              )}
              {messages.hasNextPage && (
                <Button
                  variant="secondary"
                  disabled={messages.isFetchingNextPage}
                  onClick={() => void messages.fetchNextPage()}
                >
                  Load more messages
                </Button>
              )}
              <h3>Agent inbox</h3>
              <label htmlFor="run-agent-session">Agent session</label>
              <select
                id="run-agent-session"
                className="ui-input"
                value={effectiveSession ?? ''}
                onChange={(event) => setSessionId(event.target.value)}
              >
                {detail.data.sessions.map((session) => (
                  <option key={session.id} value={session.id}>
                    {session.nodeId} · {session.id}
                  </option>
                ))}
              </select>
              {inbox.isError ? (
                <p role="alert">Agent inbox could not be loaded.</p>
              ) : (
                <JsonViewer
                  value={inbox.data?.pages.flatMap((page) => page.items) ?? []}
                  label="Agent inbox"
                />
              )}
              {inbox.hasNextPage && (
                <Button
                  variant="secondary"
                  disabled={inbox.isFetchingNextPage}
                  onClick={() => void inbox.fetchNextPage()}
                >
                  Load more inbox messages
                </Button>
              )}
              <h3>Rejected operations</h3>
              {rejections.isError ? (
                <p role="alert">Rejection audit could not be loaded.</p>
              ) : (
                <JsonViewer
                  value={rejections.data?.pages.flatMap((page) => page.items) ?? []}
                  label="Rejected operations"
                />
              )}
              {rejections.hasNextPage && (
                <Button
                  variant="secondary"
                  disabled={rejections.isFetchingNextPage}
                  onClick={() => void rejections.fetchNextPage()}
                >
                  Load more rejections
                </Button>
              )}
              <h3>Execution events</h3>
              <p>First 200 events; use the paginated events API for longer histories.</p>
              <JsonViewer value={detail.data.events} label="Execution events" />
            </>
          )}
        </section>
      )}
    </div>
  );
}
