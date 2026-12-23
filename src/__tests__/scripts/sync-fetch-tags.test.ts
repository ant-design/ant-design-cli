import { existsSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { fetchTags, withTag } from '../../../scripts/sync.js';

vi.mock('node:child_process', () => ({ execFileSync: vi.fn() }));

describe('sync tag fetching', () => {
  it('fails closed when release tags cannot be fetched', () => {
    vi.mocked(execFileSync).mockImplementationOnce(() => {
      throw Object.assign(new Error('network failed'), { stderr: Buffer.from('fatal: unable to access remote') });
    });
    expect(() => fetchTags(6)).toThrow(/fatal: unable to access remote/);
  });

  it('keeps the tag in a single argument and removes only the temporary worktree on failure', () => {
    const repo = '/tmp/antd-cli-checkout';
    const tag = '6.5.0; touch /tmp/antd-cli-pwned';
    let source = '';
    expect(() => withTag(repo, tag, (dir) => {
      source = dir;
      throw new Error('extract failed');
    })).toThrow('extract failed');

    expect(source).not.toBe(repo);
    expect(execFileSync).toHaveBeenCalledWith(
      'git', ['worktree', 'add', '--detach', source, `refs/tags/${tag}`], expect.objectContaining({ cwd: repo }),
    );
    expect(execFileSync).toHaveBeenLastCalledWith(
      'git', ['worktree', 'remove', '--force', source], expect.objectContaining({ cwd: repo }),
    );
    expect(existsSync(source)).toBe(false);
  });
});
