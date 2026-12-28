import { basename } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as list from '../commands/list.js';
import { loadMetadataForVersion as load } from '../data/loader.js';
import { createToolHandler } from '../mcp/tools.js';
import { runCLI } from './helper.js';

vi.mock('../utils/store.js', () => ({ configStore: {}, cacheStore: {} }));
vi.mock('node:fs', () => {
  const snapshot = JSON.stringify({
    version: '5.3.3',
    majorVersion: 'v5',
    apiVersions: ['5.3.1', '5.3.2', '5.3.3'],
    components: [{ name: 'Button', props: [], demos: [{ name: 'basic', code: '<Button />' }] }],
  });
  const files = new Map([
    ['versions.json', JSON.stringify({ v5: { '5.3': '5.3.3' } })],
    ['v5.3.3.json', snapshot],
    ['v5.json', snapshot],
    // Auto-detection resolves the same missing patch as the explicit flag.
    ['package.json', JSON.stringify({ version: '5.3.4' })],
  ]);
  return {
    existsSync: vi.fn((path: string) => files.has(basename(path))),
    readFileSync: vi.fn((path: string) => files.get(basename(path))),
  };
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('version fallback warning', () => {
  const call = createToolHandler({ version: '5.3.4', pinned: true, lang: 'en' });

  function capture() {
    return vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
  }

  it('reports the requested and bundled versions on stderr', async () => {
    const spy = capture();
    const result = await call('antd_list', {});
    expect(JSON.parse(result.content[0].text)[0].name).toBe('Button');
    expect(spy).toHaveBeenCalledWith(
      expect.stringContaining('[antd-cli] Using the 5.3.3 snapshot for antd 5.3.4.'),
    );
  });

  it.each([
    { tty: true, force: undefined, colored: true },
    { tty: true, force: '0', colored: false },
    { tty: false, force: undefined, colored: false },
    { tty: false, force: '1', colored: true },
  ])('respects FORCE_COLOR=$force with stderr.isTTY=$tty', async ({ tty, force, colored }) => {
    const original = Object.getOwnPropertyDescriptor(process.stderr, 'isTTY');
    const spy = capture();
    vi.stubEnv('NO_COLOR', undefined);
    vi.stubEnv('FORCE_COLOR', force);
    vi.stubEnv('TERM', 'xterm-256color');
    try {
      Object.defineProperty(process.stderr, 'isTTY', { configurable: true, value: tty });
      await call('antd_list', {});
      expect(spy).toHaveBeenCalledWith(expect.stringContaining('Using the 5.3.3 snapshot'));
      if (colored) expect(spy.mock.calls[0][0]).toContain('\x1b[33m');
      else expect(spy.mock.calls[0][0]).not.toContain('\x1b[');
    } finally {
      if (original) Object.defineProperty(process.stderr, 'isTTY', original);
      else Reflect.deleteProperty(process.stderr, 'isTTY');
    }
  });

  it('keeps a successful MCP warning when another call fails during the lookup', async () => {
    const spy = capture();
    let failed: ReturnType<typeof call> | undefined;
    vi.spyOn(list, 'listComponents').mockImplementationOnce(({ version }) => {
      load(version);
      failed = call('antd_info', { component: 'Missing' });
      return [];
    });

    await call('antd_list', {});
    expect(await failed).toMatchObject({ isError: true });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith(expect.stringContaining('Using the 5.3.3 snapshot'));
  });

  it('does not warn for an auto-detected MCP version', async () => {
    const spy = capture();
    const auto = createToolHandler({ version: '5.3.4', lang: 'en' });
    await auto('antd_list', {});
    expect(spy).not.toHaveBeenCalled();
  });

  it('warns when requested major has no bundled snapshot', async () => {
    const spy = capture();
    const missing = createToolHandler({ version: '99.0.0', pinned: true, lang: 'en' });
    await missing('antd_list', {});
    expect(spy).toHaveBeenCalledWith(
      expect.stringContaining('[antd-cli] No bundled snapshot for antd 99.0.0.'),
    );
  });

  it('uses the same localized notice as the CLI', async () => {
    const cli = await runCLI('list', '--version', '5.3.2', '--lang', 'zh');
    const spy = capture();
    const zh = createToolHandler({ version: '5.3.2', pinned: true, lang: 'zh' });
    await zh('antd_list', {});
    expect(cli.stderr).toBe('[antd-cli] 查询 antd 5.3.2 使用的是 5.3.3 快照。');
    expect(spy).toHaveBeenCalledWith(expect.stringContaining(cli.stderr));
  });

  it('does not warn on an exact match', async () => {
    const spy = capture();
    const exact = createToolHandler({ version: '5.3.3', pinned: true, lang: 'en' });
    await exact('antd_list', {});
    expect(spy).not.toHaveBeenCalled();
  });

  it('identifies the snapshot for each indexed patch without reporting it as unavailable', async () => {
    const spy = capture();
    vi.stubEnv('NO_COLOR', '1');
    const result = await call('antd_changelog', { v1: '5.3.1', v2: '5.3.2' });
    expect(JSON.parse(result.content[0].text)).toMatchObject({ from: '5.3.1', to: '5.3.2' });
    expect(spy.mock.calls).toEqual([
      ['[antd-cli] Using the 5.3.3 snapshot for antd 5.3.1.\n'],
      ['[antd-cli] Using the 5.3.3 snapshot for antd 5.3.2.\n'],
    ]);
  });

  it('deduplicates equivalent versions within each MCP diff', async () => {
    const spy = capture();
    const versions = { v1: 'v5.3.2+local', v2: '5.3.2' };
    await call('antd_changelog', versions);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith(expect.stringContaining('Using the 5.3.3 snapshot for antd 5.3.2.'));
    await call('antd_changelog', versions);
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it('keeps the warning plain when NO_COLOR and FORCE_COLOR are both set', async () => {
    const spy = capture();
    vi.stubEnv('FORCE_COLOR', '1');
    vi.stubEnv('NO_COLOR', '1');
    await call('antd_list', {});
    expect(spy).toHaveBeenCalledWith(expect.stringContaining('Using the 5.3.3 snapshot'));
    expect(spy.mock.calls[0][0]).not.toContain('\x1b[');
  });

  it('should warn on stderr but still output when --version falls back', async () => {
    const result = await runCLI('demo', 'Button', 'basic', '--version', '5.3.4', '--format', 'json');
    expect(result.exitCode).toBe(0);
    expect(result.stderr).toContain('5.3.4');
    expect(result.stderr).toContain('5.3.3');
    const data = JSON.parse(result.stdout);
    expect(data.component).toBe('Button');
    expect(data.demo).toBe('basic');
  });

  it('should not warn on a later command without --version in the same process', async () => {
    await runCLI('demo', 'Button', 'basic', '--version', '5.3.4');
    const result = await runCLI('demo', 'Button', 'basic', '--format', 'json');
    expect(result.exitCode).toBe(0);
    expect(result.stderr).toBe('');
  });

  it('keeps JSON errors parseable when a fallback was needed', async () => {
    const result = await runCLI('info', 'Missing', '--version', '5.3.4', '--format', 'json');
    expect(result.exitCode).toBe(1);
    expect(JSON.parse(result.stderr).code).toBe('COMPONENT_NOT_FOUND');
  });

  it('emits fallback notices for successful MCP calls without carrying over errors', async () => {
    const spy = capture();
    const [failure, success] = await Promise.all([
      call('antd_info', { component: 'Missing' }),
      call('antd_changelog', { v1: '5.3.2', v2: '5.3.3' }),
    ]);
    expect(failure.isError).toBe(true);
    expect(success.isError).toBeUndefined();
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith(expect.stringContaining('Using the 5.3.3 snapshot for antd 5.3.2.'));
  });

  it('should warn again on each CLI invocation with the same fallback version', async () => {
    const first = await runCLI('demo', 'Button', 'basic', '--version', '5.3.4', '--format', 'json');
    const second = await runCLI('demo', 'Button', 'basic', '--version', '5.3.4', '--format', 'json');
    expect(first.stderr).toBe('[antd-cli] Using the 5.3.3 snapshot for antd 5.3.4.');
    expect(second.stderr).toBe(first.stderr);
  });
});
