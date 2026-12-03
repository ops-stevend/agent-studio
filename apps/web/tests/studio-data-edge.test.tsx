// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { getBezierPath, Position } from '@xyflow/react';
import { DataEdge } from '../src/features/studio/components/DataEdge.js';
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  Reflect.deleteProperty(SVGElement.prototype, 'getBBox');
});
describe('SVG data edge labels', () => {
  it('moves measured text and background together using native label coordinates', () => {
    const bbox = vi.fn(() => ({ x: 0, y: 0, width: 120, height: 12 }));
    Object.defineProperty(SVGElement.prototype, 'getBBox', { value: bbox, configurable: true });
    const geometry = {
      sourceX: 0,
      sourceY: 40,
      targetX: 300,
      targetY: 40,
      sourcePosition: Position.Right,
      targetPosition: Position.Left,
    };
    const [, labelX, labelY] = getBezierPath(geometry);
    render(
      <svg>
        <DataEdge
          id="forward"
          source="a"
          target="b"
          {...geometry}
          data={{ labelOffset: -12 }}
          label="Conditional feedback"
        />
        <DataEdge
          id="reverse"
          source="b"
          target="a"
          {...geometry}
          data={{ labelOffset: 12 }}
          label="Reverse feedback"
        />
      </svg>,
    );
    const forward = screen.getByText('Conditional feedback');
    const reverse = screen.getByText('Reverse feedback');
    expect(forward.parentElement).toHaveAttribute(
      'transform',
      `translate(${labelX - 60} ${labelY - 12 - 6})`,
    );
    expect(reverse.parentElement).toHaveAttribute(
      'transform',
      `translate(${labelX - 60} ${labelY + 12 - 6})`,
    );
    for (const text of [forward, reverse]) {
      expect(text.parentElement).toHaveAttribute('visibility', 'visible');
      expect(text.style.transform).toBe('');
      const background = text.parentElement!.querySelector('rect')!;
      expect(background.style.transform).toBe('');
      expect(background).toHaveAttribute('width', '128');
    }
  });
});
