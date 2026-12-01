import { createStore } from 'zustand/vanilla';
import type { SwarmDefinition } from '@swarm-studio/domain';
import { copyNodes, pasteNodes, removeNodes, type GraphClipboard } from './graph.js';
export interface StudioState {
  value: SwarmDefinition;
  locked: boolean;
  setLocked: (locked: boolean) => void;
  viewport: (viewport: { x: number; y: number; zoom: number }) => void;
  revision: number;
  generation: number;
  savedGeneration: number;
  selected: string[];
  selectedEdge: string | null;
  past: SwarmDefinition[];
  future: SwarmDefinition[];
  clipboard: GraphClipboard | null;
  gesture: SwarmDefinition | null;
  edit: (next: SwarmDefinition | ((current: SwarmDefinition) => SwarmDefinition)) => void;
  preview: (next: SwarmDefinition) => void;
  beginGesture: () => void;
  endGesture: () => void;
  select: (ids: string[], edge?: string | null) => void;
  undo: () => void;
  redo: () => void;
  copy: () => void;
  paste: () => void;
  duplicate: () => void;
  remove: () => void;
  acknowledge: (revision: number, generation: number) => void;
  replace: (value: SwarmDefinition, revision: number) => void;
}
function restoreHistoryValue(
  previous: SwarmDefinition,
  current: SwarmDefinition,
  revision: number,
): SwarmDefinition {
  const canvas = { ...previous.canvas };
  if (current.canvas.viewport) canvas.viewport = current.canvas.viewport;
  else delete canvas.viewport;
  return { ...previous, ...(previous.state === 'draft' ? { revision } : {}), canvas };
}
export function createStudioStore(value: SwarmDefinition, revision: number) {
  return createStore<StudioState>((set, get) => ({
    value: value.state === 'draft' ? { ...value, revision } : value,
    locked: false,
    setLocked: (locked) => {
      if (locked && get().gesture) get().endGesture();
      set({ locked });
    },
    viewport: (viewport) =>
      set((state) =>
        state.locked || JSON.stringify(state.value.canvas.viewport) === JSON.stringify(viewport)
          ? {}
          : {
              value: { ...state.value, canvas: { ...state.value.canvas, viewport } },
              generation: state.generation + 1,
            },
      ),
    revision,
    generation: 0,
    savedGeneration: 0,
    selected: [],
    selectedEdge: null,
    past: [],
    future: [],
    clipboard: null,
    gesture: null,
    edit: (update) =>
      set((state) => {
        if (state.locked) return {};
        const next = typeof update === 'function' ? update(state.value) : update;
        if (JSON.stringify(next) === JSON.stringify(state.value)) return {};
        return {
          value: next,
          past: [...state.past, state.value].slice(-100),
          future: [],
          generation: state.generation + 1,
        };
      }),
    preview: (value) => {
      if (!get().locked) set({ value });
    },
    beginGesture: () => {
      if (!get().locked) set({ gesture: get().value });
    },
    endGesture: () =>
      set((state) =>
        state.gesture && JSON.stringify(state.gesture) !== JSON.stringify(state.value)
          ? {
              past: [...state.past, state.gesture].slice(-100),
              future: [],
              gesture: null,
              generation: state.generation + 1,
            }
          : { gesture: null },
      ),
    select: (selected, selectedEdge = null) => set({ selected, selectedEdge }),
    undo: () =>
      set((state) => {
        if (state.locked) return {};
        const prior = state.past.at(-1);
        return prior
          ? {
              value: restoreHistoryValue(prior, state.value, state.revision),
              past: state.past.slice(0, -1),
              future: [state.value, ...state.future],
              generation: state.generation + 1,
              selected: [],
              selectedEdge: null,
            }
          : {};
      }),
    redo: () =>
      set((state) => {
        if (state.locked) return {};
        const next = state.future[0];
        return next
          ? {
              value: restoreHistoryValue(next, state.value, state.revision),
              past: [...state.past, state.value],
              future: state.future.slice(1),
              generation: state.generation + 1,
              selected: [],
              selectedEdge: null,
            }
          : {};
      }),
    copy: () => set({ clipboard: copyNodes(get().value, get().selected) }),
    paste: () => {
      const state = get();
      if (!state.clipboard) return;
      const pasted = pasteNodes(state.value, state.clipboard);
      state.edit(pasted.value);
      state.select(pasted.ids);
      set({ clipboard: copyNodes(pasted.value, pasted.ids) });
    },
    duplicate: () => {
      get().copy();
      get().paste();
    },
    remove: () => {
      const state = get();
      if (state.selectedEdge) {
        state.edit({
          ...state.value,
          dataConnections: state.value.dataConnections.filter(
            (edge) => edge.id !== state.selectedEdge,
          ),
          communicationChannels: state.value.communicationChannels.filter(
            (edge) => edge.id !== state.selectedEdge,
          ),
        });
      } else if (state.selected.length) state.edit(removeNodes(state.value, state.selected));
      state.select([]);
    },
    acknowledge: (revision, savedGeneration) =>
      set((state) => ({
        revision,
        savedGeneration,
        value: state.value.state === 'draft' ? { ...state.value, revision } : state.value,
      })),
    replace: (value, revision) =>
      set({
        value,
        revision,
        generation: 0,
        savedGeneration: 0,
        past: [],
        future: [],
        selected: [],
        selectedEdge: null,
        gesture: null,
      }),
  }));
}
export type StudioStore = ReturnType<typeof createStudioStore>;
