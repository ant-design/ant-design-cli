import fs from 'node:fs';
import path from 'node:path';
import type { DemoData } from '../../src/types.js';
import { parseFrontMatter } from '../utils/frontMatter.js';

/** Collect whole language sections, stopping before embedded source and styles. */
function parseDemoMd(content: string) {
  const { data, content: body } = parseFrontMatter(content);
  const title = data.title;
  const localized = title && typeof title === 'object' ? title : {};
  const sections = body.split(/^(?:`{3,}(?:jsx?|tsx?|css)\b|<style>)/m, 1)[0].split(/^## /m);
  const description = (lang: string) => sections.find((s) => s.startsWith(lang))?.slice(lang.length).trim() || '';

  return {
    title: typeof title === 'string' ? title
      : 'en-US' in localized && typeof localized['en-US'] === 'string' ? localized['en-US'] : '',
    titleZh: 'zh-CN' in localized && typeof localized['zh-CN'] === 'string' ? localized['zh-CN'] : '',
    description: description('en-US'),
    descriptionZh: description('zh-CN'),
    code: body.match(/^```(?:jsx?|tsx?)[ \t]*\r?\n([\s\S]*?)^```/m)?.[1].trim() || '',
    debug: data.debug === true,
  };
}

/** Extract demo title from the component markdown's `<code>` tags */
function extractDemoTitles(
  enMdContent: string,
  zhMdContent: string,
): Map<string, { titleEn: string; titleZh: string }> {
  const titles = new Map<string, { titleEn: string; titleZh: string }>();

  // Parse <code src="./demo/basic.tsx">Title</code>
  const enRegex = /<code\s+src="\.\/demo\/([^"]+?)(?:\.tsx)?"([^>]*)>([^<]*)<\/code>/g;
  let match;
  while ((match = enRegex.exec(enMdContent)) !== null) {
    const name = match[1].replace(/\.tsx$/, '');
    if (!/\bdebug\b/.test(match[2])) {
      titles.set(name, { titleEn: match[3].trim(), titleZh: '' });
    }
  }

  const zhRegex = /<code\s+src="\.\/demo\/([^"]+?)(?:\.tsx)?"\s*[^>]*>([^<]*)<\/code>/g;
  while ((match = zhRegex.exec(zhMdContent)) !== null) {
    const name = match[1].replace(/\.tsx$/, '');
    const existing = titles.get(name);
    if (existing) {
      existing.titleZh = match[2].trim();
    }
  }

  return titles;
}

/** Extract all demos for a component */
export function extractDemos(antdDir: string, dirName: string, majorVersion: string = 'v5'): DemoData[] {
  const demoDir = path.join(antdDir, 'components', dirName, 'demo');
  if (!fs.existsSync(demoDir)) return [];

  const enMdPath = path.join(antdDir, 'components', dirName, 'index.en-US.md');
  const zhMdPath = path.join(antdDir, 'components', dirName, 'index.zh-CN.md');
  const enMdContent = fs.existsSync(enMdPath) ? fs.readFileSync(enMdPath, 'utf-8') : '';
  const zhMdContent = fs.existsSync(zhMdPath) ? fs.readFileSync(zhMdPath, 'utf-8') : '';

  const demos: DemoData[] = [];

  const embedded = majorVersion === 'v3' || majorVersion === 'v4';
  const titles = extractDemoTitles(enMdContent, zhMdContent);
  const extension = embedded ? '.md' : '.tsx';

  for (const file of fs.readdirSync(demoDir)) {
    if (!file.endsWith(extension) || file.startsWith('_')) continue;
    const name = path.basename(file, extension);
    const titleInfo = titles.get(name);
    if (!embedded && !titleInfo) continue;

    const mdFile = path.join(demoDir, `${name}.md`);
    const parsed = parseDemoMd(fs.existsSync(mdFile) ? fs.readFileSync(mdFile, 'utf-8') : '');
    const code = embedded ? parsed.code : fs.readFileSync(path.join(demoDir, file), 'utf-8');
    if (parsed.debug || !code) continue;

    demos.push({
      name,
      title: titleInfo?.titleEn || parsed.title || name,
      titleZh: titleInfo?.titleZh || parsed.titleZh,
      description: parsed.description,
      descriptionZh: parsed.descriptionZh,
      code,
    });
  }

  return demos;
}
