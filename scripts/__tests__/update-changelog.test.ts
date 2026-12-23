import { describe, expect, it } from 'vitest';
import { extractReleaseNotes } from '../extract-changelog.js';
import { updateChangelog } from '../update-changelog.js';

describe('updateChangelog', () => {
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
