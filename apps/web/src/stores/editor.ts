import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { z } from 'zod';

const LayoutSchema = z.strictObject({
  navCollapsed: z.boolean(),
  inspectorWidth: z.number().min(240).max(520),
  consoleOpen: z.boolean(),
});
const defaults = { navCollapsed: false, inspectorWidth: 320, consoleOpen: true };
interface EditorState {
  navCollapsed: boolean;
  inspectorWidth: number;
  consoleOpen: boolean;
  selectedEntityId: string | null;
  toggleNav(): void;
  setInspectorWidth(width: number): void;
  toggleConsole(): void;
  resetLayout(): void;
  setSelectedEntityId(id: string | null): void;
}
export const useEditorStore = create<EditorState>()(
  persist(
    (set) => ({
      ...defaults,
      selectedEntityId: null,
      toggleNav: () => set((state) => ({ navCollapsed: !state.navCollapsed })),
      setInspectorWidth: (width) =>
        set({
          inspectorWidth: Number.isFinite(width)
            ? Math.min(520, Math.max(240, Math.round(width)))
            : 320,
        }),
      toggleConsole: () => set((state) => ({ consoleOpen: !state.consoleOpen })),
      resetLayout: () => set({ ...defaults, selectedEntityId: null }),
      setSelectedEntityId: (selectedEntityId) => set({ selectedEntityId }),
    }),
    {
      name: 'swarm-studio-layout',
      version: 1,
      partialize: (state) => ({
        navCollapsed: state.navCollapsed,
        inspectorWidth: state.inspectorWidth,
        consoleOpen: state.consoleOpen,
      }),
      merge: (stored, current) => {
        const parsed = LayoutSchema.safeParse(stored);
        return { ...current, ...(parsed.success ? parsed.data : defaults) };
      },
    },
  ),
);
