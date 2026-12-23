import fs from 'node:fs';
import path from 'node:path';
import { parseFrontMatter } from '../utils/frontMatter.js';
import { parsePropsFromDoc, type PropsExtractResult } from '../../src/data/props.js';

export { parseTableRow, parseApiSections, mergeProps, type PropsExtractResult } from '../../src/data/props.js';

function isSharedPropsEmbed(src: string): boolean {
  return /^sharedProps(?:\.[^.]+)*\.md$/i.test(path.basename(src));
}

/** Read markdown and recursively expand local dumi <embed src="..."> references. */
function readMarkdownWithEmbeds(
  filePath: string,
  rootDir: string,
  stack = new Set<string>(),
): string {
  let resolvedPath: string;
  let resolvedRoot: string;
  try {
    resolvedPath = fs.realpathSync(filePath);
    resolvedRoot = fs.realpathSync(rootDir);
  } catch {
    return '';
  }
  const relativePath = path.relative(resolvedRoot, resolvedPath);

  if (
    relativePath === '..' ||
    relativePath.startsWith(`..${path.sep}`) ||
    path.isAbsolute(relativePath) ||
    stack.has(resolvedPath) ||
    !fs.statSync(resolvedPath).isFile()
  ) {
    return '';
  }

  const nextStack = new Set(stack);
  nextStack.add(resolvedPath);
  const content = parseFrontMatter(fs.readFileSync(resolvedPath, 'utf-8')).content;
  const embedRegex = /<embed\b[^>]*\bsrc=(["'])([^"']+)\1[^>]*>(?:\s*<\/embed>)?/gi;

  return content.replace(embedRegex, (match, _quote: string, src: string) => {
    const embedded = readMarkdownWithEmbeds(
      path.resolve(path.dirname(resolvedPath), src),
      resolvedRoot,
      nextStack,
    );
    if (!embedded) return match;
    return isSharedPropsEmbed(src) ? `\n### Common API\n\n${embedded}\n` : embedded;
  });
}

/**
 * Extract props for a component from its markdown docs.
 * Separates main props from sub-component / sub-type sections.
 */
export function extractProps(antdDir: string, dirName: string, componentName: string): PropsExtractResult {
  const enPath = path.join(antdDir, 'components', dirName, 'index.en-US.md');
  const zhPath = path.join(antdDir, 'components', dirName, 'index.zh-CN.md');

  return parsePropsFromDoc({
    name: componentName,
    doc: readMarkdownWithEmbeds(enPath, antdDir),
    docZh: readMarkdownWithEmbeds(zhPath, antdDir),
  }) ?? { props: [], subComponentProps: {} };
}
