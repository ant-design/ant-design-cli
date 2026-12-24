import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs, { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { syncSnapshots } from '../../../scripts/sync.js';

vi.mock('node:child_process', () => ({ execFileSync: vi.fn() }));

function snapshot(version: string) {
  return JSON.stringify({
    version,
    majorVersion: `v${version.split('.')[0]}`,
    components: [{ demos: [{}] }],
    globalTokens: [{}],
  });
}

describe('snapshot sync', () => {
  let repo: string;
  let dataDir: string;
  let index: string;

  beforeEach(() => {
    repo = mkdtempSync(join(tmpdir(), 'antd-cli-sync-'));
    dataDir = join(repo, 'data');
    mkdirSync(dataDir);
    index = join(dataDir, 'versions.json');
    writeFileSync(index, '{}');
    vi.mocked(execFileSync).mockReset();
  });

  afterEach(() => {
    rmSync(repo, { recursive: true, force: true });
  });

  it.each(['{broken', 'null', '{"v6":[]}'])('does not overwrite a corrupted index (%s)', (content) => {
    writeFileSync(index, content);
    expect(() => syncSnapshots(repo, dataDir, new Map([[6, ['6.4.4']]]))).toThrow(/versions\.json/);
    expect(readFileSync(index, 'utf8')).toBe(content);
    expect(execFileSync).not.toHaveBeenCalled();
  });

  it('checks all indexed snapshots before changing the primary file or index', () => {
    const original = JSON.stringify({ v5: { '5.27': '5.27.6' }, v6: {} });
    writeFileSync(index, original);
    writeFileSync(join(dataDir, 'v6.4.4.json'), snapshot('6.4.4'));
    expect(() => syncSnapshots(repo, dataDir, new Map([[6, ['6.4.4']]]))).toThrow(/data\/v5\.27\.6\.json/);
    expect(readFileSync(index, 'utf8')).toBe(original);
    expect(existsSync(join(dataDir, 'v6.json'))).toBe(false);
  });

  it('leaves an active writer’s stage intact without reading its index', () => {
    const stage = join(dataDir, '.sync-stage');
    mkdirSync(stage);
    writeFileSync(index, '{broken');
    expect(() => syncSnapshots(repo, dataDir, new Map())).toThrow(/sync.*in progress/i);
    expect(existsSync(stage)).toBe(true);
  });

  it('keeps a competing bootstrap from publishing between index replacement and cleanup', () => {
    expect.assertions(3);
    writeFileSync(join(dataDir, 'v4.1.1.json'), snapshot('4.1.1'));
    vi.mocked(execFileSync).mockImplementation((cmd, args = []) => {
      if (cmd === process.execPath) writeFileSync(args.at(-1)!, snapshot('4.2.0'));
      return '';
    });
    const bootstrap = () => syncSnapshots(repo, dataDir, new Map([[4, ['4.1.1', '4.2.0']]]));
    const rename = fs.renameSync;
    const hook = vi.spyOn(fs, 'renameSync').mockImplementation((from, to) => {
      rename(from, to);
      if (to === index) {
        hook.mockRestore();
        expect(bootstrap).toThrow(/sync.*in progress/i);
      }
    });
    try {
      syncSnapshots(repo, dataDir, new Map([[4, ['4.1.1']]]));
    } finally {
      hook.mockRestore();
    }

    bootstrap();
    expect(JSON.parse(readFileSync(index, 'utf8')).v4['4.2']).toBe('4.2.0');
    expect(readFileSync(join(dataDir, 'v4.2.0.json'), 'utf8')).toBe(snapshot('4.2.0'));
  });

  it.each(['5.28.1', '5.29.2'])('refuses to downgrade indexed 5.29.3 with local tags ending at %s', (tag) => {
    const original = JSON.stringify({ v5: { '5.29': '5.29.3' } });
    writeFileSync(index, original);
    writeFileSync(join(dataDir, 'v5.29.3.json'), snapshot('5.29.3'));
    writeFileSync(join(dataDir, 'v5.json'), snapshot('5.29.3'));

    expect(() => syncSnapshots(repo, dataDir, new Map([[5, [tag]]]), { force: true })).toThrow(/git fetch --tags/);
    expect(execFileSync).not.toHaveBeenCalled();
    expect(readFileSync(index, 'utf8')).toBe(original);
    expect(readFileSync(join(dataDir, 'v5.29.3.json'), 'utf8')).toBe(snapshot('5.29.3'));
    expect(readFileSync(join(dataDir, 'v5.json'), 'utf8')).toBe(snapshot('5.29.3'));
  });

  it('preserves component introduction versions when rebuilding a snapshot', () => {
    const file = join(dataDir, 'v4.6.1.json');
    const old = JSON.parse(snapshot('4.6.1'));
    old.components = [{ name: 'Image', since: '4.6.0' }, { name: 'Removed', since: '4.0.0' }];
    writeFileSync(file, JSON.stringify(old));
    vi.mocked(execFileSync).mockImplementation((cmd, args = []) => {
      if (cmd === process.execPath) {
        const data = JSON.parse(snapshot('4.6.1'));
        data.components[0].name = 'Image';
        writeFileSync(args.at(-1)!, JSON.stringify(data));
      }
      return '';
    });
    syncSnapshots(repo, dataDir, new Map([[4, ['4.6.1']]]), { force: true });
    expect(JSON.parse(readFileSync(file, 'utf8')).components).toEqual([{ name: 'Image', since: '4.6.0', demos: [{}] }]);
    expect(readFileSync(join(dataDir, 'v4.json'), 'utf8')).toBe(readFileSync(file, 'utf8'));
  });

  it('keeps old snapshots and the index if a later extraction fails validation', () => {
    const original = JSON.stringify({ v4: { '4.1': '4.1.1' } });
    writeFileSync(index, original);
    writeFileSync(join(dataDir, 'v4.1.1.json'), snapshot('4.1.1'));
    writeFileSync(join(dataDir, 'v4.2.1.json'), snapshot('4.2.1'));
    vi.mocked(execFileSync).mockImplementation((cmd, args = []) => {
      if (cmd === process.execPath) {
        const output = args.at(-1)!;
        writeFileSync(output, basename(output) === 'v4.1.2.json' ? snapshot('4.1.2') : '{}');
      }
      return '';
    });

    expect(() => syncSnapshots(repo, dataDir, new Map([[4, ['4.1.2', '4.2.1']]]), { force: true })).toThrow(/4\.2\.1/);
    expect(readFileSync(index, 'utf8')).toBe(original);
    expect(readFileSync(join(dataDir, 'v4.2.1.json'), 'utf8')).toBe(snapshot('4.2.1'));
    expect(readdirSync(dataDir).sort()).toEqual(['v4.1.1.json', 'v4.2.1.json', 'versions.json']);
  });

  it.each([false, true])('recovers after an index rename fails (primary rollback blocked: %s)', (blocked) => {
    const original = JSON.stringify({ v4: { '4.1': '4.1.1' } });
    const primary = join(dataDir, 'v4.json');
    const previous = join(dataDir, 'v4.1.1.json');
    const stage = join(dataDir, '.sync-stage');
    const backup = join(stage, 'backup', 'v4.json');
    writeFileSync(index, original);
    writeFileSync(primary, snapshot('4.1.1'));
    writeFileSync(previous, snapshot('4.1.1'));
    vi.mocked(execFileSync).mockImplementation((cmd, args = []) => {
      if (cmd === process.execPath) {
        const file = args.at(-1)!;
        writeFileSync(file, snapshot(basename(file, '.json').slice(1)) + '\n');
      }
      return '';
    });
    const rename = fs.renameSync;
    const hook = vi.spyOn(fs, 'renameSync').mockImplementation((from, to) => {
      if (to === index) throw new Error('index replacement failed');
      if (blocked && from === backup) throw new Error('restore blocked');
      rename(from, to);
    });
    try {
      const sync = () => syncSnapshots(repo, dataDir, new Map([[4, ['4.1.1', '4.2.0']]]), { force: true });
      expect(sync).toThrow(blocked ? /rollback failed.*backup/i : /index replacement failed/);
    } finally {
      hook.mockRestore();
    }
    expect(readFileSync(index, 'utf8')).toBe(original);
    expect(readFileSync(previous, 'utf8')).toBe(snapshot('4.1.1'));
    expect(existsSync(join(dataDir, 'v4.2.0.json'))).toBe(false);
    expect(readFileSync(blocked ? backup : primary, 'utf8')).toBe(snapshot('4.1.1'));
    expect(existsSync(stage)).toBe(blocked);
  });

  it('refreshes assets and repairs a stale primary without extracting a cached tag again', () => {
    writeFileSync(index, JSON.stringify({ v3: { '3.26': '3.26.20' } }));
    writeFileSync(join(dataDir, 'v3.26.20.json'), snapshot('3.26.20'));
    writeFileSync(join(dataDir, 'v6.4.4.json'), snapshot('6.4.4'));
    writeFileSync(join(dataDir, 'v6.json'), 'stale');
    writeFileSync(join(dataDir, 'design-v6.md'), 'previous design');
    vi.mocked(execFileSync).mockImplementation((_cmd, args = []) => {
      expect(args[0]).toBe('worktree');
      if (args[1] === 'add') writeFileSync(join(args[3], 'BUG_VERSIONS.json'), '{"6.0.0":["url"]}');
      return '';
    });

    syncSnapshots(repo, dataDir, new Map([[6, ['6.4.4']]]), { assets: true });
    expect(existsSync(join(dataDir, 'v3.26.20.json'))).toBe(true);
    expect(readFileSync(join(dataDir, 'v6.json'), 'utf8')).toBe(snapshot('6.4.4'));
    expect(readFileSync(join(dataDir, 'design-v6.md'), 'utf8')).toBe('previous design');
    expect(readFileSync(join(dataDir, 'bug-versions.json'), 'utf8')).toBe('{"6.0.0":["url"]}');
  });

  it('rebuilds each latest stable patch in a fresh worktree and copies the newest snapshot verbatim', () => {
    writeFileSync(join(dataDir, 'v5.1.2.json'), 'stale');
    writeFileSync(join(dataDir, 'v5.1.1.json'), 'superseded');
    const sources = new Set<string>();
    const packages: string[] = [];
    vi.mocked(execFileSync).mockImplementation((cmd, args = [], options) => {
      const cwd = String(options?.cwd);
      if (args.includes('pack')) {
        packages.push(args.at(-2)!);
        writeFileSync(join(cwd, 'antd.tgz'), '');
      } else if (cmd === 'tar') {
        mkdirSync(join(cwd, 'package/es/version'), { recursive: true });
        writeFileSync(join(cwd, args.at(-1)!), packages.at(-1)!);
      } else if (cmd === process.execPath) {
        const source = args[args.indexOf('--antd-dir') + 1];
        const output = args.at(-1)!;
        const version = basename(output, '.json').slice(1);
        expect(source).not.toBe(repo);
        sources.add(source);
        expect(readFileSync(join(source, 'components/version/token-meta.json'), 'utf8')).toBe(`antd@${version}`);
        writeFileSync(output, snapshot(version));
      }
      return '';
    });

    syncSnapshots(repo, dataDir, new Map([[5, ['5.1.1', '5.1.2', '5.2.0', '5.3.0-rc.1']]]), { force: true });
    expect(sources.size).toBe(2);
    expect(packages).toEqual(['antd@5.1.2', 'antd@5.2.0']);
    expect(JSON.parse(readFileSync(index, 'utf8'))).toEqual({ v5: { '5.1': '5.1.2', '5.2': '5.2.0' } });
    expect(readFileSync(join(dataDir, 'v5.json'), 'utf8')).toBe(snapshot('5.2.0'));
    expect(readFileSync(join(dataDir, 'v5.1.2.json'), 'utf8')).toBe(snapshot('5.1.2'));
    expect(existsSync(join(dataDir, 'v5.1.1.json'))).toBe(false);
  });
});
