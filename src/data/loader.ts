import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { getDataPath, getVersionIndex, latestTag, readDataFile } from './files.js';
import type { MetadataStore, ComponentData, PropData, CLIError } from '../types.js';
import { createError, fuzzyMatch, ErrorCodes } from '../output/error.js';
import { compare, valid } from './version.js';

const pendingWarnings = new Set<string>();
let versionFallbackWarningEnabled = false;

/** Toggle stderr warnings when a requested version resolves to a different bundled snapshot. */
export function enableVersionFallbackWarning(enabled: boolean): void {
  versionFallbackWarningEnabled = enabled;
  pendingWarnings.clear();
}

export function flushVersionFallbackWarnings(success = true): void {
  if (success) {
    for (const message of pendingWarnings) process.stderr.write(colorizeStderrWarning(message));
  }
  pendingWarnings.clear();
}

function colorizeStderrWarning(message: string): string {
  if (process.env.NO_COLOR) return message;
  const useColor = (process.env.FORCE_COLOR && process.env.FORCE_COLOR !== '0')
    || (process.stderr.isTTY && process.env.TERM !== 'dumb');
  if (!useColor) return message;

  const text = message.endsWith('\n') ? message.slice(0, -1) : message;
  return `\x1b[1m\x1b[33m${text}\x1b[0m${message.endsWith('\n') ? '\n' : ''}`;
}

function queueVersionFallback(requested: string, store: MetadataStore): void {
  if (!versionFallbackWarningEnabled) return;

  const noBundledSnapshot = store.components.length === 0;
  if (!noBundledSnapshot && compare(requested, store.version) === 0) return;
  const message = noBundledSnapshot
    ? `[antd-cli] Warning: Version ${requested} is not available; no bundled snapshot found.\n`
    : `[antd-cli] Warning: Version ${requested} is not available; using bundled snapshot ${store.version} instead.\n`;
  pendingWarnings.add(message);
}

function dedupe(props: PropData[]): PropData[] {
  const seen = new Set<string>();
  return props.filter(({ name }) => {
    if (seen.has(name)) return false;
    seen.add(name);
    return true;
  });
}

function normalizeStore(store: MetadataStore): MetadataStore {
  for (const comp of store.components) {
    comp.props = dedupe(comp.props);
    if (comp.subComponentProps) {
      for (const [name, props] of Object.entries(comp.subComponentProps)) {
        comp.subComponentProps[name] = dedupe(props);
      }
    }
  }
  return store;
}

/**
 * Load the bundled design-language document for a major version — a
 * hand-curated `design.md` (YAML front-matter + prose) describing antd's
 * default light theme, conformant with the google-labs-code/design.md spec.
 *
 * The document is major-grained (antd rewrites it only across major releases,
 * e.g. v5 → v6), so files are named `design-v{major}.md` (e.g. design-v6.md).
 *
 * Returns the raw markdown, or null if no document exists for that major.
 */
export function loadDesignDoc(majorVersion: string): string | null {
  const designPath = join(getDataPath(), `design-${majorVersion}.md`);
  try {
    if (!existsSync(designPath)) return null;
    return readFileSync(designPath, 'utf-8');
    /* v8 ignore start -- defensive: bundled design-*.md is always readable */
  } catch {
    return null;
  }
  /* v8 ignore stop */
}

const metadataCache = new Map<string, MetadataStore>();

export function loadMetadata(majorVersion: string): MetadataStore {
  const tag = /^v\d+$/.test(majorVersion) && latestTag(majorVersion);
  if (tag) {
    const latest = loadMetadata(`v${tag}`);
    if (latest.components.length) return latest;
  }
  const cached = metadataCache.get(majorVersion);
  if (cached) return cached;
  const dataPath = join(getDataPath(), `${majorVersion}.json`);
  try {
    const store = normalizeStore(JSON.parse(readDataFile(dataPath)) as MetadataStore);
    metadataCache.set(majorVersion, store);
    if (metadataCache.size > 32) metadataCache.delete(metadataCache.keys().next().value!);
    return store;
  } catch (err) /* v8 ignore start */ {
    if (err instanceof SyntaxError) {
      process.stderr.write(`[antd-cli] Warning: data file may be corrupted: ${dataPath}\n`);
    }
    return {
      version: majorVersion,
      majorVersion,
      components: [],
    };
  } /* v8 ignore stop */
}

/** Cache only the physical snapshot. Requests for earlier patches must not mutate it. */
export function loadMetadataForVersion(version: string): MetadataStore {
  const [major, minor] = version.replace(/^v/, '').split('.');
  if (!/^\d+$/.test(major)) return { version, majorVersion: '', components: [] };
  const key = `v${major}`;
  if (!minor) return loadMetadata(key);

  const index = getVersionIndex()[key];
  const tag = index?.[`${major}.${minor}`] ?? Object.entries(index ?? {})
    .filter(([series]) => Number(series.split('.')[1]) < Number(minor))
    .sort(([a], [b]) => Number(b.split('.')[1]) - Number(a.split('.')[1]))[0]?.[1];
  const snapshot = tag && loadMetadata(`v${tag}`);
  const result = snapshot && snapshot.components.length ? snapshot : loadMetadata(key);
  queueVersionFallback(version, result);
  return result;
}

/** Reconstruct API tables without changing the shared minor snapshot. */
function propsForVersion(comp: ComponentData, version: string): ComponentData {
  if (!valid(version)) return { ...comp };
  const tables: Record<string, PropData[]> = { [comp.name]: comp.props, ...comp.subComponentProps };
  for (const [tag, changes] of Object.entries(comp.apiHistory ?? {})) {
    if (compare(tag, version) === -1) break;
    for (const [owner, rows] of Object.entries(changes)) {
      const props = new Map(tables[owner]?.map(p => [p.name, p]));
      for (const row of rows) {
        if (typeof row === 'string') props.delete(row);
        else props.set(row.name, row);
      }
      if (props.size || owner === comp.name) tables[owner] = [...props.values()];
      else delete tables[owner];
    }
  }
  const { [comp.name]: props, ...sub } = tables;
  const isFuture = (tag?: string | boolean) =>
    typeof tag === 'string' && valid(tag) && compare(tag, version) === 1;
  const available = (rows: PropData[]) => {
    const result: PropData[] = [];
    for (const prop of rows) {
      if (isFuture(prop.since)) continue;
      if (isFuture(prop.deprecated)) {
        const { deprecated, ...active } = prop;
        result.push(active);
      } else {
        result.push(prop);
      }
    }
    return result;
  };
  return {
    ...comp,
    props: available(props),
    subComponentProps: Object.keys(sub).length
      ? Object.fromEntries(Object.entries(sub).map(([name, rows]) => [name, available(rows)]))
      : undefined,
  };
}

export function apiTables(comp: ComponentData, version: string) {
  const { props, subComponentProps } = propsForVersion(comp, version);
  return Object.entries({ [comp.name]: props, ...subComponentProps });
}

export function findComponent(
  store: MetadataStore,
  name: string,
): ComponentData | undefined {
  return store.components.find(
    (c) => c.name.toLowerCase() === name.toLowerCase(),
  );
}

export function getAllComponentNames(store: MetadataStore): string[] {
  return store.components.map((c) => c.name);
}

/**
 * Backfill a component's missing descriptions from the major-version data.
 * Historical API data must come only from the requested snapshot's API tables.
 *
 * Exported for testing. Not part of the public CLI API.
 */
export function backfillFromMajor(comp: ComponentData, majorStore: MetadataStore): void {
  const majorComp = findComponent(majorStore, comp.name);
  if (!majorComp) return;

  // Backfill descriptions independently (en may exist without zh)
  if (!comp.description && majorComp.description) {
    comp.description = majorComp.description;
  }
  if (!comp.descriptionZh && majorComp.descriptionZh) {
    comp.descriptionZh = majorComp.descriptionZh;
  }
}

/**
 * Load metadata for a version, find a component, and return both.
 * Returns CLIError with fuzzy-match suggestion if the component is not found.
 */
export function resolveComponent(
  component: string,
  version: string,
): { store: MetadataStore; comp: ComponentData } | CLIError {
  const store = loadMetadataForVersion(version);
  const storedComp = findComponent(store, component);
  if (!storedComp) {
    const names = getAllComponentNames(store);
    const suggestion = fuzzyMatch(component, names);
    return createError(
      ErrorCodes.COMPONENT_NOT_FOUND,
      `Component '${component}' not found`,
      suggestion ? `Did you mean '${suggestion}'?` : undefined,
    );
  }
  const comp = propsForVersion(storedComp, version);
  if (!comp.description || !comp.descriptionZh) {
    backfillFromMajor(comp, loadMetadata(store.majorVersion));
  }

  return { store, comp };
}
