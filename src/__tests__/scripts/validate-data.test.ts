import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { findMissingAnnouncements, validateSnapshot, validateVersionsIndexReferences } from '../../../scripts/validate-data.js';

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

  it('flags an announced prop absent from every API table of the component', () => {
    const store = {
      version: '4.1.2', majorVersion: 'v4',
      components: [{ name: 'Widget', category: 'Test', description: '', props: [],
        demos: [{ name: 'basic', title: 'Basic', description: '', code: '' }] }],
      changelog: [{ version: '4.1.0', date: '', changes: [
        { component: 'Widget', type: 'feature' as const, description: '🆕 Add Widget `focusable` prop.' },
      ] }],
    };
    expect(findMissingAnnouncements(store)).toContain('Missing API for Widget.focusable announced in 4.1.0');
  });

  it.each(['Input.Search', 'Input.Search Props'])('checks an announced nested prop on its own table %s', (key) => {
    const prop = { name: 'searchIcon', type: 'ReactNode', default: '-' };
    const store = {
      version: '6.4.5', majorVersion: 'v6',
      components: [{ name: 'Input', category: 'Test', description: '', props: [prop],
        subComponentProps: { [key]: [] as typeof prop[] } }],
      changelog: [{ version: '6.4.0', date: '', changes: [
        { component: 'Input.Search', type: 'feature' as const, description: '🆕 Add Input.Search `searchIcon` prop.' },
      ] }],
    };
    expect(findMissingAnnouncements(store)).toEqual(['Missing API for Input.Search.searchIcon announced in 6.4.0']);
    store.components[0].subComponentProps[key].push(prop);
    expect(findMissingAnnouncements(store)).toEqual([]);
  });

  it('rejects an incomplete or unordered API history', () => {
    const store = { version: '4.1.2', majorVersion: 'v4', apiVersions: ['4.1.0', '4.1.1', '4.1.2'],
      components: [{ name: 'Widget', category: 'Test', description: '', props: [],
        apiHistory: { '4.1.0': {}, '4.1.1': {} } }] };
    expect(validateSnapshot(store, '4.1.2')).toContain('Invalid API history for Widget in 4.1.2');
    expect(validateSnapshot({ ...store, apiVersions: ['4.1.0'] }, '4.1.2')).toContain('Invalid API versions for 4.1.2');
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
