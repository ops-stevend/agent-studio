import type { DatabaseContext } from '@swarm-studio/database';
import {
  AgentCatalogSchema,
  createPortPresets,
  type AgentCatalog,
} from '@swarm-studio/shared/agent-api';
import { createDefaultRuntimeCatalog } from '@swarm-studio/runtimes';
import { createDefaultToolCatalog } from '@swarm-studio/tools';

/** Server-owned metadata. Credentials and workspaces always come from the database. */
export function buildAgentCatalog(
  database: DatabaseContext,
  overrides?: Partial<AgentCatalog>,
): AgentCatalog {
  const credentialReferences = database.sqlite
    .prepare(
      "SELECT json_extract(value, '$.id') AS id, json_extract(value, '$.provider') AS provider, json_extract(value, '$.label') AS label FROM credential_references ORDER BY id",
    )
    .all();
  const workspaces = database.sqlite
    .prepare(
      "SELECT json_extract(value, '$.id') AS id, json_extract(value, '$.name') AS name FROM workspaces ORDER BY id",
    )
    .all();
  return AgentCatalogSchema.parse({
    runtimes: createDefaultRuntimeCatalog(),
    tools: createDefaultToolCatalog(),
    presets: createPortPresets(),
    ...overrides,
    credentialReferences,
    workspaces,
  });
}
