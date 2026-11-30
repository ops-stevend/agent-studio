// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useEditorStore } from '../src/stores/editor.js';

beforeEach(() => {
  localStorage.clear();
  useEditorStore.getState().resetLayout();
});
afterEach(() => {
  useEditorStore.getState().resetLayout();
  localStorage.clear();
});

describe('editor UI preferences', () => {
  it('persists layout without persisting project selection or functions', () => {
    useEditorStore.getState().toggleNav();
    useEditorStore.getState().setSelectedEntityId('private-project-identifier');
    const stored = localStorage.getItem('swarm-studio-layout')!;
    expect(JSON.parse(stored).state.navCollapsed).toBe(true);
    expect(stored).not.toContain('private-project-identifier');
    expect(stored).not.toContain('toggleNav');
  });

  it('recovers safely from invalid persisted layout values', async () => {
    localStorage.setItem(
      'swarm-studio-layout',
      JSON.stringify({
        version: 1,
        state: { navCollapsed: true, inspectorWidth: -99, consoleOpen: true },
      }),
    );
    await useEditorStore.persist.rehydrate();
    expect(useEditorStore.getState().inspectorWidth).toBe(320);
    expect(useEditorStore.getState().navCollapsed).toBe(false);
  });

  it('keeps panel bounds valid for keyboard/pointer input and supports reset', () => {
    useEditorStore.getState().setInspectorWidth(Number.NaN);
    expect(useEditorStore.getState().inspectorWidth).toBe(320);
    useEditorStore.getState().setInspectorWidth(10000);
    expect(useEditorStore.getState().inspectorWidth).toBe(520);
    useEditorStore.getState().resetLayout();
    expect(useEditorStore.getState().inspectorWidth).toBe(320);
  });
});
