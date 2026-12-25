import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { extractChangelog } from '../changelog.js';

describe('extractChangelog', () => {
  it('matches reordered fixes when inline code formatting differs or only the interaction distinguishes them', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'antd-cli-changelog-'));
    try {
      writeFileSync(path.join(dir, 'CHANGELOG.en-US.md'), `## 6.7.0
- Tree
  - 🐞 Fix Tree unexpectedly scrolling when a focusable element inside a node title receives focus. [#59274](url)
  - 🐞 Fix Tree drop targets before nested first-child nodes, overwritten custom drag text, and delayed hover expansion after unmount. [#59274](url)
## 4.0.0-rc.6
- Descriptions
  - 🐞 Fix Non-bordered titles under \`vertical\` are also a problem for \`td\`. [#21542](url)
  - 🐞 Fix \`vertical\` and \`bordered\` layout issues. [#21542](url)
## 3.20.0
- 🐞 Drawer fixes \`maskCloseble\` to false, keyboard ESC closes invalid. [#17316](url)
- 🌟 Drawer adds \`keyboard\` to allow opening and closing of responses to keyboard events. [#17316](url)
`);
      writeFileSync(path.join(dir, 'CHANGELOG.zh-CN.md'), `## 6.7.0
- Tree
  - 🐞 修复 Tree 拖拽到嵌套首个子节点前方时目标错误、自定义拖拽文本被覆盖，以及卸载后仍触发悬停展开的问题。 [#59274](url)
  - 🐞 修复 Tree 标题内子元素获得焦点时列表意外滚动的问题。 [#59274](url)
## 4.0.0-rc.6
- Descriptions
  - 🐞 修复 \`vertical\` 且 \`bordered\` 布局混乱的问题。[#21542](url)
  - 🐞 修复 \`vertical\` 下且非 \`bordered\` 标题也是 \`td\` 的问题。[#21542](url)
## 3.20.0
- 🌟 Drawer 新增 \`keyboard\`，允许打开关闭对键盘事件的响应。[#17316](url)
- 🐞 Drawer 修复 \`maskCloseble\` 为 false，键盘 ESC 关闭无效的问题。[#17316](url)
`);
      const changes = extractChangelog(dir).flatMap(entry => entry.changes);
      expect(changes.at(-1)?.type).toBe('feature');
      expect(changes.map(change => change.descriptionZh)).toEqual([
        expect.stringContaining('获得焦点'),
        expect.stringContaining('拖拽到'),
        expect.stringContaining('`td`'),
        expect.stringContaining('布局混乱'),
        expect.stringContaining('`maskCloseble`'),
        expect.stringContaining('`keyboard`'),
      ]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('matches repeated PRs by component or inline code and skips ambiguous or conflicting entries', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'antd-cli-changelog-'));
    try {
      for (const name of ['button', 'list', 'typography']) {
        mkdirSync(path.join(dir, 'components', name), { recursive: true });
      }
      writeFileSync(path.join(dir, 'CHANGELOG.en-US.md'), `## 3.15.0
- 🐞 Fix Button \`icon\`. [#1](url)
- 🐞 Fix Button \`loading\`. [#1](url)
- 🐞 Fix List layout. [#1](url)
- 🐞 Fix Button width. [#2](url)
- 🐞 Fix Button height. [#2](url)
- 🐞 Fix Typography dom structure. [#15210](url)
- 🐞 Fix \`contextMenu\`\b. [#3](url)
`);
      writeFileSync(path.join(dir, 'CHANGELOG.zh-CN.md'), `## 3.15.0
- 🐞 修复 List 布局。 [#1](url)
- 🐞 修复 Button \`loading\`。 [#1](url)
- 🐞 修复 Button \`icon\`。 [#1](url)
- 🐞 修复 Button 高度。 [#2](url)
- 🐞 修复 Button 宽度。 [#2](url)
- ⚡️ 重构并简化了 List Item 的 dom 结构。 [#15210](url)
- 🐞 修复 \`contextMenu\`\t旋转 90\b 度的问题。 [#3](url)
`);
      const [entry] = extractChangelog(dir);
      expect(entry.changes.map(change => change.descriptionZh)).toEqual([
        '🐞 修复 Button `icon`。',
        '🐞 修复 Button `loading`。',
        '🐞 修复 List 布局。',
        undefined,
        undefined,
        undefined,
        '🐞 修复 `contextMenu`\t旋转 90 度的问题。',
      ]);
      expect(entry.changes[6].description).toBe('🐞 Fix `contextMenu`.');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('matches translations by release and pull request while preserving package names and inline code', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'antd-cli-changelog-'));
    const pr = (n: number) => `[#${n}](https://github.com/ant-design/ant-design/pull/${n})`;
    try {
      writeFileSync(path.join(dir, 'CHANGELOG.en-US.md'), `## 6.7.4
- 🌐 Localization
  - 🇮🇳 Correct Hindi labels. ${pr(2)} [@first-last](https://github.com/first-last)
- ⚡️ Improve \`@rc-component/form\` performance. ${pr(1)}
- ⚡ Speed up @rc-component/drawer. ${pr(3)} [@github-actions](https://github.com/apps/github-actions)
- 🗑 Deprecate \`legacy\`.
  - 🗑 Replace \`legacy\` with \`modern\`. ${pr(4)}
## 6.7.3
- 🐞 Fix an earlier issue. ${pr(1)}
`);
      writeFileSync(path.join(dir, 'CHANGELOG.zh-CN.md'), `## 6.7.4
- ⚡️ 优化 \`@rc-component/form\` 性能。${pr(1)} [@first-last](https://github.com/first-last)
- 🇮🇳 修正印地语翻译。${pr(2)}
`);
      const [latest, previous] = extractChangelog(dir);
      expect(latest.changes).toEqual([
        { component: 'General', type: 'other', description: '🇮🇳 Correct Hindi labels.', descriptionZh: '🇮🇳 修正印地语翻译。' },
        { component: 'General', type: 'performance', description: '⚡️ Improve `@rc-component/form` performance.', descriptionZh: '⚡️ 优化 `@rc-component/form` 性能。' },
        { component: 'General', type: 'performance', description: '⚡ Speed up @rc-component/drawer.' },
        { component: 'General', type: 'deprecation', description: '🗑 Deprecate `legacy`.' },
        { component: 'General', type: 'deprecation', description: '🗑 Replace `legacy` with `modern`.' },
      ]);
      expect(previous.changes[0].descriptionZh).toBeUndefined();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('retains emoji bullets and limits component ownership to indented changes', () => {
    const antdDir = mkdtempSync(path.join(tmpdir(), 'antd-cli-changelog-'));

    try {
      mkdirSync(path.join(antdDir, 'components', 'alert'), { recursive: true });
      mkdirSync(path.join(antdDir, 'components', 'style'), { recursive: true });
      mkdirSync(path.join(antdDir, 'components', 'overview'), { recursive: true });
      writeFileSync(
        path.join(antdDir, 'CHANGELOG.en-US.md'),
        `## 6.5.0
\`2026-07-10\`

- 📦 Internal package maintenance
- 📖 Documentation refresh
- ⌨️ Keyboard navigation improvements
- 🇳🇴 Norwegian locale update
- 🔥 Add the antd DESIGN.md document
- 📖 Update Ant Design CLI docs
- 🐞 Fix disabled FloatButton.Group style
- 🐞 Fix style of Button
- 📖 Update Overview documentation
- Button
  - 🐞 Fix focus handling
  - 🆕 Add loading state
- 🔥 Add Alert hot-path support
`,
      );

      expect(extractChangelog(antdDir)).toEqual([
        {
          version: '6.5.0',
          date: '2026-07-10',
          changes: [
            { component: 'General', type: 'other', description: '📦 Internal package maintenance' },
            { component: 'General', type: 'other', description: '📖 Documentation refresh' },
            { component: 'General', type: 'other', description: '⌨️ Keyboard navigation improvements' },
            { component: 'General', type: 'other', description: '🇳🇴 Norwegian locale update' },
            { component: 'General', type: 'feature', description: '🔥 Add the antd DESIGN.md document' },
            { component: 'General', type: 'other', description: '📖 Update Ant Design CLI docs' },
            { component: 'General', type: 'fix', description: '🐞 Fix disabled FloatButton.Group style' },
            { component: 'General', type: 'fix', description: '🐞 Fix style of Button' },
            { component: 'General', type: 'other', description: '📖 Update Overview documentation' },
            { component: 'Button', type: 'fix', description: '🐞 Fix focus handling' },
            { component: 'Button', type: 'feature', description: '🆕 Add loading state' },
            { component: 'Alert', type: 'feature', description: '🔥 Add Alert hot-path support' },
          ],
        },
      ]);
    } finally {
      rmSync(antdDir, { recursive: true, force: true });
    }
  });
});
