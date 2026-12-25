#!/usr/bin/env node
/**
 * Patch missing token data (globalTokens + component.tokens) in snapshot JSON files.
 *
 * Repair historical snapshots missing globalTokens using the same source as sync.
 * Leave snapshots with global data untouched.
 *
 * Usage:
 *   npx tsx scripts/patch-tokens.ts          # patch all v5+ files missing tokens
 *   npx tsx scripts/patch-tokens.ts --dry-run # show what would be patched
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { extractTokens } from './extractors/tokens.js';
import { fetchTokenMeta } from './sync.js';
import type { MetadataStore } from '../src/types.js';

const dataDir = path.resolve('data');
const dryRun = process.argv.includes('--dry-run');

for (const file of fs.readdirSync(dataDir).filter(f => /^v[56](?:\.\d+\.\d+)?\.json$/.test(f))) {
  const filePath = path.join(dataDir, file);
  const store: MetadataStore = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  if (store.globalTokens?.length) continue;
  console.log(`${file} (antd@${store.version}) missing global tokens`);
  if (dryRun) continue;

  const source = fs.mkdtempSync(path.join(os.tmpdir(), 'antd-patch-tokens-'));
  try {
    fetchTokenMeta(source, store.version);
    const { globalTokens, componentTokens } = extractTokens(source);
    if (!globalTokens.length) throw new Error('Missing global tokens');
    store.globalTokens = globalTokens;
    for (const component of store.components) {
      if (!component.tokens?.length) component.tokens = componentTokens.get(component.name);
    }
    fs.writeFileSync(filePath, JSON.stringify(store, null, 2) + '\n');
  } catch (error) {
    console.warn(`Could not patch ${file}: ${error}`);
    process.exitCode = 1;
  } finally {
    fs.rmSync(source, { recursive: true, force: true });
  }
}
