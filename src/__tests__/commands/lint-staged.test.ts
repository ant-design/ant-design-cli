import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { run } from '../helper.js';

vi.mock('node:child_process', () => ({ execFileSync: vi.fn() }));

it('resolves Git roots once per directory and diff bases once per repository', async () => {
  const dir = mkdtempSync(join(realpathSync(tmpdir()), 'antd-lint-'));
  const git = vi.mocked(execFileSync);
  try {
    const src = join(dir, 'src');
    mkdirSync(src);
    git.mockClear().mockImplementation((_cmd, args) => args?.[0] === 'rev-parse' ? dir : '');

    await run('lint', dir, src, src, '--diff', 'HEAD', '--format', 'json');
    const calls = git.mock.calls.map(([, args]) => args?.[0]);
    expect(calls.filter(cmd => cmd === 'rev-parse')).toHaveLength(2);
    expect(calls.filter(cmd => cmd === 'merge-base')).toHaveLength(1);
  } finally {
    git.mockReset();
    rmSync(dir, { recursive: true, force: true });
  }
});

it('reads the index blob when older Git rejects cat-file -z', async () => {
  const git = vi.mocked(execFileSync);
  git.mockReturnValueOnce(process.cwd())
    .mockReturnValueOnce('staged.tsx\0')
    .mockImplementationOnce(() => { throw new Error('unknown option: -z'); })
    .mockReturnValueOnce("import { Image } from 'antd'; export default <Image />;");

  const result = JSON.parse(await run('lint', '--staged', '--format', 'json'));
  expect(git).toHaveBeenCalledWith('git', ['cat-file', expect.any(String), '-z'], expect.anything());
  expect(git).toHaveBeenCalledWith('git', ['cat-file', 'blob', ':./staged.tsx'], expect.anything());
  expect(result.summary.a11y).toBe(1);
});
