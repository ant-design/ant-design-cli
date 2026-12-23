import type { ComponentData, PropData } from '../types.js';

/** Parse a markdown table row into cells, handling escaped pipes (`\|`) */
export function parseTableRow(row: string): string[] {
  const PIPE = '\x00PIPE\x00';
  return row
    .replace(/\\[ \t]*\|/g, PIPE)   // Legacy Tabs docs have whitespace between the backslash and pipe.
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) =>
      cell
        .trim()
        .replace(new RegExp(PIPE, 'g'), '|')
        // Clean up markdown escape remnants that are not meaningful in TypeScript type syntax
        .replace(/\\\[/g, '[')             // \[ → [
        .replace(/\\\]/g, ']')             // \] → ]
        .replace(/\\</g, '<')              // \< → <
        .replace(/\\>/g, '>')              // \> → >
        // Decode HTML entities that appear in older antd markdown docs
        .replace(/&lt;/g, '<')             // &lt; → <
        .replace(/&gt;/g, '>')             // &gt; → >
        .replace(/&amp;/g, '&')            // &amp; → &
    );
}

/** Detect if a prop name indicates deprecation (~~name~~) */
function parseDeprecation(name: string): { cleanName: string; deprecated: boolean | string } {
  const strikethrough = name.match(/^(~{1,2})(.+?)\1$/);
  if (strikethrough) {
    return { cleanName: strikethrough[2], deprecated: true };
  }
  return { cleanName: name, deprecated: false };
}

/** Parse all props from a single markdown table block */
function parseTable(tableText: string, lang: 'en' | 'zh'): PropData[] {
  const lines = tableText.trim().split('\n');
  if (lines.length < 3) return [];

  const headerRow = parseTableRow(lines[0]);
  const descIdx = lang === 'zh'
    ? headerRow.findIndex((h) => h === '说明' || h === '描述')
    : headerRow.findIndex((h) => h === 'Description');
  const typeIdx = headerRow.findIndex((h) => h === 'Type' || h === '类型');
  const defaultIdx = headerRow.findIndex(
    (h) => h === 'Default' || h === 'Default value' || h === '默认值',
  );
  const versionIdx = headerRow.findIndex((h) => h === 'Version' || h === '版本');
  // "Param" used in some components (e.g. Menu), "Props" (e.g. Drawer), "Argument" alongside the standard "Property"
  let nameIdx = headerRow.findIndex((h) =>
    h === 'Property' || h === '属性' ||
    h === 'Name' || h === '参数' ||
    h === 'Option' || h === '字段' ||
    h === 'Param' || h === 'Props' || h === 'Argument'
  );

  if (nameIdx === -1) {
    // Fallback: assume first column is the prop name so future antd headers don't silently produce empty props
    nameIdx = 0;
  }

  return parseTableRows(lines, lang, nameIdx, descIdx, typeIdx, defaultIdx, versionIdx);
}

/** Parse table rows given resolved column indices */
function parseTableRows(
  lines: string[],
  lang: 'en' | 'zh',
  nameIdx: number,
  descIdx: number,
  typeIdx: number,
  defaultIdx: number,
  versionIdx: number,
): PropData[] {
  const props: PropData[] = [];

  for (let i = 2; i < lines.length; i++) {
    const row = lines[i];
    if (!row.trim()) continue;
    const cells = parseTableRow(row);

    const rawName = cells[nameIdx] || '';
    // A standalone link to another props table documents inheritance.
    if (/^\[[^\]]+\]\([^)]+\)$/.test(rawName) && cells.every((value, i) => !value || i === nameIdx)) continue;
    const { cleanName, deprecated } = parseDeprecation(rawName);
    if (!cleanName) continue;

    const prop: PropData = {
      name: cleanName,
      type: cells[typeIdx] || '',
      default: cells[defaultIdx] || '-',
    };

    const desc = descIdx >= 0 ? cells[descIdx] : '';
    if (lang === 'zh') {
      prop.descriptionZh = desc;
    } else {
      prop.description = desc;
    }

    const version = versionIdx >= 0 ? cells[versionIdx] : '';
    if (version && !/^`?-`?$/.test(version)) {
      prop.since = version;
    }

    if (deprecated) {
      prop.deprecated = deprecated;
    }

    props.push(prop);
  }

  return props;
}

/**
 * Strip markdown / HTML noise from a heading label.
 * e.g. "Avatar.Group <Badge>4.5.0+</Badge>" → "Avatar.Group"
 *      "useConfig() <Badge>5.3.0+</Badge> {#useconfig}" → "useConfig()"
 *      "RequestOptions {#request-options}" → "RequestOptions"
 */
function cleanLabel(raw: string): string {
  return raw
    .replace(/<Badge\b[^>]*>[^<]*<\/Badge>/gi, '')   // strip <Badge>...</Badge>
    .replace(/\s*\(Added in [\d.]+\)$/i, '')
    .replace(/\{#[^}]+\}/g, '')               // strip {#anchor} fragments
    .trim();
}

/** Normalize localized labels used for shared component props. */
function normalizeSectionLabel(raw: string): string {
  const label = cleanLabel(raw);
  if (
    /^common\s+(api|props?|options?)$/i.test(label) ||
    /^(?:共同|通用)(?:的)?\s*(?:API|属性|选项)$/i.test(label)
  ) {
    return 'Common API';
  }
  return label;
}

/**
 * Determine whether a section heading represents the main component props.
 *
 * Handles naming conventions found across antd's markdown docs:
 *   - Exact: "Splitter" → main for Splitter
 *   - With suffix: "Select props", "Anchor Props", "Tree props" → main
 *   - Slash variants: "Radio/Radio.Button" → main for Radio
 *   - Singular/plural: "Mention" → main for Mentions
 *   - Prefix match with suffix: "Tree props" → main for TreeSelect
 */
function isMainSection(label: string, componentName: string): boolean {
  const lcLabel = label.toLowerCase();
  const lcName = componentName.toLowerCase();

  // Exact match
  if (lcLabel === lcName) return true;

  // Strip common suffixes to get the base topic word(s)
  const lcBase = lcLabel
    .replace(/\s+(props?|api|options?|config(?:uration)?|types?)$/, '')
    .trim();

  // Base exactly matches component name: "Select props" → "select" === "select"
  if (lcBase === lcName) return true;

  // Base is a prefix of component name (handles "Tree props" for "TreeSelect")
  // Require at least 4 chars to avoid spurious matches
  if (lcBase.length >= 4 && lcName.startsWith(lcBase)) return true;

  // Component name starts with the label: singular/plural "Mention" for "Mentions"
  if (lcName.startsWith(lcLabel) && lcLabel.length >= lcName.length - 2) return true;

  // Slash format: "Radio/Radio.Button" → first part is the component name
  return lcLabel.startsWith(lcName + '/');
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
function mergeSharedProps(componentProps: PropData[], sharedProps: PropData[]): PropData[] {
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

/** Extract all tables from a block of text and accumulate props */
function extractTablesFromBlock(block: string, lang: 'en' | 'zh'): PropData[] {
  const result: PropData[] = [];
  const tableRegex = /\|(.+)\|\n\|[\s:|-]+\|\n((?:\|.+\|\n?)*)/g;
  let m;
  while ((m = tableRegex.exec(block)) !== null) {
    result.push(...parseTable(m[0], lang));
  }
  return result;
}

/** Each API table belongs to its nearest heading, including nested sub-components. */
export function parseApiSections(content: string, lang: 'en' | 'zh', componentName?: string): Map<string, PropData[]> {
  const sections = new Map<string, PropData[]>();
  const start = content.search(/^## API\b/m);
  if (start === -1) return sections;

  const terminalRe = /^## (?:Design Token|FAQ|Note|Examples?|When To Use|Best Practices?|Semantic DOM)\b/i;
  let methodsDepth = 0;
  for (const block of content.slice(start).split(/^(?=#{2,6} )/m)) {
    if (terminalRe.test(block)) break;
    const heading = block.match(/^(#{2,6}) (.+)/);
    if (!heading) continue;

    const depth = heading[1].length;
    let label = normalizeSectionLabel(heading[2]);
    // Older docs list semantic slots in their own table under API.
    if (/^`styles` (?:and|和) `classNames` (?:attribute|属性)$/.test(label)) continue;
    if (depth <= methodsDepth) methodsDepth = 0;
    const owner = label.match(/^(?:(.+) )?(?:Methods|方法)$/i);
    if (owner && (!owner[1] || (componentName && isMainSection(owner[1], componentName)))) {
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

    const props = extractTablesFromBlock(block, lang);
    if (props.length) sections.set(label, [...(sections.get(label) || []), ...props]);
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
  const enSections = parseApiSections(doc, 'en', name);
  if (!enSections.size) return null;
  const zhSections = parseApiSections(docZh || '', 'zh', name);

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
