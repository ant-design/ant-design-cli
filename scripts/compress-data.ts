#!/usr/bin/env node

/**
 * npm prepack generates Brotli files alongside the JSON sources.
 * npm postpack runs with --undo to remove the generated files.
 */

import { readdirSync, readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { brotliCompressSync, constants } from 'node:zlib';
import { getVersionIndex, historyArchive, latestTag } from '../src/data/files.js';
import { validateVersionsIndexReferences } from './validate-data.js';

const dataDir = join(import.meta.dirname, '..', 'data');
const undo = process.argv.includes('--undo');

// Standalone files left by an interrupted pack would shadow the new archives.
for (const file of readdirSync(dataDir)) {
  if (file.endsWith('.json.br') || /^history-v\d+-\d+\.br$/.test(file)) {
    unlinkSync(join(dataDir, file));
    console.log(`Removed ${file}`);
  }
}

if (!undo) {
  // Major aliases are byte-identical to the latest indexed snapshot.
  const errors = validateVersionsIndexReferences(dataDir);
  if (errors.length) throw new Error(errors.join('\n'));
  const latest = new Set(Object.keys(getVersionIndex()).map(major => `v${latestTag(major)}.json`));
  const groups = new Map<string, string[]>();
  for (const file of readdirSync(dataDir)) {
    if (!file.endsWith('.json') || file === 'versions.json' || /^v\d+\.json$/.test(file)) continue;
    const archive = latest.has(file) ? undefined : historyArchive(file);
    const key = archive ?? file;
    const group = groups.get(key) ?? [];
    group.push(file);
    groups.set(key, group);
  }

  let totalOriginal = 0;
  let totalCompressed = 0;

  for (const [archive, files] of groups) {
    const shared = files.length > 1;
    const target = shared ? archive : files[0] + '.br';
    const content = shared
      ? Buffer.concat([
          ...files.flatMap(file => [Buffer.from(`\0${file}\0`), readFileSync(join(dataDir, file))]),
          Buffer.from('\0'),
        ])
      : readFileSync(join(dataDir, files[0]));
    const compressed = brotliCompressSync(content, {
      params: {
        [constants.BROTLI_PARAM_QUALITY]: 9,
        [constants.BROTLI_PARAM_LGWIN]: shared ? 23 : constants.BROTLI_DEFAULT_WINDOW,
      },
    });

    totalOriginal += content.length;
    totalCompressed += compressed.length;

    writeFileSync(join(dataDir, target), compressed);

    const ratio = ((1 - compressed.length / content.length) * 100).toFixed(1);
    console.log(`${target}  (${(content.length / 1024 / 1024).toFixed(1)}MB → ${(compressed.length / 1024 / 1024).toFixed(1)}MB, -${ratio}%)`);
  }

  console.log(
    `\nTotal: ${(totalOriginal / 1024 / 1024).toFixed(1)}MB → ${(totalCompressed / 1024 / 1024).toFixed(1)}MB (${((1 - totalCompressed / totalOriginal) * 100).toFixed(1)}% reduction)`,
  );
}
