import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { run, runCLI } from './helper.js';

describe('CLI', () => {
  it('should show root help with the CLI version banner when no command is provided', async () => {
    const out = await run();
    expect(out).toMatch(/^▄██▄/);
    expect(out).toContain('███    ████    ███');
    expect(out).toContain('\n▄▀█ █▄ █ ▀█▀   █▀▄ █▀▀ █▀▀ █ █▀▀ █▄ █   █▀▀ █   █');
    expect(out).toContain('\n█▀█ █ ▀█  █    █▄▀ ██▄ ▄▄█ █ █▄█ █ ▀█   █▄▄ █▄▄ █');
    expect(out).toMatch(/@ant-design\/cli v\d+\.\d+\.\d+[-\w.]*/);
    expect(out).toContain('Usage: antd [options] [command]');
  });

  it('should show help', async () => {
    const out = await run('--help');
    expect(out).toMatch(/^▄██▄/);
    expect(out).toContain('███    ████    ███');
    expect(out).toContain('\n▄▀█ █▄ █ ▀█▀   █▀▄ █▀▀ █▀▀ █ █▀▀ █▄ █   █▀▀ █   █');
    expect(out).toContain('\n█▀█ █ ▀█  █    █▄▀ ██▄ ▄▄█ █ █▄█ █ ▀█   █▄▄ █▄▄ █');
    expect(out).toMatch(/@ant-design\/cli v\d+\.\d+\.\d+[-\w.]*/);
    expect(out).toContain('antd');
    expect(out).toContain('list');
    expect(out).toContain('info');
    expect(out).toContain('demo');
  });

  it('should show CLI version with -V', async () => {
    const out = await run('-V');
    expect(out).toMatch(/^\d+\.\d+\.\d+[-\w.]*$/);
    expect(out).not.toContain('ANT DESIGN');
  });

  it('should output error as JSON to stderr', async () => {
    const result = await runCLI('info', 'Btn', '--format', 'json');
    expect(result.stdout).toBe('');
    const data = JSON.parse(result.stderr);
    expect(data.error).toBe(true);
    expect(data.code).toBe('COMPONENT_NOT_FOUND');
    expect(data.suggestion).toContain('Button');
  });

  it.each(['csv', ''])('rejects invalid --format value "%s"', async (format) => {
    const result = await runCLI('info', 'Button', '--format', format);
    expect(result.exitCode).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain(`Invalid format '${format}'`);
    expect(result.stderr).toContain('json, text, markdown');
  });

  it('should not print an internal stack trace for invalid global options', () => {
    // The CLI subprocess runs outside Vitest's in-memory store mock.
    const home = mkdtempSync(join(tmpdir(), 'antd-cli-home-'));
    try {
      const env: NodeJS.ProcessEnv = { ...process.env, NO_UPDATE_CHECK: '1' };
      for (const key of ['HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'XDG_CONFIG_HOME', 'XDG_CACHE_HOME']) {
        env[key] = home;
      }
      delete env.VITEST;
      const result = spawnSync(process.execPath, ['dist/index.js', 'list', '--format', 'csv'], {
        cwd: process.cwd(),
        env,
        encoding: 'utf-8',
      });

      expect(result.status).toBe(1);
      expect(result.stderr).toContain("Invalid format 'csv'");
      expect(result.stderr).not.toContain('Error: EXIT:1');
      expect(result.stderr).not.toContain('at Object.callback');
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });

  it.each(['fr', ''])('rejects invalid --lang value "%s"', async (lang) => {
    const result = await runCLI('info', 'Button', '--lang', lang);
    expect(result.exitCode).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain(`Invalid language '${lang}'`);
    expect(result.stderr).toContain('en, zh');
  });

  it('should accept valid --format and --lang values', async () => {
    const result = await runCLI('info', 'Button', '--format', 'json', '--lang', 'zh');
    expect(result.exitCode).toBe(0);
    const data = JSON.parse(result.stdout);
    expect(data.name).toBe('Button');
  });
});
