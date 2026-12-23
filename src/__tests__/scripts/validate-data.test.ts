import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { validateSnapshot, validateVersionsIndexReferences } from '../../../scripts/validate-data.js';

describe('validate data versions index', () => {
  let workdir: string;
  let dataDir: string;

  beforeEach(() => {
    workdir = join(tmpdir(), `antd-cli-validate-data-${Date.now()}-${Math.random().toString(36).slice(2)}`);
    dataDir = join(workdir, 'data');
    mkdirSync(dataDir, { recursive: true });
  });

  afterEach(() => {
    rmSync(workdir, { recursive: true, force: true });
  });

  it('rejects divergent primary and latest snapshots, regardless of index order', () => {
    writeFileSync(join(dataDir, 'versions.json'), JSON.stringify({ v5: { '5.10': '5.10.0', '5.9': '5.9.0' } }));
    writeFileSync(join(dataDir, 'v5.9.0.json'), '{}');
    writeFileSync(join(dataDir, 'v5.10.0.json'), '{"version":"5.10.0"}');
    writeFileSync(join(dataDir, 'v5.json'), '{}');
    expect(validateVersionsIndexReferences(dataDir)).toEqual(['v5.json must match v5.10.0.json']);
  });

  it('rejects an index that would omit a bundled major during packing', () => {
    writeFileSync(join(dataDir, 'versions.json'), JSON.stringify({ v6: { '6.1': '6.1.4' } }));
    writeFileSync(join(dataDir, 'v5.json'), '{}');
    expect(validateVersionsIndexReferences(dataDir)).toContain('versions.json has no entry for v5.json');
  });

  it('rejects the wrong tag and missing published data', () => {
    const store = { version: '5.0.7', majorVersion: 'v5', components: [] };
    expect(validateSnapshot(store, '5.1.0')).toEqual([
      'Expected v5 snapshot for 5.1.0', 'Missing components or demos', 'Missing global tokens',
    ]);
  });

  it('reports versions.json entries that point to missing snapshots', () => {
    writeFileSync(join(dataDir, 'versions.json'), JSON.stringify({ v6: { '6.4': '6.4.4' } }));
    writeFileSync(join(dataDir, 'v6.json'), JSON.stringify({
      version: '6.4.4',
      majorVersion: '6',
      components: [{ name: 'Button', props: [] }],
    }));

    expect(validateVersionsIndexReferences(dataDir)).toEqual([
      'versions.json references missing snapshot data/v6.4.4.json',
    ]);
  });
});
