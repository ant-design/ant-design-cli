import fs from 'node:fs';
import path from 'node:path';
import type { ChangelogEntry } from '../../src/types.js';

const NON_COMPONENT_DIRS = new Set(['locale', 'overview', 'style', 'theme', 'version']);
const CHANGE_BULLET = /^(\s*)-\s+(\p{Extended_Pictographic}|\p{Regional_Indicator}{2})/u;
type Change = ChangelogEntry['changes'][number];

/** Map emoji prefixes to change types */
const TYPES: Record<string, Change['type']> = {
  '🆕': 'feature', '🛠': 'feature', '🔥': 'feature', '🌟': 'feature', '🐞': 'fix', '💄': 'style',
  '⚡': 'performance', '🗑': 'deprecation', '💥': 'breaking',
};

function normalizeComponentName(name: string): string {
  return name.split('.')[0].replace(/[^A-Za-z0-9]/g, '').toLowerCase();
}

/** Extract a component name only when it matches a real component directory. */
function extractComponent(line: string, componentNames: Set<string>): string {
  // Lines like "- 🐞 Fix Button xxx" → "Button"
  // Lines under a component heading like "- Button\n  - 🐞 Fix xxx" are handled by context
  const match = line.match(/(?:Fix|Improve|Add|Update|Refactor|Revert|Support)\s+(\w+[\w.]*)/i);
  if (match && componentNames.has(normalizeComponentName(match[1]))) return match[1];
  return 'General';
}

function parseChangelog(content: string, componentNames: Set<string>) {
  const entries: ChangelogEntry[] = [];
  const byReference = new Map<string, Change[]>();
  const lines = content.split('\n');

  let currentVersion = '';
  let currentDate = '';
  let currentChanges: ChangelogEntry['changes'] = [];
  let currentComponent = '';

  for (const [index, line] of lines.entries()) {
    // Version heading: ## 6.3.2
    const versionMatch = line.match(/^## (\d+\.\d+\.\d+(?:-[\w.-]+)?)/);
    if (versionMatch) {
      // Save previous entry
      if (currentVersion && currentChanges.length > 0) {
        entries.push({ version: currentVersion, date: currentDate, changes: currentChanges });
      }
      currentVersion = versionMatch[1];
      currentDate = '';
      currentChanges = [];
      currentComponent = '';
      continue;
    }

    // Date line: `2026-03-09`
    const dateMatch = line.match(/^`(\d{4}-\d{2}-\d{2})`/);
    if (dateMatch) {
      currentDate = dateMatch[1];
      continue;
    }

    // Component group heading: "- Select" or "- Upload" (no emoji, no details)
    const groupMatch = line.match(/^- (\w+)\s*$/);
    if (groupMatch && currentVersion) {
      currentComponent = groupMatch[1];
      continue;
    }

    // Change line with emoji
    const changeMatch = line.match(CHANGE_BULLET);
    if (changeMatch && currentVersion) {
      const isIndented = changeMatch[1].length > 0;
      if (!isIndented) currentComponent = '';
      const refs = [...line.matchAll(/\[([\w./-]*#\d+)\]\([^)]+\)/g)].map(match => match[1]);
      // An emoji heading such as "🌐 Localization" groups the nested changes.
      if (!isIndented && /^[\p{L}\d\s\uFE0F]+$/u.test(line.slice(changeMatch[0].length))
        && lines[index + 1]?.match(CHANGE_BULLET)?.[1]) continue;
      // Strip trailing attribution only. Inline links and scoped package names are content.
      const description = line.replace(/^\s*-\s*/, '')
        .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '')
        .replace(/(?:(?:\[[\w./-]*#\d+\]\([^)]+\)|\[@?[\w.-]+\]\(https?:\/\/github\.com\/(?:apps\/)?[\w-]+\/?\))\s*)+$/, '')
        .trim();
      const component = isIndented && currentComponent ? currentComponent : extractComponent(line, componentNames);
      const change = { component, type: TYPES[changeMatch[2]] ?? 'other', description };
      currentChanges.push(change);
      if (refs.length) {
        const key = `${currentVersion}:${refs.sort().join(',')}`;
        const group = byReference.get(key) ?? [];
        group.push(change);
        byReference.set(key, group);
      }
      continue;
    }

    // Reset component context on empty line
    if (line.trim() === '' && currentVersion) {
      currentComponent = '';
    }
  }

  // Save last entry
  if (currentVersion && currentChanges.length > 0) {
    entries.push({ version: currentVersion, date: currentDate, changes: currentChanges });
  }

  return { entries, byReference };
}

function pairTranslations(changes: Change[], translations: Change[], componentNames: Set<string>) {
  const words = ({ component, description }: Change) =>
    [component, ...(description.match(/\w+(?:\.\w+)*/g) ?? [])].filter(word => word !== 'General');
  const components = (change: Change) => words(change)
    .filter(word => /^[A-Z]/.test(word) && componentNames.has(normalizeComponentName(word)))
    .map(normalizeComponentName);
  function assign(en: Change, zh: Change) {
    // Even a single PR can be linked to different components in the two locales.
    const names = components(zh);
    if (names.length && components(en).length
      && !words(en).some(word => names.includes(normalizeComponentName(word)))) return;
    en.descriptionZh = zh.description;
  }
  if (changes.length === 1) return assign(changes[0], translations[0]);

  // One locale may omit backticks (Non-bordered vs 非 `bordered`). Only extend
  // code markers when the same number of lines mention the identifier on both sides.
  const inline = (change: Change) => change.description.match(/`[^`]+`/g) ?? [];
  const count = (rows: Change[], name: string) => rows.filter(row => words(row).includes(name)).length;
  const identifiers = [...new Set([...changes, ...translations].flatMap(inline))]
    .map(code => code.slice(1, -1))
    .filter(name => count(changes, name) === count(translations, name));
  const markers = (change: Change) => {
    const tokens = words(change);
    const keys = new Set(inline(change));
    for (const word of tokens) {
      if (/[A-Z0-9]/.test(word) || word === change.component) keys.add(word.toLowerCase());
      if (identifiers.includes(word)) keys.add(`\`${word}\``);
    }
    // Tree fixes in #59274 share a component and have no inline identifiers.
    for (const [en, zh] of [['focus', '焦点'], ['drag', '拖拽']]) {
      if (tokens.includes(en) || change.description.includes(zh)) keys.add(en);
    }
    return keys;
  };
  const signatures = (rows: Set<string>[], other: Set<string>[]) =>
    rows.map(row => [...row].filter(word => other.some(keys => keys.has(word))).sort().join(' '));
  const en = changes.map(markers);
  const zh = translations.map(markers);
  const keys = signatures(en, zh);
  const translated = signatures(zh, en);
  // A repeated signature on either side is ambiguous. Leave it in English.
  for (const [i, key] of keys.entries()) {
    const j = translated.indexOf(key);
    if (key && j >= 0 && j === translated.lastIndexOf(key) && keys.indexOf(key) === keys.lastIndexOf(key)) {
      assign(changes[i], translations[j]);
    }
  }
}

/** Extract changelog entries from antd source */
export function extractChangelog(antdDir: string): ChangelogEntry[] {
  const enPath = path.join(antdDir, 'CHANGELOG.en-US.md');
  if (!fs.existsSync(enPath)) return [];

  const enContent = fs.readFileSync(enPath, 'utf-8');
  const componentsDir = path.join(antdDir, 'components');
  const componentNames = new Set(
    fs.existsSync(componentsDir)
      ? fs.readdirSync(componentsDir, { withFileTypes: true })
        .filter((entry) => (
          entry.isDirectory()
          && !entry.name.startsWith('_')
          && !entry.name.startsWith('.')
          && !NON_COMPONENT_DIRS.has(entry.name)
        ))
        .map((entry) => normalizeComponentName(entry.name))
      : [],
  );
  const { entries, byReference } = parseChangelog(enContent, componentNames);
  const zhPath = path.join(antdDir, 'CHANGELOG.zh-CN.md');
  if (fs.existsSync(zhPath)) {
    const zh = parseChangelog(fs.readFileSync(zhPath, 'utf-8'), componentNames);
    for (const [key, changes] of byReference) {
      const translations = zh.byReference.get(key);
      // One upstream PR can describe several changes. Never shift a partial translation.
      if (translations?.length !== changes.length) continue;
      pairTranslations(changes, translations, componentNames);
    }
  }
  return entries;
}
