import { execFileSync } from 'node:child_process';
import { expect, it, vi } from 'vitest';
import { run } from '../helper.js';

vi.mock('node:child_process', () => ({ execFileSync: vi.fn() }));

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
