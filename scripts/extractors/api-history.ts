import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import semver from 'semver';
import type { ComponentData, PropData } from '../../src/types.js';
import { extractComponents } from './components.js';
import { extractComponentApis, publicProps } from './props.js';

type Tables = Record<string, PropData[]>;

// Match the loader's first-row-wins rule, including duplicate Markdown rows.
function byName(rows: PropData[] = []) {
  return new Map(rows.slice().reverse().map(row => [row.name, row]));
}

/** Restore old rows, or drop properties that did not exist in the earlier tag. */
function previousRows(older: Tables, newer: Tables) {
  const changes: Record<string, (PropData | string)[]> = {};
  for (const owner of new Set([...Object.keys(older), ...Object.keys(newer)])) {
    const before = byName(older[owner]);
    const after = byName(newer[owner]);
    for (const name of new Set([...before.keys(), ...after.keys()])) {
      if (!isDeepStrictEqual(before.get(name), after.get(name))) {
        (changes[owner] ??= []).push(before.get(name) ?? name);
      }
    }
  }
  return changes;
}

/** Read just the API sources from each historical tag. */
function readPatch(repo: string, tag: string, dirs: Map<string, string>, newer: Map<string, Tables>) {
  const dir = mkdtempSync(join(tmpdir(), 'antd-patch-'));
  try {
    const series = tag.slice(0, tag.lastIndexOf('.') + 1);
    const picker = 'components/date-picker/generatePicker/generateSinglePicker.tsx';
    const input = execFileSync('git', [
      'archive', `refs/tags/${tag}`, ':(glob)components/**/*.md', ':(exclude,glob)components/*/demo/**',
      ':(glob)components/*/*.ts*', ...(series === '6.3.' ? [picker] : []),
    ], { cwd: repo, maxBuffer: 16 * 1024 * 1024 });
    execFileSync('tar', ['-xf', '-', '-C', dir], { input });
    // QRCode changed directories in 5.7.1. Descriptions changed only its title in 3.26.4.
    const byTitle = new Map(extractComponents(dir).map(meta => [meta.name, meta.dirName]));
    const sources = new Map(Array.from(dirs, ([name, folder]) => [name, byTitle.get(name) ?? folder]));
    const apis = extractComponentApis(dir, sources);
    // 6.3.6 documented legacy props already flagged by the picker and drawer at runtime.
    const pickerWarnings = series === '6.3.' && sources.has('DatePicker')
      ? readFileSync(join(dir, picker), 'utf8').match(/const deprecatedProps = \{([^}]+)\}/)?.[1] : undefined;
    return new Map(Array.from(sources, ([name, source]) => {
      const { props, subComponentProps } = apis.get(name)!;
      const tables: Tables = { [name]: props, ...subComponentProps };
      let declarations: ReturnType<typeof publicProps> | undefined;
      for (const [owner, rows] of Object.entries(newer.get(name)!)) {
        // 4.7.0 had merge markers in both Form.Item tables. TabItem was Chinese-only until 4.23.5.
        const incompleteTable = (tag === '4.7.0' && owner === 'Form.Item')
          || (series === '4.23.' && owner === 'Tabs.TabItem' && !tables[owner]);
        for (const row of rows) {
          const current = tables[owner]?.find(p => p.name === row.name);
          // 6.2.1 corrected the documented size values after the switch to SizeType in 6.2.0.
          if (tag === '6.2.0' && owner === 'Pagination' && row.name === 'size' && current
            && publicProps(join(dir, 'components', source), 'size?').get('PaginationProps.size')?.type === 'SizeType') {
            current.type = row.type;
            current.default = row.default;
          }
          // A later patch can document an earlier addition in the same minor.
          const documentedLater = row.since?.startsWith(series) && semver.valid(row.since) && semver.lte(row.since, tag);
          if (!current && (documentedLater || incompleteTable)) {
            (tables[owner] ??= []).push(row);
            continue;
          }
          if (!row.deprecated || current?.deprecated || (current && owner !== 'Drawer')) continue;
          declarations ??= publicProps(join(dir, 'components', source), 'deprecated');
          const key = `${owner.replaceAll('.', '')}Props.${row.name}`;
          // Drawer inherits panel styles. TimePicker warned about addon before its JSDoc did.
          if (declarations.get(key)?.deprecated
            || (owner === 'Drawer' && declarations.get(`DrawerPanelProps.${row.name}`)?.deprecated)
            || (owner === 'Select' && declarations.get(`InternalSelectProps.${row.name}`)?.deprecated)
            || (owner === 'Slider' && declarations.get(`SliderSingleProps.${row.name}`)?.deprecated)
            || (owner === 'DatePicker' && pickerWarnings?.includes(` ${row.name}:`))
            || (series === '6.3.' && key === 'DrawerProps.destroyInactivePanel'
              && readFileSync(join(dir, 'components', source, 'Drawer.tsx'), 'utf8').includes("['destroyInactivePanel', 'destroyOnHidden']"))
            || (key === 'TimePickerProps.addon' && series === '6.3.' && declarations.get(key)?.type === '() => React.ReactNode')) {
            if (current) current.deprecated = true;
            else (tables[owner] ??= []).push(row);
          }
        }
      }
      return [name, tables];
    }));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export function addApiHistory(
  repo: string,
  components: ComponentData[],
  dirs: Map<string, string>,
  olderTags: string[],
) {
  const newer = new Map(components.map(c => [c.name, { [c.name]: c.props, ...c.subComponentProps }]));
  for (const tag of olderTags) {
    const older = readPatch(repo, tag, dirs, newer);
    for (const component of components) {
      const { name } = component;
      const tables = older.get(name)!;
      const changes = previousRows(tables, newer.get(name)!);
      if (Object.keys(changes).length) (component.apiHistory ??= {})[tag] = changes;
      newer.set(name, tables);
    }
  }
}
