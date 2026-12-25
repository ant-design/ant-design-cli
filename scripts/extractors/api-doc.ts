import type { Delete, Heading, Link, Paragraph, Table, TableCell, TableRow } from 'mdast';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import { unified } from 'unified';
import type { ComponentData, PropData } from '../../src/types.js';

const markdown = unified().use(remarkParse).use(remarkGfm);
const plainMarkdown = unified().use(remarkParse);

// Keep inline Markdown (links, code, etc.) exactly as the author wrote it.
function sourceOf(node: Heading | Paragraph | TableCell | Delete | Link, source: string): string {
  const { children } = node;
  if (!children.length) return '';
  return source.slice(children[0].position!.start.offset, children.at(-1)!.position!.end.offset).trim();
}

function cellText(cell: TableCell, source: string): string {
  return sourceOf(cell, source)
    .replace(/\\([|[\]<>])/g, '$1')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

// GFM splits even unescaped pipes inside code. Recheck only overlong rows without GFM.
function restoreCodeCells(row: TableRow, source: string): void {
  const start = row.position!.start.offset!;
  const [line] = plainMarkdown.parse(source.slice(start, row.position!.end.offset)).children;
  if (line?.type !== 'paragraph') return;
  const spans = line.children.filter(node => node.type === 'inlineCode');
  const cells = row.children;
  for (let i = cells.length - 1; i > 0; i--) {
    const pipe = cells[i].position!.start.offset! - start;
    if (spans.some(span => span.position!.start.offset! < pipe && pipe < span.position!.end.offset!)) {
      // sourceOf reads the original text between the first and last children.
      cells[i - 1].children.push(...cells[i].children);
      cells.splice(i, 1);
    }
  }
}

function readTable(
  table: Table,
  source: string,
  lang: 'en' | 'zh',
  label: string,
  sections: Map<string, PropData[]>,
): void {
  const [header, ...rows] = table.children;
  const columns = header.children.map(cell => {
    const first = cell.children[0];
    return sourceOf(first?.type === 'link' ? first : cell, source);
  });
  // A shape table lists alternatives for one argument, e.g. ListyScrollToConfig.
  if (columns[0] === 'Shape' || columns[0] === '形态') return;

  const nameIdx = Math.max(0, columns.findIndex(h =>
    ['Property', 'Name', 'Option', 'Param', 'Props', 'Argument', '属性', '名称', '参数', '字段'].includes(h),
  ));
  const descIdx = columns.findIndex(h => ['Description', '说明', '描述'].includes(h));
  const typeIdx = columns.findIndex(h => ['Type', 'type', '类型', 'Parameters'].includes(h));
  const defaultIdx = columns.findIndex(h => ['Default', 'Default value', '默认值'].includes(h));
  const versionIdx = columns.findIndex(h => h === 'Version' || h === '版本');
  const globalIdx = columns.findIndex(h => h === 'Global Config' || h === '全局配置');

  for (const row of rows) {
    if (row.children.length > columns.length) restoreCodeCells(row, source);
    const nameCell = row.children[nameIdx];
    if (!nameCell?.children.length) continue;
    const single = nameCell.children.length === 1 ? nameCell.children[0] : undefined;
    const cells = row.children.map(cell => cellText(cell, source));
    const name = single?.type === 'delete' || single?.type === 'link' ? sourceOf(single, source) : cells[nameIdx];
    // Inherited props may have an explanatory description but no field definition.
    if (single?.type === 'link' && row.children.every((cell, i) =>
      cell === nameCell || !cell.children.length || (i === descIdx && /^[A-Z]\w*Props$/.test(name))
    )) continue;

    const desc = cells[descIdx] || '';
    const globalOnly = globalIdx !== -1 && (
      cells[versionIdx] === '×' ||
      desc.startsWith('(Only supports global configuration)') ||
      desc.startsWith('（仅支持全局配置）')
    );
    const prop: PropData = {
      name,
      type: cells[typeIdx] || '',
      default: cells[defaultIdx] || '-',
    };
    if (lang === 'zh') prop.descriptionZh = desc;
    else prop.description = desc;

    const version = cells[globalOnly ? globalIdx : versionIdx];
    if (version && !/^`?[-×]`?$/.test(version)) prop.since = version;
    if (single?.type === 'delete') prop.deprecated = true;

    const key = globalOnly ? 'Global Config' : label;
    if (!sections.has(key)) sections.set(key, []);
    sections.get(key)!.push(prop);
  }
}

function normalizeSectionLabel(raw: string): string {
  const label = raw
    .replace(/<Badge\b[^>]*>[^<]*<\/Badge>/gi, '')
    .replace(/\{#[^}]+\}/g, '')
    .trim()
    .replace(/\s*\(Added in [\d.]+\)$/i, '')
    .replace(/\s+(?:\(\d+\.\d+\.\d+\+\)|`\d+\.\d+\.\d+\+`)$/, '');
  if (
    /^common\s+(api|props?|options?)$/i.test(label) ||
    /^(?:共同|通用)(?:的)?\s*(?:API|属性|选项)$/i.test(label)
  ) {
    return 'Common API';
  }
  return label;
}

function isMainSection(label: string, componentName: string): boolean {
  const base = label.toLowerCase().replace(/\s+(props?|api|options?|config(?:uration)?|types?)$/, '');
  const name = componentName.replace(/ \(Deprecated\)$/, '').toLowerCase();
  return base === name || base.startsWith(name + '/') ||
    (name === 'treeselect' && base === 'tree') ||
    (name === 'mentions' && base === 'mention');
}

/** Fill empty fields in a prop definition without replacing its existing values. */
function fillMissingPropFields(primary: PropData, fallback: PropData): PropData {
  const result = { ...primary };

  for (const key of Object.keys(fallback) as (keyof PropData)[]) {
    const currentValue = result[key];
    const fallbackValue = fallback[key];
    const currentIsEmpty =
      currentValue === undefined ||
      currentValue === '' ||
      (key === 'default' && typeof currentValue === 'string' && /^`?-`?$/.test(currentValue));
    const fallbackIsEmpty =
      fallbackValue === undefined ||
      fallbackValue === '' ||
      (key === 'default' && typeof fallbackValue === 'string' && /^`?-`?$/.test(fallbackValue));
    if (
      currentIsEmpty &&
      !fallbackIsEmpty
    ) {
      Object.assign(result, { [key]: fallbackValue });
    }
  }

  return result;
}

/** Add shared props without collapsing duplicate component-specific definitions. */
export function mergeSharedProps(componentProps: PropData[], sharedProps: PropData[]): PropData[] {
  const result = [...componentProps];
  const indexes = new Map<string, number[]>();

  for (const [index, prop] of result.entries()) {
    const propIndexes = indexes.get(prop.name) || [];
    propIndexes.push(index);
    indexes.set(prop.name, propIndexes);
  }

  for (const prop of sharedProps) {
    const existingIndexes = indexes.get(prop.name);
    if (!existingIndexes) {
      indexes.set(prop.name, [result.length]);
      result.push(prop);
    } else {
      for (const index of existingIndexes) {
        result[index] = fillMissingPropFields(result[index], prop);
      }
    }
  }

  return result;
}

function normalizeLegacyTables(content: string): string {
  // Some older Tabs docs have whitespace between the backslash and the pipe.
  const lines = content.replace(/\\[ \t]+\|/g, '\\|').split(/\r?\n/);
  for (const [i, line] of lines.entries()) {
    // GFM rejects older Menu, Tabs, Tree and Message tables with an extra delimiter cell.
    if (!line.startsWith('| --- |') || !lines[i - 1]?.startsWith('|')) continue;
    const columns = lines[i - 1].split('|').length - 2;
    const rule = '|' + ' --- |'.repeat(columns);
    if (line === rule + ' --- |') lines[i] = rule;
  }
  return lines.join('\n');
}

/** Each API table belongs to the nearest heading, including nested sub-components. */
export function parseApiSections(
  content: string,
  lang: 'en' | 'zh',
  componentName?: string,
  anchors?: Map<string, string>,
): Map<string, PropData[]> {
  const sections = new Map<string, PropData[]>();
  const source = normalizeLegacyTables(content);
  const { children } = markdown.parse(source);
  let inApi = false;
  let label = '';
  let methodsDepth = 0;
  let semanticDepth = 0;
  for (const [index, node] of children.entries()) {
    if (node.type === 'table' && label) {
      // Older Cascader docs introduce showSearch options with a paragraph instead of a heading.
      const previous = children[index - 1];
      const intro = componentName === 'Cascader' && label === '__main__' && previous?.type === 'paragraph'
        ? sourceOf(previous, source) : '';
      const nested = intro === 'Fields in `showSearch`:' || intro === '`showSearch` 为对象时，其中的字段：';
      readTable(node, source, lang, nested ? 'showSearch' : label, sections);
    }
    if (node.type !== 'heading') continue;

    const raw = sourceOf(node, source);
    const { depth } = node;
    if (!inApi) {
      if (depth !== 2 || !/^API\b/.test(raw)) continue;
      inApi = true;
    } else if (depth === 2 && /^(?:Design Token|FAQ|Note|Examples?|When To Use|Best Practices?|Semantic DOM)\b/i.test(raw)) {
      break;
    }

    if (semanticDepth && depth > semanticDepth) continue;
    label = normalizeSectionLabel(raw);
    semanticDepth = label === 'Semantic DOM' ? depth : 0;
    if (depth <= methodsDepth) methodsDepth = 0;
    const owner = label.match(/^(?:(.+) )?(?:Methods|方法)$/i);
    if (semanticDepth || /^`styles` (?:and|和) `classNames` (?:attribute|属性)$/.test(label)) {
      // Older docs list semantic slots in their own table under API.
      label = '';
    } else if (owner && (!owner[1] || (componentName && isMainSection(owner[1], componentName)))) {
      methodsDepth = depth;
      label = 'Methods';
    } else if (componentName && isMainSection(label, componentName)) {
      // Checkbox and Radio repeat the component name under a Methods heading.
      label = methodsDepth ? 'Methods' : '__main__';
    } else if (label === 'API') {
      label = '__main__';
    } else if (componentName && (label === componentName + ' Group' || label === componentName + 'Group')) {
      label = componentName + '.Group';
    }

    // Dumi anchors pair translated titles, e.g. "通用图标 {#common-icon}" and "Common Icon".
    const anchor = raw.match(/\{#([^}]+)\}/)?.[1];
    if (lang === 'en') anchors?.set(anchor || label.toLowerCase().replace(/\s+/g, '-'), label);
    else if (anchor) label = anchors?.get(anchor) ?? label;
  }
  return sections;
}

/** Merge English and Chinese props into bilingual PropData[] */
export function mergeProps(enProps: PropData[], zhProps: PropData[]): PropData[] {
  const zhMap = new Map<string, PropData[]>();
  for (const prop of zhProps) {
    const matches = zhMap.get(prop.name) || [];
    matches.push(prop);
    zhMap.set(prop.name, matches);
  }

  return enProps.map((enProp) => {
    const zhProp = zhMap.get(enProp.name)?.shift();
    return {
      ...enProp,
      descriptionZh: zhProp?.descriptionZh || zhProp?.description || '',
    };
  });
}

export interface PropsExtractResult {
  /** Main component props */
  props: PropData[];
  /** Sub-component / sub-type props keyed by qualified name e.g. "Splitter.Panel" */
  subComponentProps: Record<string, PropData[]>;
}

/** Parse expanded source docs or a historical snapshot's bundled markdown. */
export function parsePropsFromDoc({ name, doc, docZh }: Pick<ComponentData, 'name' | 'doc' | 'docZh'>): PropsExtractResult | null {
  if (!doc) return null;
  const anchors = new Map<string, string>();
  const enSections = parseApiSections(doc, 'en', name, anchors);
  if (!enSections.size) return null;
  const zhSections = parseApiSections(docZh || '', 'zh', name, anchors);

  const result: PropsExtractResult = { props: [], subComponentProps: {} };
  const commonProps: PropData[] = [];

  for (const [label, enProps] of enSections) {
    const merged = mergeProps(enProps, zhSections.get(label) || []);
    if (label === 'Common API') {
      commonProps.push(...merged);
    } else if (label === '__main__') {
      result.props.push(...merged);
    } else {
      const fullName = label.includes('.') ? label : `${name}.${label}`;
      result.subComponentProps[fullName] = [...(result.subComponentProps[fullName] || []), ...merged];
    }
  }

  result.props = mergeSharedProps(result.props, commonProps);
  return result;
}
