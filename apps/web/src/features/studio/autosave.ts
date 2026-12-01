import type { SwarmDefinition } from '@swarm-studio/domain';
import type { StudioStore } from './store.js';
export type SaveStatus = 'saved' | 'unsaved' | 'saving' | 'conflict' | 'error';
/** One request in flight; acknowledgments never overwrite newer local graph edits. */
export class AutosaveQueue {
  private timer: ReturnType<typeof setTimeout> | undefined;
  private inFlight: Promise<void> | undefined;
  private stopped = false;
  private paused = false;
  constructor(
    private store: StudioStore,
    private save: (value: SwarmDefinition, revision: number) => Promise<{ revision: number }>,
    private notify: (status: SaveStatus, error?: unknown) => void,
    private delay = 750,
  ) {}
  schedule() {
    if (this.stopped || this.paused) return;
    this.notify('unsaved');
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      void this.flush();
    }, this.delay);
  }
  async flush(): Promise<void> {
    clearTimeout(this.timer);
    if (this.stopped || this.paused) return;
    if (this.inFlight) return this.inFlight;
    const operation = async () => {
      while (!this.stopped && !this.paused) {
        const state = this.store.getState();
        if (state.generation === state.savedGeneration) {
          this.notify('saved');
          return;
        }
        const generation = state.generation;
        const snapshot = structuredClone(state.value);
        if (snapshot.state === 'draft') snapshot.revision = state.revision;
        this.notify('saving');
        try {
          const saved = await this.save(snapshot, state.revision);
          if (this.stopped) return;
          this.store.getState().acknowledge(saved.revision, generation);
        } catch (error) {
          this.paused = true;
          this.notify(
            error && typeof error === 'object' && 'status' in error && error.status === 409
              ? 'conflict'
              : 'error',
            error,
          );
          return;
        }
      }
    };
    this.inFlight = operation();
    try {
      await this.inFlight;
    } finally {
      this.inFlight = undefined;
    }
  }
  pause() {
    this.paused = true;
    clearTimeout(this.timer);
  }
  retry() {
    this.paused = false;
    void this.flush();
  }
  dispose() {
    this.stopped = true;
    clearTimeout(this.timer);
  }
}
