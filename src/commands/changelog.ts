import type { Command } from 'commander';
import semver from 'semver';
import type { GlobalOptions, ComponentData, PropData, ChangelogEntry, CLIError } from '../types.js';
import { localize } from '../types.js';
import { loadMetadataForVersion, findComponent, getAllComponentNames, apiTables } from '../data/loader.js';
import { detectVersion, compare, valid } from '../data/version.js';
import { output, formatTable } from '../output/formatter.js';
import { createError, printError, fuzzyMatch, ErrorCodes } from '../output/error.js';

// ── Changelog logic ──

function parseVersionRange(version: string): { from: string; to: string } | { exact: string } {
  if (version.includes('..')) {
    const [from, to] = version.split('..');
    return { from, to };
  }
  return { exact: version };
}

function filterEntries(changelog: ChangelogEntry[], versionArg?: string): ChangelogEntry[] {
  if (!versionArg) return changelog.slice(0, 5);

  const parsed = parseVersionRange(versionArg);
  if ('exact' in parsed) {
    const version = semver.valid(parsed.exact);
    return changelog.filter((e) => e.version === version);
  }
  return changelog.filter(
    (e) => (compare(e.version, parsed.from) ?? -1) >= 0 && (compare(e.version, parsed.to) ?? 1) <= 0,
  );
}

const LABELS: Record<ChangelogEntry['changes'][number]['type'], [string, string]> = {
  feature: ['feature', '新增'],
  fix: ['fix', '修复'],
  style: ['style', '样式'],
  performance: ['performance', '性能优化'],
  deprecation: ['deprecation', '弃用'],
  breaking: ['BREAKING', '破坏性变更'],
  other: ['other', '其他'],
};

// ── API diff logic ──

export interface PropDiff {
  name: string;
  type?: string;
  change?: string;
}

export interface ComponentDiff {
  component: string;
  added: PropDiff[];
  removed: PropDiff[];
  changed: PropDiff[];
}

export interface ChangelogResult {
  entries: ChangelogEntry[];
  versionArg?: string;
}

export interface DiffResult {
  from: string;
  to: string;
  diffs: ComponentDiff[];
  component?: string;
}

export function diffProps(
  oldProps: PropData[],
  newProps: PropData[],
): { added: PropDiff[]; removed: PropDiff[]; changed: PropDiff[] } {
  const oldMap = new Map(oldProps.map((p) => [p.name, p]));
  const newMap = new Map(newProps.map((p) => [p.name, p]));

  const added: PropDiff[] = [];
  const removed: PropDiff[] = [];
  const changed: PropDiff[] = [];

  for (const [name, prop] of newMap) {
    if (!oldMap.has(name)) {
      added.push({ name, type: prop.type });
    } else {
      const oldProp = oldMap.get(name)!;
      if (oldProp.type !== prop.type) {
        changed.push({ name, change: `${oldProp.type} → ${prop.type}` });
      }
    }
  }

  for (const [name, prop] of oldMap) {
    if (!newMap.has(name)) {
      removed.push({ name, type: prop.type });
    }
  }

  return { added, removed, changed };
}

/**
 * Core function: query changelog entries.
 * Returns changelog data or CLIError. Never writes to stdout.
 */
export function queryChangelog(opts: {
  snapshotVersion?: string;
  defaultVersion?: string;
  entryFilter?: string;
  lang?: string;
}): ChangelogResult | CLIError {
  const end = opts.entryFilter?.split('..').at(-1);
  const version = opts.snapshotVersion ?? (end && valid(end) ? end : opts.defaultVersion) ?? detectVersion().version;
  // Each major's latest changelog includes corrections and translations for older releases.
  const store = loadMetadataForVersion(version.split('.')[0]);
  const changelog = (store.changelog ?? []).filter(entry => compare(entry.version, version) !== 1);

  if (changelog.length === 0) {
    return createError(
      ErrorCodes.VERSION_NOT_FOUND,
      'No changelog data available',
    );
  }

  const entries = filterEntries(changelog, opts.entryFilter);
  if (entries.length === 0) {
    return createError(
      ErrorCodes.VERSION_NOT_FOUND,
      `No changelog entries found for "${opts.entryFilter}"`,
      `Available versions: ${changelog.map((e) => e.version).join(', ')}`,
    );
  }

  return {
    entries: entries.map(entry => ({
      ...entry,
      changes: entry.changes.map(({ descriptionZh, ...change }) => ({
        ...change,
        description: localize(change.description, descriptionZh, opts.lang ?? 'en'),
      })),
    })),
    versionArg: opts.entryFilter,
  };
}

function apiProps(component: ComponentData | undefined, version: string): PropData[] {
  if (!component) return [];
  return apiTables(component, version).flatMap(([owner, props]) =>
    owner === component.name ? props : props.map(prop => ({ ...prop, name: `${owner}.${prop.name}` })),
  );
}

/**
 * Core function: diff API between two versions.
 * Returns diff data or CLIError. Never writes to stdout.
 */
export function diffChangelog(opts: {
  v1: string;
  v2: string;
  component?: string;
}): DiffResult | CLIError {
  // Validate version order
  if ((compare(opts.v1, opts.v2) ?? 0) > 0) {
    return createError(
      ErrorCodes.INVALID_ARGUMENT,
      `Version order is invalid: "${opts.v1}" is newer than "${opts.v2}"`,
      `Swap the versions: v1=${opts.v2}, v2=${opts.v1}`,
    );
  }

  const store1 = loadMetadataForVersion(opts.v1);
  const store2 = loadMetadataForVersion(opts.v2);

  for (const [store, version] of [[store1, opts.v1], [store2, opts.v2]] as const) {
    const tag = semver.valid(version);
    if (!tag || !store.components.length || (tag !== store.version && !store.apiVersions?.includes(tag))) {
      return createError(ErrorCodes.VERSION_NOT_FOUND, `No data available for version ${version}`);
    }
  }

  const componentsToCompare: string[] = opts.component
    ? [opts.component]
    : [...new Set([...getAllComponentNames(store1), ...getAllComponentNames(store2)])];

  if (opts.component) {
    const c1 = findComponent(store1, opts.component);
    const c2 = findComponent(store2, opts.component);
    if (!c1 && !c2) {
      const allNames = [...new Set([...getAllComponentNames(store1), ...getAllComponentNames(store2)])];
      const suggestion = fuzzyMatch(opts.component, allNames);
      return createError(
        ErrorCodes.COMPONENT_NOT_FOUND,
        `Component '${opts.component}' not found in either version`,
        suggestion ? `Did you mean '${suggestion}'?` : undefined,
      );
    }
  }

  const diffs: ComponentDiff[] = [];
  for (const name of componentsToCompare) {
    const c1 = findComponent(store1, name);
    const c2 = findComponent(store2, name);

    const { added, removed, changed } = diffProps(apiProps(c1, opts.v1), apiProps(c2, opts.v2));
    if (!c1 || !c2 || added.length || removed.length || changed.length) {
      diffs.push({ component: name, added, removed, changed });
    }
  }

  return { from: opts.v1, to: opts.v2, diffs, component: opts.component };
}

// ── Printing helpers (CLI only) ──

function printChangelogEntries(entries: ChangelogEntry[], format: string, versionArg?: string, lang: string = 'en'): void {
  if (format === 'json') {
    output(versionArg ? entries : { latest: entries }, 'json');
    return;
  }

  if (format === 'markdown') {
    for (const entry of entries) {
      console.log(`### ${entry.version} (${entry.date})`);
      console.log('');
      for (const change of entry.changes) {
        const label = localize(...LABELS[change.type], lang);
        console.log(`- [**${label}**] **${change.component}** ${change.description}`);
      }
      console.log('');
    }
    return;
  }

  for (const entry of entries) {
    console.log(`## ${entry.version} (${entry.date})`);
    console.log('');
    for (const change of entry.changes) {
      const emoji = change.description.match(/^(?:\p{Extended_Pictographic}\uFE0F?|\p{Regional_Indicator}{2})+/u)?.[0];
      console.log(`  ${emoji || '•'} ${change.component} ${change.description.slice(emoji?.length).trimStart()}`);
    }
    console.log('');
  }
}

function printApiDiff(result: DiffResult, format: string, lang: string = 'en'): void {
  if (format === 'json') {
    const jsonResult = result.component && result.diffs.length > 0
      ? { from: result.from, to: result.to, ...result.diffs[0] }
      : { from: result.from, to: result.to, diffs: result.diffs };
    output(jsonResult, 'json');
    return;
  }

  if (result.diffs.length === 0) {
    console.log(localize(
      `No API differences found between ${result.from} and ${result.to}.`,
      `${result.from} 和 ${result.to} 之间没有 API 差异。`,
      lang,
    ));
    return;
  }

  if (format === 'markdown') {
    console.log(`## ${localize('API Diff', 'API 差异', lang)}: ${result.from} → ${result.to}`);
    console.log('');
    for (const diff of result.diffs) {
      console.log(`### ${diff.component}`);
      console.log('');
      if (diff.added.length > 0) {
        console.log(`**${localize('Added', '新增', lang)}:**`);
        console.log('');
        console.log(formatTable([localize('Prop', '属性', lang), localize('Type', '类型', lang)], diff.added.map(p => [p.name || '', p.type || '-']), 'markdown'));
        console.log('');
      }
      if (diff.removed.length > 0) {
        console.log(`**${localize('Removed', '移除', lang)}:**`);
        console.log('');
        console.log(formatTable([localize('Prop', '属性', lang), localize('Type', '类型', lang)], diff.removed.map(p => [p.name || '', p.type || '-']), 'markdown'));
        console.log('');
      }
      if (diff.changed.length > 0) {
        console.log(`**${localize('Changed', '变更', lang)}:**`);
        console.log('');
        console.log(formatTable([localize('Prop', '属性', lang), localize('Change', '变更', lang)], diff.changed.map(p => [p.name || '', p.change || '-']), 'markdown'));
        console.log('');
      }
    }
    return;
  }

  console.log(localize(
    `API Diff: ${result.from} → ${result.to}`,
    `API 差异：${result.from} → ${result.to}`,
    lang,
  ));
  console.log('');
  for (const diff of result.diffs) {
    console.log(`  ${diff.component}:`);
    for (const p of diff.added) console.log(`    + ${p.name}: ${p.type || '-'}`);
    for (const p of diff.removed) console.log(`    - ${p.name}: ${p.type || '-'}`);
    for (const p of diff.changed) console.log(`    ~ ${p.name}: ${p.change}`);
    console.log('');
  }
}

// ── Command registration ──

export function registerChangelogCommand(program: Command): void {
  program
    .command('changelog [v1] [v2] [component]')
    .description('Query changelog or compare API differences between versions')
    .action((v1?: string, v2?: string, component?: string) => {
      const opts = program.opts<GlobalOptions>();

      const isChangelogMode = !v2 || (v1 && v1.includes('..'));

      if (isChangelogMode) {
        const result = queryChangelog({
          snapshotVersion: opts.version ? detectVersion(opts.version).version : undefined,
          entryFilter: v1,
          lang: opts.lang,
        });

        if ('error' in result) {
          printError(result, opts.format);
          process.exitCode = 1;
          return;
        }

        printChangelogEntries(result.entries, opts.format, result.versionArg, opts.lang);
      } else {
        const result = diffChangelog({ v1: v1!, v2: v2!, component });

        if ('error' in result) {
          printError(result, opts.format);
          process.exitCode = 1;
          return;
        }

        printApiDiff(result, opts.format, opts.lang);
      }
    });
}
