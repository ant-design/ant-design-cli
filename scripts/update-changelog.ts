/**
 * Move pending CLI notes into the next version and link each changed snapshot.
 * Usage: npx tsx scripts/update-changelog.ts --old 6.3.3 --new 6.3.4 --versions "v6@6.3.4"
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

export function updateChangelog(
  content: string,
  lang: 'en' | 'zh',
  oldVersion: string,
  newVersion: string,
  versions: string,
): string {
  const pending = lang === 'zh' ? '## 未发布' : '## Unreleased';
  if (content.match(/^## .+$/m)?.[0] !== pending) throw new Error(`Expected ${pending} as first section`);

  const date = new Date().toISOString().slice(0, 10);
  const compare = `https://github.com/ant-design/ant-design-cli/compare/v${oldVersion}...v${newVersion}`;
  const links = versions.split(', ').filter(Boolean).map((version) => {
    const [major] = version.split('@');
    const hash = crypto.createHash('sha256').update(`data/${major}.json`).digest('hex');
    return `[${version}](${compare}#diff-${hash})`;
  });
  const message = lang === 'zh' ? '同步 antd 元数据' : 'Update antd metadata';
  const metadata = links.length ? `\n\n- ${message} (${links.join(', ')})` : '';
  return content.replace(/^## .+$/m, `${pending}\n\n## [${newVersion}](${compare}) (${date})${metadata}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  function flag(name: string): string {
    const i = args.indexOf(`--${name}`);
    if (i === -1 || i + 1 >= args.length) throw new Error(`Missing --${name}`);
    return args[i + 1];
  }

  const oldVersion = flag('old');
  const newVersion = flag('new');
  const versions = flag('versions');
  const files = [['CHANGELOG.md', 'en'], ['CHANGELOG.zh-CN.md', 'zh']] as const;
  const updates = files.map(([file, lang]) => ({
    file,
    content: updateChangelog(fs.readFileSync(file, 'utf8'), lang, oldVersion, newVersion, versions),
  }));
  for (const { file, content } of updates) fs.writeFileSync(file, content);
}
