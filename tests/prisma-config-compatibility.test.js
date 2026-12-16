import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { loadConfigFromFile } from '@prisma/config';

// Exercise Prisma's real config loader (c12/deepmerge-ts/Effect) after dependency
// security overrides. These tests never connect to or change a database.
test('Prisma loads nested config with the patched transitive dependencies', async (t) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'tamphuc-prisma-config-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  await fs.writeFile(path.join(directory, 'prisma.config.mjs'), `import { defineConfig } from ${JSON.stringify(import.meta.resolve('@prisma/config'))};
  export default defineConfig({
    experimental: { externalTables: true },
    schema: './schema.prisma',
    migrations: { path: './migrations' },
    tables: { external: ['existing_table'] }
  });`);
  const result = await loadConfigFromFile({ configRoot: directory });
  assert.equal(result.error?._tag, undefined, result.error?.error?.message?.slice(0, 1000));
  assert.equal(result.config.schema, path.join(directory, 'schema.prisma'));
  assert.equal(result.config.migrations.path, path.join(directory, 'migrations'));
  assert.deepEqual(result.config.tables.external, ['existing_table']);
});

test('Prisma still rejects a malformed config after the security overrides', async (t) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'tamphuc-prisma-config-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  await fs.writeFile(path.join(directory, 'prisma.config.mjs'), `import { defineConfig } from ${JSON.stringify(import.meta.resolve('@prisma/config'))};
  export default defineConfig({ schema: 123 });`);
  const result = await loadConfigFromFile({ configRoot: directory });
  assert.ok(result.error);
  assert.equal(result.config, undefined);
});
