#!/usr/bin/env node

/**
 * Validate data/*.json files for common data quality issues.
 *
 * Usage:
 *   npx tsx scripts/validate-data.ts          # print issues, exit 0/1
 *   npx tsx scripts/validate-data.ts --quiet   # only print summary
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import semver from 'semver';
import { apiTables } from '../src/data/loader.js';
import type { PropData, MetadataStore } from '../src/types.js';

const DATA_DIR = path.join(import.meta.dirname, '..', 'data');
const quiet = process.argv.includes('--quiet');

interface Issue {
  file: string;
  component: string;
  prop: string;
  field: string;
  value: string;
  rule: string;
}

function checkProps(props: PropData[], file: string, component: string, issues: Issue[]): void {
  for (const prop of props) {
    // Rule 1: Type or default ends with trailing backslash (pipe-split remnant)
    if ((prop.type || '').endsWith('\\')) {
      issues.push({ file, component, prop: prop.name, field: 'type', value: prop.type!, rule: 'trailing-backslash' });
    }
    if ((prop.default || '').endsWith('\\')) {
      issues.push({ file, component, prop: prop.name, field: 'default', value: prop.default!, rule: 'trailing-backslash' });
    }

    // Rule 2: HTML entities in type/default/description
    for (const field of ['type', 'default', 'description', 'descriptionZh'] as const) {
      const val = prop[field];
      if (typeof val === 'string' && /&lt;|&gt;|&amp;/.test(val)) {
        issues.push({ file, component, prop: prop.name, field, value: val.substring(0, 80), rule: 'html-entity' });
      }
    }

    // Rule 3: Markdown escape remnants in type/default
    for (const field of ['type', 'default'] as const) {
      const val = prop[field];
      if (typeof val === 'string' && /\\[\[\]<>]/.test(val)) {
        issues.push({ file, component, prop: prop.name, field, value: val.substring(0, 80), rule: 'escape-remnant' });
      }
    }
  }
}

export function validateVersionsIndexReferences(dataDir: string): string[] {
  const versionsPath = path.join(dataDir, 'versions.json');
  const issues: string[] = [];
  let index: Record<string, Record<string, string>>;

  try {
    const parsed = JSON.parse(fs.readFileSync(versionsPath, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || !Object.keys(parsed).length) {
      return ['versions.json must contain a non-empty object index'];
    }
    index = parsed;
  } catch (err) {
    return [`versions.json is not valid JSON: ${err instanceof Error ? err.message : err}`];
  }

  for (const file of fs.readdirSync(dataDir)) {
    const major = file.match(/^(v\d+)\.json$/)?.[1];
    if (major && !index[major]) issues.push(`versions.json has no entry for ${file}`);
  }
  for (const [major, minorIndex] of Object.entries(index)) {
    if (!minorIndex || typeof minorIndex !== 'object' || Array.isArray(minorIndex)) {
      issues.push('versions.json major entries must contain object indexes');
      continue;
    }
    const tags: string[] = [];
    for (const [series, tag] of Object.entries(minorIndex)) {
      if (typeof tag !== 'string') {
        issues.push('versions.json snapshot tags must be strings');
        continue;
      }
      if (!semver.valid(tag) || series !== `${semver.major(tag)}.${semver.minor(tag)}` || major !== `v${semver.major(tag)}`) {
        issues.push(`versions.json has invalid mapping ${major}/${series} → ${tag}`);
        continue;
      }
      tags.push(tag);
      const snapshot = `data/v${tag}.json`;
      if (!fs.existsSync(path.join(dataDir, `v${tag}.json`))) {
        issues.push(`versions.json references missing snapshot ${snapshot}`);
      }
    }
    const latest = semver.rsort(tags)[0];
    const primary = path.join(dataDir, `${major}.json`);
    const snapshot = path.join(dataDir, `v${latest}.json`);
    if (!latest) {
      issues.push(`versions.json has no valid snapshots for ${major}`);
    } else if (fs.existsSync(snapshot) &&
      (!fs.existsSync(primary) || !fs.readFileSync(primary).equals(fs.readFileSync(snapshot)))) {
      issues.push(`${major}.json must match v${latest}.json`);
    }
  }

  return issues;
}

// Limit the check to explicit announcements. A mention in prose does not establish an API.
export function findMissingAnnouncements(store: MetadataStore): string[] {
  const missing: string[] = [];
  if (!store.version || !store.components) return missing;
  const series = store.version.slice(0, store.version.lastIndexOf('.') + 1);
  for (const entry of store.changelog ?? []) {
    if (!entry.version.startsWith(series)) continue;
    for (const { description } of entry.changes) {
      const match = description.match(/\b(?:Add|Support) (\w+(?:\.\w+)*) `(\w+)` prop(?:erty)?\b/);
      if (!match) continue;
      const [, name, prop] = match;
      const root = name.split('.')[0];
      const component = store.components.find(c => c.name === root);
      if (component && !apiTables(component, entry.version).some(([owner, rows]) =>
        (name === root || owner === name || owner === name + ' Props') && rows.some(p => p.name === prop))) {
        missing.push(`Missing API for ${name}.${prop} announced in ${entry.version}`);
      }
    }
  }
  return missing;
}

export function validateSnapshot(store: MetadataStore, tag: string): string[] {
  const errors: string[] = [];
  const major = `v${semver.major(tag)}`;
  if (store.version !== tag || store.majorVersion !== major) errors.push(`Expected ${major} snapshot for ${tag}`);
  if (!store.components?.some(c => c.demos?.length)) errors.push('Missing components or demos');
  if (semver.major(tag) >= 5 && !store.globalTokens?.length) errors.push('Missing global tokens');
  const versions = store.apiVersions;
  if (versions) {
    const series = tag.slice(0, tag.lastIndexOf('.') + 1);
    if (versions.at(-1) !== tag || versions.some((v, i) =>
      !v.startsWith(series) || !semver.valid(v) || (i > 0 && !semver.gt(v, versions[i - 1])))) {
      errors.push(`Invalid API versions for ${tag}`);
    }
    for (const component of store.components ?? []) {
      const history = Object.keys(component.apiHistory ?? {});
      const indices = history.map(v => versions.indexOf(v));
      if (indices.some((n, i) => n < 0 || n >= (indices[i - 1] ?? versions.length - 1))) {
        errors.push(`Invalid API history for ${component.name} in ${tag}`);
      }
    }
  }
  return errors;
}

function main() {
  const files = fs.readdirSync(DATA_DIR)
    .filter(f => /^v\d+.*\.json$/.test(f))
    .sort();

  const issues: Issue[] = [];
  const ruleCounts = new Map<string, number>();
  let errorCount = 0;

  for (const file of files) {
    const filePath = path.join(DATA_DIR, file);
    const store: MetadataStore = JSON.parse(fs.readFileSync(filePath, 'utf8'));

    const tag = /^v\d+\.json$/.test(file) ? store.version : file.slice(1, -5);
    for (const error of validateSnapshot(store, tag)) {
      if (!quiet) console.log(`[ERROR] [snapshot] ${file}: ${error}`);
      ruleCounts.set('snapshot', (ruleCounts.get('snapshot') ?? 0) + 1);
      errorCount++;
    }
    for (const gap of findMissingAnnouncements(store)) {
      if (quiet) console.warn(`[WARN] [announced-prop] ${file}: ${gap}`);
      issues.push({ file, component: '', prop: '', field: 'props', value: gap, rule: 'announced-prop' });
    }
    for (const component of store.components || []) {
      if (!component.props.length && !component.subComponentProps && component.doc?.includes('## API')) {
        issues.push({ file, component: component.name, prop: '', field: 'props', value: 'empty', rule: 'empty-props-with-api' });
      }
      if (component.props) {
        checkProps(component.props, file, component.name, issues);
      }
      if (component.subComponentProps) {
        for (const [key, subProps] of Object.entries(component.subComponentProps)) {
          checkProps(subProps as PropData[], file, `${component.name}.${key}`, issues);
        }
      }
    }
  }

  for (const issue of issues) {
    ruleCounts.set(issue.rule, (ruleCounts.get(issue.rule) || 0) + 1);
  }

  const errorRules = ['trailing-backslash', 'html-entity', 'escape-remnant'];
  const warnCount = issues.filter(i => !errorRules.includes(i.rule)).length;
  errorCount += issues.length - warnCount;

  if (!quiet) {
    for (const issue of issues) {
      const level = errorRules.includes(issue.rule) ? 'ERROR' : 'WARN';
      console.log(`[${level}] [${issue.rule}] ${issue.file}:${issue.component}.${issue.prop} ${issue.field}=${JSON.stringify(issue.value)}`);
    }
  }

  const versionsIndexIssues = validateVersionsIndexReferences(DATA_DIR);
  for (const issue of versionsIndexIssues) {
    if (!quiet) {
      console.log(`[ERROR] [versions-index] ${issue}`);
    }
    ruleCounts.set('versions-index', (ruleCounts.get('versions-index') || 0) + 1);
    errorCount++;
  }

  console.log(`\nSummary:`);
  for (const [rule, count] of [...ruleCounts.entries()].sort()) {
    console.log(`  ${rule}: ${count}`);
  }
  console.log(`  Errors: ${errorCount}, Warnings: ${warnCount}`);

  if (errorCount > 0) {
    console.log(`\nFound ${errorCount} critical data quality issue(s).`);
    process.exit(1);
  } else if (warnCount > 0) {
    console.log(`\nNo critical issues. ${warnCount} upstream warning(s) (antd source data).`);
  } else {
    console.log('\nAll data files passed validation.');
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  main();
}
