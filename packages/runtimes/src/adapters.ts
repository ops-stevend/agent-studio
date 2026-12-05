/** Backend only: do not import into browser metadata consumers. */
export { DeterministicDemoRuntime } from './demo-runtime.js';
import { DeterministicDemoRuntime } from './demo-runtime.js';
import { RuntimeRegistry } from './registry.js';

export function createDefaultRuntimeRegistry(): RuntimeRegistry {
  return new RuntimeRegistry([new DeterministicDemoRuntime()]);
}
