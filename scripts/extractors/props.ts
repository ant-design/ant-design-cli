import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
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

/** Check named properties on public interfaces without resolving antd's dependencies. */
export function publicProps(folder: string, marker: string) {
  const props = new Map<string, { type?: string; deprecated: boolean }>();
  for (const file of fs.readdirSync(folder).filter(f => /\.tsx?$/.test(f))) {
    const text = fs.readFileSync(path.join(folder, file), 'utf8');
    if (!text.includes(marker)) continue;
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    for (const node of source.statements) {
      if (!ts.isInterfaceDeclaration(node) || !node.modifiers?.some(m => m.kind === ts.SyntaxKind.ExportKeyword)) continue;
      for (const member of node.members) {
        if (!ts.isPropertySignature(member)) continue;
        props.set(`${node.name.text}.${member.name.getText(source)}`, {
          type: member.type?.getText(source),
          deprecated: !!ts.getJSDocDeprecatedTag(member),
        });
      }
    }
  }
  return props;
}

/**
 * Extract props for a component from its markdown docs.
 * Separates main props from sub-component / sub-type sections.
 */
export function extractProps(antdDir: string, dirName: string, componentName: string): PropsExtractResult {
  const enPath = path.join(antdDir, 'components', dirName, 'index.en-US.md');
  const zhPath = path.join(antdDir, 'components', dirName, 'index.zh-CN.md');

  const api = parsePropsFromDoc({
    name: componentName,
    doc: readMarkdownWithEmbeds(enPath, antdDir),
    docZh: readMarkdownWithEmbeds(zhPath, antdDir),
  }) ?? { props: [], subComponentProps: {} };

  // antd#59110. Prefer the official API table as soon as it includes this public prop.
  if (componentName === 'Slider' && !api.props.some(p => p.name === 'ariaDescribedByForHandle')) {
    const declared = publicProps(path.join(antdDir, 'components', dirName), 'ariaDescribedByForHandle');
    if (declared.get('SliderBaseProps.ariaDescribedByForHandle')?.type === "SliderProps['ariaDescribedByForHandle']") {
      api.props.push({
        name: 'ariaDescribedByForHandle', type: 'string | string[]', default: '-', since: '6.7.0',
        description: 'IDs of elements describing the slider handles',
        descriptionZh: '为滑块提供无障碍说明的元素 ID',
      });
    }
  }
  return api;
}
