import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { extractDemos } from '../demos.js';

describe('extractDemos', () => {
  let root: string;
  let demo: string;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'antd-cli-demos-'));
    demo = path.join(root, 'components', 'button', 'demo');
    fs.mkdirSync(demo, { recursive: true });
  });

  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  const zh = '第一段。\n\n```diff\n+ code\n```\n\n第二段。';
  const descriptions = `## zh-CN\n\n${zh}\n\n## en-US\n\nFirst.\n\nSecond.`;

  it.each([['v3', 'jsx'], ['v4', 'tsx'], ['v4', 'js']])('reads %s embedded %s', (version, lang) => {
    const md = `---
title:
  zh-CN: 基础
  en-US: Basic
---
${descriptions}

\`\`\`${lang}
render();
\`\`\`
`;
    fs.writeFileSync(path.join(demo, 'basic.md'), md);
    fs.writeFileSync(path.join(demo, 'debug.md'), md.replace('title:', 'debug: true\ntitle:'));
    fs.writeFileSync(path.join(demo, 'no-code.md'), descriptions);

    expect(extractDemos(root, 'button', version)).toEqual([{
      name: 'basic', title: 'Basic', titleZh: '基础',
      description: 'First.\n\nSecond.', descriptionZh: zh,
      code: 'render();',
    }]);
  });

  it.each(['```css\nbutton {}\n```', '<style>button {}</style>'])('keeps localized descriptions without %s', (css) => {
    fs.writeFileSync(path.join(demo, '../index.en-US.md'),
      '<code src="./demo/basic.tsx">Basic</code>\n<code src="./demo/test.tsx" debug>Debug</code>');
    fs.writeFileSync(path.join(demo, '../index.zh-CN.md'), '<code src="./demo/basic.tsx">基础</code>');
    for (const file of ['basic.tsx', 'test.tsx', 'unlisted.tsx']) {
      fs.writeFileSync(path.join(demo, file), 'export default Button;');
    }
    fs.writeFileSync(path.join(demo, 'basic.md'), descriptions + '\n\n' + css);

    expect(extractDemos(root, 'button', 'v6')).toEqual([{
      name: 'basic', title: 'Basic', titleZh: '基础',
      description: 'First.\n\nSecond.', descriptionZh: zh,
      code: 'export default Button;',
    }]);
  });
});
