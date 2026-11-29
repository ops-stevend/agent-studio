import { realpathSync, statSync } from 'node:fs';
import { IdSchema, UtcTimestampSchema, checkJsonBounds } from '@swarm-studio/domain';
import { z } from 'zod';

import type { DatabaseContext } from './connection.js';
import { ConflictError, NotFoundError, ValidationError } from './errors.js';

export const WorkspaceSchema = z.strictObject({
  id: IdSchema,
  name: z.string().min(1),
  path: z.string().min(1),
  repositoryIdentity: z.string().min(1).nullable().default(null),
  revision: z.number().int().nonnegative().default(0),
  createdAt: UtcTimestampSchema,
  updatedAt: UtcTimestampSchema,
});
export const CredentialReferenceSchema = z.strictObject({
  id: IdSchema,
  provider: IdSchema,
  label: z.string().min(1),
  store: z.enum(['os_keychain', 'protected_file']),
  locator: IdSchema,
  createdAt: UtcTimestampSchema,
  updatedAt: UtcTimestampSchema,
});
export const ApplicationSettingsSchema = z.strictObject({
  theme: z.enum(['dark', 'light']).default('dark'),
  snapToGrid: z.boolean().default(true),
  globalConcurrency: z.number().int().min(1).max(64).default(4),
  defaultWorkspaceId: IdSchema.nullable().default(null),
});
export type Workspace = z.infer<typeof WorkspaceSchema>;
export type CredentialReference = z.infer<typeof CredentialReferenceSchema>;

export class ConfigurationRepository {
  constructor(private readonly context: DatabaseContext) {}

  createWorkspace(input: unknown): Workspace {
    const value = WorkspaceSchema.parse(input);
    value.path = realpathSync(value.path);
    if (!statSync(value.path).isDirectory())
      throw new ValidationError('Workspace must be a directory');
    this.context.sqlite
      .prepare('INSERT INTO workspaces (id, value, created_at, updated_at) VALUES (?, ?, ?, ?)')
      .run(value.id, JSON.stringify(value), value.createdAt, value.updatedAt);
    return value;
  }

  getWorkspace(id: string): Workspace | undefined {
    const row = this.context.sqlite
      .prepare('SELECT value FROM workspaces WHERE id = ?')
      .get(IdSchema.parse(id)) as { value: string } | undefined;
    return row ? WorkspaceSchema.parse(JSON.parse(row.value)) : undefined;
  }

  updateWorkspace(input: unknown, expectedRevision: number): Workspace {
    const value = WorkspaceSchema.parse(input);
    return this.context.transaction(() => {
      const previous = this.getWorkspace(value.id);
      if (!previous) throw new NotFoundError('Workspace not found');
      if (previous.revision !== expectedRevision || value.revision !== expectedRevision)
        throw new ConflictError('Stale workspace revision');
      if (value.createdAt !== previous.createdAt)
        throw new ValidationError('Cannot change workspace creation time');
      value.path = realpathSync(value.path);
      if (!statSync(value.path).isDirectory())
        throw new ValidationError('Workspace must be a directory');
      value.revision++;
      value.updatedAt = new Date().toISOString();
      this.context.sqlite
        .prepare('UPDATE workspaces SET value = ?, updated_at = ? WHERE id = ?')
        .run(JSON.stringify(value), value.updatedAt, value.id);
      return value;
    });
  }

  listWorkspaces(options: { limit?: number; cursor?: string } = {}) {
    const limit = z
      .number()
      .int()
      .min(1)
      .max(200)
      .parse(options.limit ?? 50);
    const cursor = options.cursor ? IdSchema.parse(options.cursor) : '';
    const rows = this.context.sqlite
      .prepare('SELECT id, value FROM workspaces WHERE id > ? ORDER BY id LIMIT ?')
      .all(cursor, limit + 1) as { id: string; value: string }[];
    const page = rows.slice(0, limit);
    return {
      items: page.map((row) => WorkspaceSchema.parse(JSON.parse(row.value))),
      nextCursor: rows.length > limit ? page.at(-1)!.id : null,
    };
  }

  createCredentialReference(input: unknown): CredentialReference {
    const value = CredentialReferenceSchema.parse(input);
    this.context.sqlite
      .prepare(
        'INSERT INTO credential_references (id, value, created_at, updated_at) VALUES (?, ?, ?, ?)',
      )
      .run(value.id, JSON.stringify(value), value.createdAt, value.updatedAt);
    return value;
  }

  getCredentialReference(id: string): CredentialReference | undefined {
    const row = this.context.sqlite
      .prepare('SELECT value FROM credential_references WHERE id = ?')
      .get(IdSchema.parse(id)) as { value: string } | undefined;
    return row ? CredentialReferenceSchema.parse(JSON.parse(row.value)) : undefined;
  }

  getSettings(): { value: z.infer<typeof ApplicationSettingsSchema>; revision: number } {
    const row = this.context.sqlite
      .prepare("SELECT value FROM settings WHERE key = 'application'")
      .get() as { value: string } | undefined;
    return row
      ? z
          .strictObject({
            value: ApplicationSettingsSchema,
            revision: z.number().int().nonnegative(),
          })
          .parse(JSON.parse(row.value))
      : { value: ApplicationSettingsSchema.parse({}), revision: 0 };
  }

  updateSettings(input: unknown, expectedRevision: number) {
    if (checkJsonBounds(input).length) throw new ValidationError('Invalid settings JSON');
    const value = ApplicationSettingsSchema.parse(input);
    return this.context.transaction(() => {
      const previous = this.getSettings();
      if (previous.revision !== expectedRevision)
        throw new ConflictError('Stale settings revision');
      if (value.defaultWorkspaceId && !this.getWorkspace(value.defaultWorkspaceId))
        throw new NotFoundError('Default workspace not found');
      const record = { value, revision: previous.revision + 1 };
      this.context.sqlite
        .prepare(
          "INSERT INTO settings (key, value, updated_at) VALUES ('application', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
        )
        .run(JSON.stringify(record), new Date().toISOString());
      return record;
    });
  }
}
