import { afterEach, describe, expect, it, vi } from 'vitest';
import os from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { execFile } from 'node:child_process';
import { collectEnvinfo } from '../commands/env.js';

const responses = vi.hoisted(() => new Map<string, string>());
vi.mock('node:child_process', () => ({
  execFile: vi.fn((file, args, _options, callback) => {
    const text = responses.get([file, ...args].join(' '));
    callback(text === undefined ? new Error('not installed') : null, text ?? '');
  }),
}));

describe('collectEnvinfo', () => {
  afterEach(() => {
    responses.clear();
    vi.unstubAllEnvs();
    vi.clearAllMocks();
    vi.restoreAllMocks();
  });

  it('keeps installed tools and reads the registry from the selected project', async () => {
    vi.spyOn(os, 'platform').mockReturnValue('linux');
    const cwd = join(os.tmpdir(), 'project with spaces');
    const bin = dirname(process.execPath);
    vi.stubEnv('PATH', ['.', join(cwd, 'bin'), join(os.tmpdir(), 'node_modules', '.bin'), bin].join(delimiter));
    vi.stubEnv('SHELL', '/bin/bash');
    responses.set('lsb_release -ds', 'Debian GNU/Linux 13');
    responses.set('bash --version', 'GNU bash, version 5.2.15');
    responses.set('npm config get registry', 'https://registry.example.org/\n');
    responses.set('npm --version', '11.2.0');
    responses.set('git --version', 'git version 2.49.0');
    responses.set('which git', '/usr/bin/git\n');
    responses.set('pnpm --version', 'unavailable');
    responses.set('firefox --version', 'Mozilla Firefox 136.0.2');

    const data = await collectEnvinfo(cwd);
    expect(data.System.OS).toBe('Debian GNU/Linux 13');
    expect(data.System.Shell).toEqual({ version: '5.2.15', path: '/bin/bash' });
    expect(data.Binaries.Node).toMatchObject({ version: process.versions.node });
    expect(data.Binaries.Registry).toBe('https://registry.example.org/');
    expect(data.Binaries.npm).toEqual({ version: '11.2.0' });
    expect(execFile).toHaveBeenCalledWith('npm', ['config', 'get', 'registry'],
      expect.objectContaining({ cwd, timeout: expect.any(Number) }), expect.any(Function));
    expect(execFile).toHaveBeenCalledWith('git', ['--version'],
      expect.objectContaining({ cwd: bin, env: expect.objectContaining({ PATH: bin }) }), expect.any(Function));
    expect(data.Binaries.pnpm).toBeUndefined();
    expect(data.Utilities.Git).toEqual({ version: '2.49.0', path: '/usr/bin/git' });
    expect(data.Browsers.Firefox).toMatchObject({ version: '136.0.2' });
  });

  it('keeps system and Node details when optional tools are missing', async () => {
    vi.spyOn(os, 'platform').mockReturnValue('linux');
    vi.stubEnv('SHELL', undefined);
    vi.stubEnv('ComSpec', undefined);
    const data = await collectEnvinfo();
    expect(data.System.OS).toBe(`${os.type()} ${os.release()}`);
    expect(data.System.Shell).toBeNull();
    expect(data.Binaries.Node).toMatchObject({ version: process.versions.node });
    expect(data.Binaries.Registry).toBeNull();
    expect(data.Browsers).toBeUndefined();
  });

  it('skips subprocesses when PATH is missing or contains only project binaries', async () => {
    vi.spyOn(os, 'platform').mockReturnValue('freebsd');
    vi.spyOn(os, 'cpus').mockReturnValue([]);
    const cwd = join(os.tmpdir(), 'test-app');
    for (const path of [undefined, ['.', join(cwd, 'bin')].join(delimiter)]) {
      vi.stubEnv('PATH', path);
      const data = await collectEnvinfo(cwd);
      expect(data.System.CPU).toBe(`(0) ${os.arch()}`);
      expect(data.Binaries.Node).toMatchObject({ version: process.versions.node });
      expect(data.Binaries.Registry).toBeNull();
    }
    expect(execFile).not.toHaveBeenCalled();
  });

  it('reads macOS versions from the OS and application metadata', async () => {
    vi.spyOn(os, 'platform').mockReturnValue('darwin');
    responses.set('sw_vers -productVersion', '15.3.1');
    responses.set('plutil -extract CFBundleShortVersionString raw -o - /Applications/Google Chrome.app/Contents/Info.plist', '136.0.1.2');
    const data = await collectEnvinfo();
    expect(data.System.OS).toBe('macOS 15.3.1');
    expect(data.Browsers.Chrome).toMatchObject({ version: '136.0.1.2' });
  });

  it('reads Windows browser versions without starting the browser', async () => {
    vi.spyOn(os, 'platform').mockReturnValue('win32');
    vi.stubEnv('SHELL', undefined);
    vi.stubEnv('ComSpec', 'cmd.exe');
    responses.set('cmd.exe /d /c npm config get registry', 'https://registry.example.org/');
    responses.set('cmd.exe /d /c npm --version', '11.2.0');
    responses.set('where npm', 'C:\\Node\\npm.cmd\r\nD:\\Node\\npm.cmd');
    responses.set('reg query HKCU\\Software\\Microsoft\\Edge\\BLBeacon /v version', 'version    REG_SZ    136.0.1.2');
    const data = await collectEnvinfo();
    expect(data.Browsers.Edge).toMatchObject({ version: '136.0.1.2' });
    expect(data.Binaries.npm).toEqual({ version: '11.2.0', path: 'C:\\Node\\npm.cmd' });
    expect(data.Binaries.Registry).toBe('https://registry.example.org/');
    expect(execFile).toHaveBeenCalledWith('cmd.exe', ['/d', '/c', 'npm', 'config', 'get', 'registry'],
      expect.objectContaining({ env: expect.objectContaining({ NoDefaultCurrentDirectoryInExePath: '1' }) }),
      expect.any(Function));
  });
});

describe('scanEcosystem dotfile skipping', () => {
  it('skips dotted entries inside @ant-design scope', async () => {
    const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const { scanEcosystem } = await import('../commands/env.js');
    const tempDir = mkdtempSync(join(tmpdir(), 'antd-cli-scan-'));
    try {
      mkdirSync(join(tempDir, 'node_modules', '@ant-design', '.cache'), { recursive: true });
      writeFileSync(
        join(tempDir, 'node_modules', '@ant-design', '.cache', 'package.json'),
        JSON.stringify({ version: '0.0.0' }),
      );
      mkdirSync(join(tempDir, 'node_modules', '@ant-design', 'real-pkg'), { recursive: true });
      writeFileSync(
        join(tempDir, 'node_modules', '@ant-design', 'real-pkg', 'package.json'),
        JSON.stringify({ version: '1.0.0' }),
      );
      const result = scanEcosystem(tempDir);
      expect(result['@ant-design/.cache']).toBeUndefined();
      expect(result['@ant-design/real-pkg']).toBe('1.0.0');
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
