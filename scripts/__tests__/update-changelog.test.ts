import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { extractReleaseNotes } from '../extract-changelog.js';
import { updateChangelog } from '../update-changelog.js';

describe('updateChangelog', () => {
  it('leaves both files unchanged when the second pending section is invalid', () => {
    const dir = mkdtempSync(join(tmpdir(), 'cli-release-'));
    const en = join(dir, 'CHANGELOG.md');
    const zh = join(dir, 'CHANGELOG.zh-CN.md');
    try {
      writeFileSync(en, '## Unreleased\n- Pending');
      writeFileSync(zh, '## 6.7.4');
      expect(() => execFileSync(process.execPath, [
        '--import', import.meta.resolve('tsx'), resolve('scripts/update-changelog.ts'),
        '--old', '6.7.4', '--new', '6.7.5', '--versions', 'v6@6.7.5',
      ], { cwd: dir, stdio: 'pipe' })).toThrow(/未发布/);
      expect(readFileSync(en, 'utf8')).toBe('## Unreleased\n- Pending');
      expect(readFileSync(zh, 'utf8')).toBe('## 6.7.4');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('rejects a misplaced pending section to avoid moving notes under the wrong version', () => {
    const content = '# Changelog\n## 6.7.4\nPrevious\n## Unreleased\n- Pending';
    expect(() => updateChangelog(content, 'en', '6.7.4', '6.7.5', 'v6@6.7.5')).toThrow(/Unreleased/);
  });

  it.each([
    ['en', 'Unreleased', 'Improve CLI output.', 'Update antd metadata'],
    ['zh', '未发布', '改进 CLI 输出。', '同步 antd 元数据'],
  ] as const)('carries %s notes into exactly one release', (lang, pending, note, metadata) => {
    const content = `# Title\n\n## ${pending}\n\n### CLI\n\n- ${note}\n\n## 6.7.4\n\nPrevious\n`;
    const updated = updateChangelog(content, lang, '6.7.4', '6.7.5', 'v6@6.7.5');
    const later = updateChangelog(updated, lang, '6.7.5', '6.7.6', 'v6@6.7.6');
    const notes = extractReleaseNotes(later, '6.7.5');
    expect(notes).toContain(`### CLI\n\n- ${note}`);
    expect(notes).toContain(`${metadata} ([v6@6.7.5](https://github.com/ant-design/ant-design-cli/compare/v6.7.4...v6.7.5#diff-`);
    expect(extractReleaseNotes(later, '6.7.6')).not.toContain(note);
    expect(extractReleaseNotes(later, '6.7.4')).toBe('Previous');
  });
});
