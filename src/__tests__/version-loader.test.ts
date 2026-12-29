import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdirSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { brotliCompressSync, gzipSync } from 'node:zlib';
import { readDataFile } from '../data/files.js';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { detectVersion, compare, valid, satisfies } from '../data/version.js';
import {
  loadMetadata,
  loadMetadataForVersion,
  findComponent,
  getAllComponentNames,
  resolveComponent,
} from '../data/loader.js';
import * as jsonModule from '../utils/json.js';
import { collectFiles, getJSXElementName } from '../utils/scan.js';
import * as fg from 'fast-glob';

describe('data/version', () => {
  let workdir: string;
  let origCwd: string;

  beforeEach(() => {
    origCwd = process.cwd();
    workdir = join(tmpdir(), `antd-cli-version-test-${Date.now()}-${Math.random().toString(36).slice(2)}`);
    mkdirSync(workdir, { recursive: true });
    process.chdir(workdir);
  });

  afterEach(() => {
    process.chdir(origCwd);
    rmSync(workdir, { recursive: true, force: true });
  });

  it('returns flag source when --version is given', () => {
    const v = detectVersion('5.20.0');
    expect(v.source).toBe('flag');
    expect(v.version).toBe('5.20.0');
    expect(v.majorVersion).toBe('v5');
  });

  it('preserves prerelease tag in --version flag', () => {
    const v = detectVersion('5.0.0-beta.1');
    expect(v.source).toBe('flag');
    expect(v.version).toBe('5.0.0-beta.1');
    expect(v.majorVersion).toBe('v5');
  });

  it('preserves prerelease from non-strict-semver flag via coerce (e.g. "5-beta.1")', () => {
    const v = detectVersion('5-beta.1');
    expect(v.source).toBe('flag');
    expect(v.version).toBe('5.0.0-beta.1');
    expect(v.majorVersion).toBe('v5');
  });

  it('coerces partial version in --version flag (e.g. "5" → "5.0.0")', () => {
    const v = detectVersion('5');
    expect(v.source).toBe('flag');
    expect(v.version).toBe('5.0.0');
    expect(v.majorVersion).toBe('v5');
  });

  it('falls back when --version is non-semver (e.g. "*")', () => {
    const v = detectVersion('*');
    expect(v.source).toBe('fallback');
  });

  it('falls back when --version is non-semver (e.g. "workspace:*")', () => {
    const v = detectVersion('workspace:*');
    expect(v.source).toBe('fallback');
  });

  it('emits warning on stderr when --version is non-semver', () => {
    const spy = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    detectVersion('not-a-version');
    expect(spy).toHaveBeenCalledWith(expect.stringContaining('Warning'));
    spy.mockRestore();
  });

  it('returns fallback when no antd info found', () => {
    const v = detectVersion();
    expect(v.source).toBe('fallback');
    expect(v.majorVersion).toBe('v6');
  });

  it('fallback version is resolved dynamically from the latest bundled major snapshot', () => {
    // Not a hardcoded constant: it tracks the highest data/v{N}.json snapshot,
    // matching that snapshot's exact version (and the CLI's own version).
    const v = detectVersion();
    const pkg = jsonModule.readJson<{ version: string }>(
      join(origCwd, 'data', `${v.majorVersion}.json`),
    );
    expect(v.version).toBe(pkg?.version);
  });

  it('detects from node_modules/antd/package.json', () => {
    mkdirSync(join(workdir, 'node_modules', 'antd'), { recursive: true });
    writeFileSync(join(workdir, 'node_modules', 'antd', 'package.json'), JSON.stringify({ version: '5.19.0' }));
    const v = detectVersion();
    expect(v.source).toBe('node_modules');
    expect(v.version).toBe('5.19.0');
    expect(v.majorVersion).toBe('v5');
  });

  it('detects from package.json dependencies field', () => {
    writeFileSync(join(workdir, 'package.json'), JSON.stringify({ dependencies: { antd: '^5.18.0' } }));
    const v = detectVersion();
    expect(v.source).toBe('package.json');
    expect(v.version).toBe('5.18.0');
  });

  it('detects from package.json devDependencies field', () => {
    writeFileSync(join(workdir, 'package.json'), JSON.stringify({ devDependencies: { antd: '~5.17.0' } }));
    const v = detectVersion();
    expect(v.source).toBe('package.json');
    expect(v.version).toBe('5.17.0');
  });

  it('detects from package.json peerDependencies field', () => {
    writeFileSync(join(workdir, 'package.json'), JSON.stringify({ peerDependencies: { antd: '>=5.16.0' } }));
    const v = detectVersion();
    expect(v.source).toBe('package.json');
    expect(v.version).toBe('5.16.0');
  });

  it('falls back when package.json has "*" as dependency', () => {
    writeFileSync(join(workdir, 'package.json'), JSON.stringify({ dependencies: { antd: '*' } }));
    const v = detectVersion();
    expect(v.source).toBe('fallback');
  });

  it('falls back when package.json has "workspace:*" as dependency', () => {
    writeFileSync(join(workdir, 'package.json'), JSON.stringify({ dependencies: { antd: 'workspace:*' } }));
    const v = detectVersion();
    expect(v.source).toBe('fallback');
  });

  it('parses "npm:antd@5.0.0" alias specifier from package.json', () => {
    writeFileSync(join(workdir, 'package.json'), JSON.stringify({ dependencies: { antd: 'npm:antd@5.0.0' } }));
    const v = detectVersion();
    expect(v.source).toBe('package.json');
    expect(v.version).toBe('5.0.0');
    expect(v.majorVersion).toBe('v5');
  });

  it('coerces version with "||" range from package.json', () => {
    writeFileSync(join(workdir, 'package.json'), JSON.stringify({ dependencies: { antd: '>=5.0.0 || >=6.0.0' } }));
    const v = detectVersion();
    expect(v.source).toBe('package.json');
    expect(v.version).toBe('5.0.0');
  });

  it('coerces bare major version "5" from package.json', () => {
    writeFileSync(join(workdir, 'package.json'), JSON.stringify({ dependencies: { antd: '5' } }));
    const v = detectVersion();
    expect(v.source).toBe('package.json');
    expect(v.version).toBe('5.0.0');
  });

  it('preserves prerelease from range-prefixed package.json dependency (e.g. "^5.18.0-beta.1")', () => {
    writeFileSync(join(workdir, 'package.json'), JSON.stringify({ dependencies: { antd: '^5.18.0-beta.1' } }));
    const v = detectVersion();
    expect(v.source).toBe('package.json');
    expect(v.version).toBe('5.18.0-beta.1');
    expect(v.majorVersion).toBe('v5');
  });

  it('falls back if node_modules/antd has invalid package.json', () => {
    mkdirSync(join(workdir, 'node_modules', 'antd'), { recursive: true });
    writeFileSync(join(workdir, 'node_modules', 'antd', 'package.json'), 'NOT JSON');
    const v = detectVersion();
    expect(v.source).toBe('fallback');
  });

  describe('compare', () => {
    it('returns -1 when a < b', () => {
      expect(compare('5.0.0', '5.1.0')).toBeLessThan(0);
    });
    it('returns 1 when a > b', () => {
      expect(compare('5.1.0', '5.0.0')).toBeGreaterThan(0);
    });
    it('returns 0 when equal', () => {
      expect(compare('5.0.0', '5.0.0')).toBe(0);
    });
    it('orders prerelease identifiers', () => {
      expect(compare('5.0.0-beta.1', '5.0.0-beta.2')).toBeLessThan(0);
    });
    it('orders a prerelease before its final release', () => {
      expect(compare('5.0.0-beta.2', '5.0.0')).toBeLessThan(0);
    });
    it('returns null when unparseable', () => {
      expect(compare('not-a-version', 'also-not')).toBeNull();
    });
  });

  describe('valid', () => {
    it('returns true for valid semver', () => {
      expect(valid('5.0.0')).toBe(true);
    });
    it('returns false for invalid', () => {
      expect(valid('not-a-version')).toBe(false);
    });
  });

  describe('satisfies', () => {
    it('returns true when in range', () => {
      expect(satisfies('5.0.5', '>=5.0.0 <6.0.0')).toBe(true);
    });
    it('returns false when out of range', () => {
      expect(satisfies('4.0.0', '>=5.0.0 <6.0.0')).toBe(false);
    });
  });
});

describe('data/loader', () => {
  it('reads only the exact snapshot from a shared history archive', () => {
    const dir = mkdtempSync(join(tmpdir(), 'antd-cli-history-'));
    try {
      const first = JSON.stringify({ name: '按钮', example: '\0v5.7.3.json\0' });
      const last = JSON.stringify({ name: '菜单' });
      writeFileSync(join(dir, 'history-v5-6.br'), brotliCompressSync(
        '\0v5.6.4.json\0' + first + '\0v5.7.3.json\0' + last + '\0',
      ));
      expect(readDataFile(join(dir, 'v5.6.4.json'))).toBe(first);
      expect(readDataFile(join(dir, 'v5.7.3.json'))).toBe(last);
      expect(() => readDataFile(join(dir, 'v5.7.0.json'))).toThrow();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('reads the same Unicode data from legacy gzip, packaged Brotli and local JSON', () => {
    const dir = mkdtempSync(join(tmpdir(), 'antd-cli-data-'));
    try {
      const file = join(dir, 'snapshot.json');
      const data = JSON.stringify({ name: '按钮' });
      writeFileSync(file + '.gz', gzipSync(data));
      expect(readDataFile(file)).toBe(data);
      rmSync(file + '.gz');
      writeFileSync(file + '.br', brotliCompressSync(data));
      expect(readDataFile(file)).toBe(data);
      writeFileSync(file, '{}');
      expect(readDataFile(file)).toBe('{}');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('loadMetadata returns a store with components', () => {
    const store = loadMetadata('v5');
    expect(store.components.length).toBeGreaterThan(0);
  });

  it('loadMetadataForVersion exact minor match', () => {
    const store = loadMetadataForVersion('5.0.0');
    expect(store.components.length).toBeGreaterThan(0);
  });

  it('loadMetadataForVersion falls back when no minor', () => {
    const store = loadMetadataForVersion('5');
    expect(store.components.length).toBeGreaterThan(0);
  });

  it('loadMetadataForVersion falls back to nearest earlier minor', () => {
    // Pick a v5 minor that probably has no snapshot but earlier ones do
    const store = loadMetadataForVersion('5.999.0');
    expect(store.components.length).toBeGreaterThan(0);
  });

  it('loadMetadataForVersion falls back to major when no snapshot at all', () => {
    const store = loadMetadataForVersion('99.0.0');
    expect(store).toBeDefined();
  });

  it('rejects a non-numeric major before looking up a data file', async () => {
    vi.resetModules();
    const files = await import('../data/files.js');
    const read = vi.spyOn(files, 'readDataFile').mockReturnValue('{"components":[]}');
    try {
      const { loadMetadataForVersion } = await import('../data/loader.js');
      expect(loadMetadataForVersion('latest').components).toEqual([]);
      expect(read).not.toHaveBeenCalled();
    } finally {
      read.mockRestore();
    }
  });

  it('loadMetadataForVersion caches results', () => {
    const primary = loadMetadata('v5');
    expect(primary).toBe(loadMetadataForVersion(primary.version));
    const a = loadMetadataForVersion('5.20.0');
    const b = loadMetadataForVersion('5.20.0');
    expect(a).toBe(b);
  });

  it('shares a snapshot across patches without exposing later additions to earlier versions', () => {
    const older = loadMetadataForVersion('5.17.0');
    expect(loadMetadataForVersion('5.17.4')).toBe(older);
    const properties = (version: string) => {
      const result = resolveComponent('Checkbox', version);
      if ('error' in result) throw new Error(result.message);
      return result.comp.props.concat(Object.values(result.comp.subComponentProps ?? {}).flat()).map(p => p.name);
    };
    expect(properties('5.17.0')).not.toContain('nativeElement');
    expect(properties('5.17.4')).toContain('nativeElement');
  });

  it('evicts the oldest metadata cache entry after 32 unique snapshots', async () => {
    vi.resetModules();
    const files = await import('../data/files.js');
    const read = vi.spyOn(files, 'readDataFile').mockReturnValue('{"components":[]}');
    try {
      const { loadMetadata } = await import('../data/loader.js');
      const oldest = loadMetadata('v5.0.0');
      for (let minor = 1; minor < 32; minor++) loadMetadata(`v5.${minor}.0`);
      expect(loadMetadata('v5.0.0')).toBe(oldest);
      loadMetadata('v5.32.0');
      expect(loadMetadata('v5.0.0')).not.toBe(oldest);
      expect(read).toHaveBeenCalledTimes(34);
    } finally {
      read.mockRestore();
    }
  });

  it('findComponent is case-insensitive', () => {
    const store = loadMetadata('v5');
    expect(findComponent(store, 'BUTTON')?.name).toBe('Button');
    expect(findComponent(store, 'button')?.name).toBe('Button');
  });

  it('findComponent returns undefined for unknown name', () => {
    const store = loadMetadata('v5');
    expect(findComponent(store, 'Nonexistent')).toBeUndefined();
  });

  it('getAllComponentNames lists names', () => {
    const store = loadMetadata('v5');
    const names = getAllComponentNames(store);
    expect(names).toContain('Button');
  });

  it('resolveComponent returns CLIError with fuzzy suggestion', () => {
    const result = resolveComponent('Btn', '5.20.0');
    expect('error' in result).toBe(true);
    if ('error' in result) {
      expect(result.suggestion).toContain('Button');
    }
  });

  it('resolveComponent returns store+comp for valid name', () => {
    const result = resolveComponent('Button', '5.20.0');
    expect('error' in result).toBe(false);
    if (!('error' in result)) {
      expect(result.comp.name).toBe('Button');
    }
  });

  it.each([
    ['Popconfirm', 'title'],
    ['Drawer', 'open'],
    ['Button', 'type'],
    ['Popover', 'content'],
  ])('resolves historical %s props and fills in missing descriptions', (name, prop) => {
    const result = resolveComponent(name, '5.0.0');
    if ('error' in result) throw new Error(result.message);
    expect(result.comp.props).toContainEqual(expect.objectContaining({ name: prop }));
    expect(result.comp.description).toBeTruthy();
    expect(result.comp.descriptionZh).toBeTruthy();
  });

  it('resolveComponent does not mutate the cached historical snapshot', () => {
    const version = '5.0.0-cache-integrity';
    const store = loadMetadataForVersion(version);
    const cachedComp = findComponent(store, 'Popconfirm')!;
    const before = structuredClone(cachedComp);

    const result = resolveComponent('Popconfirm', version);
    expect('error' in result).toBe(false);
    if (!('error' in result)) {
      expect(result.comp).not.toBe(cachedComp);
      expect(result.comp.props.some((prop) => prop.name === 'title')).toBe(true);
      expect(cachedComp).toEqual(before);
    }
  });

  it('keeps historical Select and Option props in separate tables', () => {
    const result = resolveComponent('Select', '5.0.0');
    if ('error' in result) throw new Error(result.message);
    expect(result.comp.props).toContainEqual(expect.objectContaining({ name: 'options' }));
    expect(result.comp.subComponentProps?.['Select.Option props']).toContainEqual(
      expect.objectContaining({ name: 'value' }),
    );
  });

  it('preserves historical prop versions and bilingual descriptions', () => {
    const result = resolveComponent('Popconfirm', '5.0.0');
    if ('error' in result) throw new Error(result.message);
    expect(result.comp.props.find(p => p.name === 'showCancel')?.since).toBe('4.18.0');
    expect(result.comp.props.find(p => p.name === 'okText')).toMatchObject({
      description: 'The text of the Confirm button',
      descriptionZh: '确认按钮文字',
    });
  });

  it('resolveComponent populates subComponentProps from major version extraction', () => {
    // Major version files have subComponentProps extracted at build time
    const result = resolveComponent('Input', '5');
    expect('error' in result).toBe(false);
    if (!('error' in result)) {
      // Input has TextArea, Search, Password, OTP sub-components
      expect(result.comp.props.length).toBeGreaterThan(0);
      expect(result.comp.subComponentProps).toBeDefined();
      const keys = Object.keys(result.comp.subComponentProps!);
      expect(keys.length).toBeGreaterThan(0);
    }
  });

  it('resolveComponent preserves deprecated props from extraction', () => {
    // AutoComplete in v5.json has deprecated props with ~~strikethrough~~
    const result = resolveComponent('AutoComplete', '5');
    expect('error' in result).toBe(false);
    if (!('error' in result)) {
      const deprecated = result.comp.props.filter((p) => p.deprecated);
      expect(deprecated.length).toBeGreaterThan(0);
    }
  });

  it('resolveComponent handles major version request without snapshot', () => {
    // Requesting just "5" uses the major version file directly
    const result = resolveComponent('Button', '5');
    expect('error' in result).toBe(false);
    if (!('error' in result)) {
      expect(result.comp.props.length).toBeGreaterThan(0);
    }
  });

  it('returns each historical Button prop only once', () => {
    const result = resolveComponent('Button', '5.20.0');
    if ('error' in result) throw new Error(result.message);
    const names = result.comp.props.map(p => p.name);
    expect(names).toContain('type');
    expect(new Set(names).size).toBe(names.length);
  });

  it.each([null, { v5: { '5.998': '5.998.0' } }])('uses the primary file for an unavailable snapshot (%j)', async (index) => {
    vi.resetModules();
    const json = await import('../utils/json.js');
    const spy = vi.spyOn(json, 'readJson').mockReturnValue(index);
    try {
      const { loadMetadataForVersion } = await import('../data/loader.js');
      expect(loadMetadataForVersion('5.998.0').version).toBe(loadMetadata('v5').version);
      expect(spy).toHaveBeenCalledOnce();
    } finally {
      spy.mockRestore();
    }
  });
});

describe('utils/scan', () => {
  it('collectFiles returns [file] for a single file', () => {
    const fixture = join(tmpdir(), `scan-${Date.now()}.tsx`);
    writeFileSync(fixture, 'export {}');
    try {
      expect(collectFiles(fixture)).toEqual([fixture]);
    } finally {
      rmSync(fixture);
    }
  });

  it('collectFiles reports a non-existent path', () => {
    expect(() => collectFiles('/this/does/not/exist/' + Date.now())).toThrow(/ENOENT/);
  });

  it('collectFiles globs a directory', () => {
    const dir = join(tmpdir(), `scan-dir-${Date.now()}`);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'a.tsx'), 'export {}');
    writeFileSync(join(dir, 'b.ts'), 'export {}');
    writeFileSync(join(dir, 'README.md'), '# x');
    try {
      const files = collectFiles(dir);
      expect(files.length).toBe(2);
      expect(files.some((f) => f.endsWith('a.tsx'))).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  describe('getJSXElementName', () => {
    it('returns identifier name', () => {
      expect(getJSXElementName({ type: 'JSXIdentifier', name: 'Button' })).toBe('Button');
    });
    it('returns member expression path', () => {
      expect(getJSXElementName({
        type: 'JSXMemberExpression',
        object: { type: 'JSXIdentifier', name: 'Typography' },
        property: { name: 'Text' },
      })).toBe('Typography.Text');
    });
    it('returns empty string for unknown node type', () => {
      expect(getJSXElementName({ type: 'Other' })).toBe('');
    });
  });

  it('collectFiles propagates fast-glob errors', () => {
    const dir = join(tmpdir(), `scan-throw-${Date.now()}`);
    mkdirSync(dir, { recursive: true });
    try {
      const spy = vi.spyOn(fg.default, 'globSync').mockImplementation(() => {
        throw new Error('boom');
      });
      expect(() => collectFiles(dir)).toThrow('boom');
      spy.mockRestore();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
