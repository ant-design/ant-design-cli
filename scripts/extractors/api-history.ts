import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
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
    const input = execFileSync('git', [
      'archive', `refs/tags/${tag}`, ':(glob)components/**/*.md', ':(exclude,glob)components/*/demo/**',
      ':(glob)components/*/*.ts*',
    ], { cwd: repo, maxBuffer: 16 * 1024 * 1024 });
    execFileSync('tar', ['-xf', '-', '-C', dir], { input });
    // QRCode changed directories in 5.7.1. Descriptions changed only its title in 3.26.4.
    const byTitle = new Map(extractComponents(dir).map(meta => [meta.name, meta.dirName]));
    const sources = new Map(Array.from(dirs, ([name, folder]) => [name, byTitle.get(name) ?? folder]));
    const apis = extractComponentApis(dir, sources);
    return new Map(Array.from(sources, ([name, source]) => {
      const { props, subComponentProps } = apis.get(name)!;
      const tables: Tables = { [name]: props, ...subComponentProps };
      // Restore later-documented deprecations only when this tag already declares them.
      let declarations: ReturnType<typeof publicProps> | undefined;
      for (const [owner, rows] of Object.entries(newer.get(name)!)) {
        for (const row of rows) {
          if (!row.deprecated || tables[owner]?.some(p => p.name === row.name)) continue;
          declarations ??= publicProps(join(dir, 'components', source), '@deprecated');
          if (declarations.get(`${owner.replaceAll('.', '')}Props.${row.name}`)?.deprecated) {
            (tables[owner] ??= []).push(row);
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
