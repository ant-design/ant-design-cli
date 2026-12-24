import { basename } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { enableVersionFallbackWarning, flushVersionFallbackWarnings, loadMetadataForVersion as load } from '../data/loader.js';
import { createToolHandler } from '../mcp/tools.js';
import { runCLI } from './helper.js';

vi.mock('../utils/store.js', () => ({ configStore: {}, cacheStore: {} }));
vi.mock('node:fs', () => {
  const snapshot = JSON.stringify({
    version: '5.3.3',
    majorVersion: 'v5',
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
  enableVersionFallbackWarning(false);
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('version fallback warning', () => {
  function capture() {
    enableVersionFallbackWarning(true);
    return vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
  }

  it('reports the requested and bundled versions on stderr', () => {
    const spy = capture();
    expect(load('5.3.4').version).toBe('5.3.3');
    flushVersionFallbackWarnings();
    expect(spy).toHaveBeenCalledWith(
      expect.stringContaining('Version 5.3.4 is not available; using bundled snapshot 5.3.3 instead.'),
    );
  });

  it('colors the warning on stderr TTY', () => {
    const original = Object.getOwnPropertyDescriptor(process.stderr, 'isTTY');
    const spy = capture();
    vi.stubEnv('NO_COLOR', undefined);
    vi.stubEnv('FORCE_COLOR', undefined);
    vi.stubEnv('TERM', 'xterm-256color');
    try {
      Object.defineProperty(process.stderr, 'isTTY', { configurable: true, value: true });
      load('5.3.4');
      flushVersionFallbackWarnings();
      expect(spy).toHaveBeenCalledWith(expect.stringContaining('\x1b[33m'));
    } finally {
      if (original) Object.defineProperty(process.stderr, 'isTTY', original);
      else Reflect.deleteProperty(process.stderr, 'isTTY');
    }
  });

  it('does not warn by default', () => {
    const spy = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    load('5.3.4');
    flushVersionFallbackWarnings();
    expect(spy).not.toHaveBeenCalled();
  });

  it('warns when requested major has no bundled snapshot', () => {
    const spy = capture();
    load('99.0.0');
    flushVersionFallbackWarnings();
    expect(spy).toHaveBeenCalledWith(
      expect.stringContaining('[antd-cli] Warning: Version 99.0.0 is not available; no bundled snapshot found.'),
    );
  });

  it('does not warn on an exact match', () => {
    const spy = capture();
    load('5.3.3');
    flushVersionFallbackWarnings();
    expect(spy).not.toHaveBeenCalled();
  });

  it('deduplicates repeated warnings only within one invocation', () => {
    const spy = capture();
    load('5.3.4');
    load('5.3.4');
    flushVersionFallbackWarnings();
    expect(spy).toHaveBeenCalledTimes(1);
    enableVersionFallbackWarning(true);
    load('5.3.4');
    flushVersionFallbackWarnings();
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it('keeps the warning plain when NO_COLOR and FORCE_COLOR are both set', () => {
    const spy = capture();
    vi.stubEnv('FORCE_COLOR', '1');
    vi.stubEnv('NO_COLOR', '1');
    load('5.3.4');
    flushVersionFallbackWarnings();
    expect(spy).toHaveBeenCalledWith(expect.stringContaining('using bundled snapshot 5.3.3'));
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
    const call = createToolHandler({ version: '5.3.4', lang: 'en' });
    await call('antd_info', { component: 'Missing' });
    flushVersionFallbackWarnings();
    expect(spy).not.toHaveBeenCalled();
    const result = await call('antd_list', {});
    expect(JSON.parse(result.content[0].text)[0].name).toBe('Button');
    expect(spy).toHaveBeenCalledWith(expect.stringContaining('using bundled snapshot 5.3.3'));
  });

  it('should warn again on each CLI invocation with the same fallback version', async () => {
    const first = await runCLI('demo', 'Button', 'basic', '--version', '5.3.4', '--format', 'json');
    const second = await runCLI('demo', 'Button', 'basic', '--version', '5.3.4', '--format', 'json');
    expect(first.stderr).toContain('using bundled snapshot 5.3.3');
    expect(second.stderr).toContain('using bundled snapshot 5.3.3');
  });
});
