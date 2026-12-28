import fs from 'node:fs';
import path from 'node:path';
import * as ts from 'typescript/ast';
import { API } from 'typescript/sync';
import { parseFrontMatter } from '../utils/frontMatter.js';
import { mergeProps, mergeSharedProps, parseApiSections, parsePropsFromDoc, type PropsExtractResult } from './api-doc.js';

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
  using api = new API();
  const props = new Map<string, { type?: string; deprecated: boolean; note?: string }>();
  for (const file of fs.readdirSync(folder).filter(f => /\.tsx?$/.test(f))) {
    const text = fs.readFileSync(path.join(folder, file), 'utf8');
    if (!text.includes(marker)) continue;
    using parsed = api.createSourceFile(file, text);
    const source = parsed.sourceFile;
    for (const node of source.statements) {
      if (!ts.isInterfaceDeclaration(node) || !node.modifiers?.some(m => m.kind === ts.SyntaxKind.ExportKeyword)) continue;
      for (const member of node.members) {
        if (!ts.isPropertySignatureDeclaration(member)) continue;
        const deprecated = ts.getJSDocTags(member).find(ts.isJSDocDeprecatedTag);
        props.set(`${node.name.text}.${member.name.getText(source)}`, {
          type: member.type?.getText(source),
          deprecated: !!deprecated,
          note: ts.getTextOfJSDocComment(deprecated?.comment),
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

  const doc = readMarkdownWithEmbeds(enPath, antdDir);
  const api = parsePropsFromDoc({
    name: componentName,
    doc,
    docZh: readMarkdownWithEmbeds(zhPath, antdDir),
  }) ?? { props: [], subComponentProps: {} };

  // Before dumi embeds, these docs linked to Tooltip's Common API table.
  if (['Popover', 'Popconfirm'].includes(componentName) && /\/components\/tooltip\/#api\)/i.test(doc)) {
    const shared = (lang: 'en' | 'zh') => {
      const file = lang === 'en' ? 'index.en-US.md' : 'index.zh-CN.md';
      const source = readMarkdownWithEmbeds(path.join(antdDir, 'components', 'tooltip', file), antdDir);
      return parseApiSections(source, lang, 'Tooltip').get('Common API') ?? [];
    };
    api.props = mergeSharedProps(api.props, mergeProps(shared('en'), shared('zh')));
  }

  // Popconfirm overrides the trigger default in Tooltip's shared table.
  if (componentName === 'Popconfirm') {
    const trigger = api.props.find(p => p.name === 'trigger');
    if (trigger?.default === '`hover`') trigger.default = '`click`';
  }

  if (componentName === 'DatePicker') {
    // The docs mark dateRender with a version bound instead of strikethrough.
    for (const props of [api.props, api.subComponentProps['DatePicker.RangePicker'] ?? []]) {
      const dateRender = props.find(p => p.name === 'dateRender');
      const since = props.find(p => p.name === 'cellRender')?.since;
      if (since && dateRender?.since === `< ${since}`) dateRender.deprecated = since;
    }

    // The week table added showWeek in 5.21.6 and dates it back to 5.14.0.
    const week = Object.entries(api.subComponentProps).find(([owner]) => owner.endsWith('[picker=week]'))?.[1];
    const showWeek = api.props.find(p => p.name === 'showWeek');
    if (week && showWeek?.since === '5.14.0' && !week.some(p => p.name === 'showWeek')) {
      week.push({ ...showWeek, default: 'true' });
    }
  }

  // In 5.21.3 the docs dropped three callbacks that still share dateFullCellRender's signature.
  if (componentName === 'Calendar') {
    const callbacks = publicProps(path.dirname(enPath), 'CellRender');
    const full = api.props.find(p => p.name === 'dateFullCellRender');
    for (const name of ['dateFullCellRender', 'dateCellRender', 'monthFullCellRender', 'monthCellRender']) {
      const field = callbacks.get(`CalendarProps.${name}`);
      if (!field?.deprecated) continue;
      const prop = api.props.find(p => p.name === name);
      if (prop) prop.deprecated = true;
      else if (full && field.type && field.type === callbacks.get('CalendarProps.dateFullCellRender')?.type) {
        api.props.push({ name, type: full.type, default: full.default, description: field.note, deprecated: true });
      }
    }
  }

  // In 5.5.0 both languages put the object half of the union in the default column.
  if (componentName === 'ColorPicker') {
    const arrow = api.props.find(p => p.name === 'arrow' && p.default === '`{ pointAtCenter: boolean }`');
    if (arrow) {
      const declaration = publicProps(path.dirname(enPath), 'arrow?').get('ColorPickerProps.arrow');
      if (declaration?.type === 'boolean | { pointAtCenter: boolean }') {
        arrow.type = '`' + declaration.type + '`';
        arrow.default = '`true`';
      }
    }
  }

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

// Before 6.4 these icons were documented only in ConfigProvider's Component Config table.
const legacyGlobalIcons = [
  ['Alert', 'closeIcon', '5.14.0', 'Custom close icon', '自定义关闭图标'],
  ['Alert', 'errorIcon', '6.2.0', 'Custom error icon', '自定义错误图标'],
  ['Alert', 'infoIcon', '6.2.0', 'Custom info icon', '自定义信息图标'],
  ['Alert', 'successIcon', '6.2.0', 'Custom success icon', '自定义成功图标'],
  ['Alert', 'warningIcon', '6.2.0', 'Custom warning icon', '自定义警告图标'],
  ['Button', 'loadingIcon', '6.3.0', 'Set the loading icon of button', '设置按钮的加载图标'],
];

export function extractComponentApis(antdDir: string, dirs: Map<string, string>) {
  const apis = new Map(Array.from(dirs, ([name, dir]) => [name, extractProps(antdDir, dir, name)]));
  // Shared props shipped in 5.23.0 but only appeared in the common table in 5.28.1.
  const tooltip = apis.get('Tooltip');
  if (tooltip && !tooltip.props.some(p => p.name === 'classNames')) {
    const declarations = publicProps(path.join(antdDir, 'components', dirs.get('Tooltip')!), 'classNames?');
    for (const [name, type, field] of [['classNames', 'string', 'class'], ['styles', 'CSSProperties', 'style']]) {
      if (!declarations.has(`AbstractTooltipProps.${name}`)) continue;
      for (const component of ['Tooltip', 'Popover', 'Popconfirm']) {
        const api = apis.get(component);
        if (api && !api.props.some(p => p.name === name)) {
          api.props.push({
            name, type: `[Record<SemanticDOM, ${type}>](#semantic-dom)`, since: '5.23.0', default: '-',
            description: `Semantic DOM ${field}`, descriptionZh: `语义化结构 ${field}`,
          });
        }
      }
    }
  }
  const config = apis.get('ConfigProvider')?.subComponentProps['ConfigProvider.Component Config'];
  if (!config) return apis;

  // The 6.0–6.4.3 Chinese table copied Input's description into the inputNumber row.
  const inputNumber = config.find(row => row.name === 'inputNumber');
  if (inputNumber?.descriptionZh === '设置 Input 组件的通用属性' && inputNumber.description?.includes('InputNumber')) {
    inputNumber.descriptionZh = inputNumber.descriptionZh.replace('Input', 'InputNumber');
  }

  for (const [component, name, since, description, descriptionZh] of legacyGlobalIcons) {
    const tables = apis.get(component)?.subComponentProps;
    if (!tables) continue;
    const owner = `${component}.Global Config`;
    const documented = tables[owner]?.find(prop => prop.name === name);
    if (documented) {
      // 6.4.0–6.4.3 misdated Alert.closeIcon. 6.4.4 restored the original 5.14.0 date.
      if (name === 'closeIcon' && documented.since === '6.3.0') documented.since = since;
      continue;
    }
    const row = config.find(prop => prop.name === component.toLowerCase());
    if (!row?.type.includes(` ${name}?: React.ReactNode`) && !row?.type.includes(` ${name}?: ReactNode`)) continue;
    (tables[owner] ??= []).push({ name, type: 'ReactNode', default: '-', description, since, descriptionZh });
  }
  return apis;
}
