import { describe, it, expect } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { run, runStderr, formats } from '../snapshot-helper.js';

describe('migrate', () => {
  // v4 → v5
  for (const format of formats) {
    it(`migrate 4 5 --format ${format}`, async () => {
      expect(await run('migrate', '4', '5', '--format', format)).toMatchSnapshot();
    });
  }

  // v5 → v6
  for (const format of formats) {
    it(`migrate 5 6 --format ${format}`, async () => {
      expect(await run('migrate', '5', '6', '--format', format)).toMatchSnapshot();
    });
  }

  // --component filter
  it('migrate 4 5 --component Select', async () => {
    expect(await run('migrate', '4', '5', '--component', 'Select')).toMatchSnapshot();
  });

  it('migrate 4 5 --component Select --format json', async () => {
    expect(await run('migrate', '4', '5', '--component', 'Select', '--format', 'json')).toMatchSnapshot();
  });

  // --apply
  it.each(['text', 'json'])('migrate 4 5 --apply empty directory --format %s', async (format) => {
    const dir = mkdtempSync(join(tmpdir(), 'antd-cli-migrate-empty-'));
    try {
      const output = await run('migrate', '4', '5', '--apply', dir, '--format', format);
      const path = format === 'json' ? JSON.stringify(dir).slice(1, -1) : dir;
      expect(output.replaceAll(path, '<empty>')).toMatchSnapshot();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  // error: invalid path
  it('migrate 3 6 (invalid)', async () => {
    expect(await runStderr('migrate', '3', '6')).toMatchSnapshot();
  });
});
