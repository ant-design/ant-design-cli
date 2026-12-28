import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { brotliCompressSync, gzipSync } from 'node:zlib';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

// Legacy installations may have only major snapshots and no version index.
vi.mock('../data/files.js', async (original) => ({
  ...await original<typeof import('../data/files.js')>(),
  getDataPath: () => process.cwd(),
  getVersionIndex: () => ({}),
  latestTag: () => undefined,
}));

const cwd = process.cwd();
let dir: string;

beforeEach(() => {
  vi.resetModules();
  dir = mkdtempSync(join(tmpdir(), 'antd-legacy-'));
  process.chdir(dir);
});

afterEach(() => {
  process.chdir(cwd);
  rmSync(dir, { recursive: true, force: true });
});

it.each(['br', 'gz'])('discovers a standalone .%s snapshot from the source layout', async (ext) => {
  const root = join(dir, 'data');
  mkdirSync(root);
  const compress = ext === 'br' ? brotliCompressSync : gzipSync;
  writeFileSync(join(root, 'v5.json.' + ext), compress('{"version":"5.0.0"}'));
  vi.doMock('node:url', () => ({ fileURLToPath: () => join(dir, 'src/data/files.ts') }));
  try {
    const files = await vi.importActual<typeof import('../data/files.js')>('../data/files.js');
    expect(files.readDataFile(join(files.getDataPath(), 'v5.json'))).toBe('{"version":"5.0.0"}');
  } finally {
    vi.doUnmock('node:url');
  }
});

it('resolves the newest standalone major and reads only its precomputed API tables', async () => {
  const table = '| Property | Type |\n| --- | --- |\n| value | string |';
  const components = [
    { name: 'Widget', props: [], doc: '## API\n' + table + '\n### Widget.Group\n' + table },
    { name: 'Other', props: [{ name: 'value', type: 'string' }] },
    { name: 'Empty', props: [] },
  ];
  writeFileSync('v9.json', '{"version":"9.0.1"}');
  writeFileSync('v10.json.gz', gzipSync(JSON.stringify({ version: '10.1.2', majorVersion: 'v10', components })));
  const { detectVersion } = await import('../data/version.js');
  expect(detectVersion()).toEqual({ source: 'fallback', version: '10.1.2', majorVersion: 'v10' });
  const { loadMetadataForVersion } = await import('../data/loader.js');
  const [widget, other, empty] = loadMetadataForVersion('10.1.2').components;
  expect(widget.props).toEqual([]);
  expect(widget.subComponentProps).toBeUndefined();
  expect(other.props).toMatchObject([{ name: 'value', type: 'string' }]);
  expect(other.subComponentProps).toBeUndefined();
  expect(empty.props).toEqual([]);
  const { run } = await import('./helper.js');
  expect(await run('demo', 'Empty', '--format', 'markdown')).toContain('No demos available.');
});

it('uses the major when a standalone snapshot omits its version', async () => {
  writeFileSync('v5.json', '{}');
  const { detectVersion } = await import('../data/version.js');
  expect(detectVersion().version).toBe('5.0.0');
});

it('allows startup with no snapshots and treats unreadable bug metadata as unavailable', async () => {
  writeFileSync('bug-versions.json', '{broken');
  const { detectVersion } = await import('../data/version.js');
  const { loadBundledBugVersions } = await import('../utils/bug-versions.js');
  expect(detectVersion()).toMatchObject({ source: 'fallback', version: '6.0.0' });
  expect(loadBundledBugVersions()).toBeNull();
});
