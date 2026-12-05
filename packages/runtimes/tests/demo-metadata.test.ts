import { describe, expect, it } from 'vitest';
import { validatePayload } from '@swarm-studio/domain';
import {
  createDefaultRuntimeCatalog,
  DemoRuntimeConfigJsonSchema,
  DemoRuntimeConfigSchema,
  RuntimeDescriptorSchema,
} from '../src/index.js';

describe('simulated demo metadata', () => {
  it('advertises the same bounded strict collaboration actions accepted by the demo executor', () => {
    const valid = {
      actions: [
        {
          type: 'delegate_task',
          recipientNodeId: 'any-agent',
          objective: 'Review',
          requirements: [],
          acceptanceCriteria: [],
        },
        { type: 'submit_result', summary: 'Done' },
      ],
    };
    expect(DemoRuntimeConfigSchema.safeParse(valid).success).toBe(true);
    expect(validatePayload(DemoRuntimeConfigJsonSchema, valid)).toEqual([]);
    for (const actions of [
      [{ type: 'complete_task', summary: 'Done', approved: true }],
      [{ type: 'delegate_task', recipientNodeId: 'worker', objective: 'Missing required arrays' }],
      Array.from({ length: 101 }, () => ({ type: 'acknowledge_task' })),
    ]) {
      expect(DemoRuntimeConfigSchema.safeParse({ actions }).success).toBe(false);
      expect(validatePayload(DemoRuntimeConfigJsonSchema, { actions }).length).toBeGreaterThan(0);
    }
  });
  it('retains the unavailable custom profile and explicitly labels the available simulation', () => {
    const [custom, demo] = createDefaultRuntimeCatalog();
    expect(custom).toMatchObject({ id: 'custom', executionAvailable: false });
    expect(custom?.unavailableReason).toBeTruthy();
    expect(demo).toMatchObject({ id: 'demo', executionAvailable: true });
    expect(demo?.name).toMatch(/test\/demo.*simulated/i);
    expect(demo?.supports).toEqual({ model: false, workspace: false, persistentSessions: false });
    expect(
      RuntimeDescriptorSchema.safeParse({ ...custom, unavailableReason: undefined }).success,
    ).toBe(false);
    expect(RuntimeDescriptorSchema.safeParse({ ...custom, unavailableReason: ' ' }).success).toBe(
      false,
    );
    expect(RuntimeDescriptorSchema.safeParse({ ...demo, unavailableReason: '' }).success).toBe(
      true,
    );
  });

  it('keeps configuration validators aligned at field and resource boundaries', () => {
    const valid = [
      {},
      {
        outputs: { result: null },
        delayMs: 1000,
        failuresBeforeSuccess: 10,
        failureOutcome: 'uncertain',
      },
      { messages: [{ recipientNodeId: 'target', type: 'conversation', payload: ['hello'] }] },
      { completion: 'waiting_for_input', steps: [{}, { outputs: { next: 2 } }] },
    ];
    const invalid = [
      { script: 'process.exit()' },
      { delayMs: -1 },
      { delayMs: 1001 },
      { delayMs: 0.5 },
      { failuresBeforeSuccess: 11 },
      { failureOutcome: 'maybe' },
      { completion: 'failed' },
      { outputs: { 'invalid id': 1 } },
      { steps: [] },
      { steps: Array.from({ length: 1001 }, () => ({})) },
      { steps: [{ steps: [{}] }] },
      { messages: [{ recipientNodeId: 'node', type: 'unknown', payload: 1 }] },
      { messages: [{ recipientNodeId: 'node', type: 'conversation' }] },
      {
        messages: Array.from({ length: 101 }, () => ({
          recipientNodeId: 'node',
          type: 'conversation',
          payload: null,
        })),
      },
    ];
    for (const value of valid) {
      expect(DemoRuntimeConfigSchema.safeParse(value).success).toBe(true);
      expect(validatePayload(DemoRuntimeConfigJsonSchema, value)).toEqual([]);
    }
    for (const value of invalid) {
      expect(DemoRuntimeConfigSchema.safeParse(value).success).toBe(false);
      expect(validatePayload(DemoRuntimeConfigJsonSchema, value).length).toBeGreaterThan(0);
    }
  });

  it('rejects deep values and accessors without running them', () => {
    let deep: unknown = 1;
    for (let i = 0; i < 70; i++) deep = { deep };
    expect(DemoRuntimeConfigSchema.safeParse({ outputs: { result: deep } }).success).toBe(false);
    let called = false;
    const config = Object.defineProperty({}, 'outputs', {
      enumerable: true,
      get() {
        called = true;
        return {};
      },
    });
    expect(DemoRuntimeConfigSchema.safeParse(config).success).toBe(false);
    expect(called).toBe(false);
  });
});
