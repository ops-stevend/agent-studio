import { describe, expect, it } from 'vitest';
import {
  ControlNodeSchema,
  DataConnectionSchema,
  type SwarmDefinition,
} from '@swarm-studio/domain';
import { emptySwarm } from '../src/features/studio/graph.js';
import {
  assessConnection,
  canCreateConnection,
  connectionLabel,
  connectionLabelOffsets,
  makeDataConnection,
} from '../src/features/studio/connections.js';
function graph(sourceSchema: unknown, targetSchema: unknown): SwarmDefinition {
  return {
    ...emptySwarm(),
    controlNodes: [
      ControlNodeSchema.parse({
        id: 'source',
        name: 'Source',
        kind: 'swarm_input',
        outputPorts: [
          { id: 'stable-output', name: 'Data', direction: 'output', schema: sourceSchema },
        ],
      }),
      ControlNodeSchema.parse({
        id: 'target',
        name: 'Target',
        kind: 'swarm_output',
        inputPorts: [
          { id: 'stable-input', name: 'Result', direction: 'input', schema: targetSchema },
        ],
      }),
    ],
  };
}
const endpoints = {
  source: 'source',
  target: 'target',
  sourceHandle: 'stable-output',
  targetHandle: 'stable-input',
};
describe('typed canvas connections', () => {
  it('creates compatible output-to-input connections using stable port identifiers', () => {
    const value = graph({ type: 'string' }, { type: 'string' });
    const assessment = assessConnection(value, [], endpoints);
    expect(assessment.status).toBe('compatible');
    const edge = makeDataConnection(endpoints);
    expect(edge.source).toEqual({ nodeId: 'source', portId: 'stable-output' });
    expect(edge.target.portId).toBe('stable-input');
    expect(edge.validationMode).toBe('static');
  });
  it('rejects wrong direction, nondata handles and duplicate endpoint pairs', () => {
    const value = graph({ type: 'string' }, { type: 'string' });
    expect(
      assessConnection(value, [], {
        source: 'target',
        target: 'source',
        sourceHandle: 'stable-input',
        targetHandle: 'stable-output',
      }).status,
    ).toBe('invalid');
    expect(
      assessConnection(value, [], { ...endpoints, sourceHandle: '/communication/out' }).status,
    ).toBe('invalid');
    const connected = { ...value, dataConnections: [makeDataConnection(endpoints)] };
    expect(assessConnection(connected, [], endpoints).message).toContain('already exists');
    expect(
      assessConnection(
        connected,
        [],
        endpoints,
        { kind: 'identity' },
        connected.dataConnections[0]!.id,
      ).status,
    ).toBe('compatible');
  });
  it('requires explicit mapping or dynamic acceptance for unsupported static contracts', () => {
    const value = graph({ type: 'string', minLength: 2 }, { type: 'string' });
    const assessment = assessConnection(value, [], endpoints);
    expect(assessment.status).toBe('unknown');
    expect(canCreateConnection(assessment, { kind: 'identity' }, 'static')).toBe(false);
    expect(canCreateConnection(assessment, { kind: 'identity' }, 'dynamic')).toBe(true);
    expect(canCreateConnection(assessment, { kind: 'select', path: '' }, 'static')).toBe(true);
  });
  it('never lets dynamic acceptance override a known mismatch but permits a valid explicit mapping', () => {
    const value = graph(
      {
        type: 'object',
        properties: { answer: { type: 'number' } },
        required: ['answer'],
        additionalProperties: false,
      },
      { type: 'number' },
    );
    const identity = assessConnection(value, [], endpoints);
    expect(identity.status).toBe('incompatible');
    expect(canCreateConnection(identity, { kind: 'identity' }, 'dynamic')).toBe(false);
    const mapped = assessConnection(value, [], endpoints, { kind: 'select', path: '/answer' });
    expect(mapped.status).toBe('compatible');
    expect(canCreateConnection(mapped, { kind: 'select', path: '/answer' }, 'static')).toBe(true);
  });
  it('separates opposed edge labels deterministically while preserving unrelated label positions', () => {
    const forward = { ...makeDataConnection(endpoints), id: 'forward' };
    const reverse = {
      ...makeDataConnection({
        source: 'target',
        target: 'source',
        sourceHandle: 'reverse-out',
        targetHandle: 'reverse-in',
      }),
      id: 'reverse',
    };
    const unrelated = { ...makeDataConnection({ ...endpoints, target: 'other' }), id: 'other' };
    const offsets = connectionLabelOffsets([forward, reverse, unrelated]);
    expect(offsets.get(forward.id)).toBe(-12);
    expect(offsets.get(reverse.id)).toBe(12);
    expect(offsets.get(unrelated.id)).toBe(0);
    expect(connectionLabelOffsets([reverse, unrelated, forward])).toEqual(offsets);
    expect(forward.source.nodeId).toBe('source');
  });
  it('keeps feedback, mapping, conditional and dynamic-validation labels distinct', () => {
    const edge = DataConnectionSchema.parse({
      ...makeDataConnection(endpoints),
      delivery: 'on_completion',
      condition: { op: 'exists', path: '/ready' },
      mapping: { kind: 'select', path: '/result' },
      validationMode: 'dynamic',
    });
    expect(connectionLabel(edge, true)).toBe(
      'On completion · conditional · mapped · dynamic validation · feedback',
    );
  });
});
