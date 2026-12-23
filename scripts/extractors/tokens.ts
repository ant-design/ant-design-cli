import fs from 'node:fs';
import path from 'node:path';
import type { TokenData } from '../../src/types.js';

interface TokenMetaEntry {
  source: string;
  token?: string;
  type: string;
  desc: string;
  descEn: string;
  name: string;
  nameEn: string;
}

type TokenMap = Record<string, TokenMetaEntry | TokenMetaEntry[]>;
type TokenMeta = { global: TokenMap; components: Record<string, TokenMetaEntry[]> };

function toTokenData(entry: TokenMetaEntry, name: string): TokenData {
  return {
    name: entry.token || name,
    type: entry.type,
    default: '',
    description: entry.descEn || entry.nameEn || '',
    descriptionZh: entry.desc || entry.name || '',
  };
}

export function parseTokens(meta: TokenMeta | TokenMap) {
  // Early v5 published a flat global map, before component tokens were available.
  const { global, components } = 'global' in meta && 'components' in meta
    ? meta as TokenMeta
    : { global: meta as TokenMap, components: {} };
  const globalTokens = Object.entries(global).flatMap(([name, value]) =>
    (Array.isArray(value) ? value : [value]).map(entry => toTokenData(entry, name)),
  );
  const componentTokens = new Map(Object.entries(components).map(([name, entries]) => [
    name, entries.map(entry => toTokenData(entry, '')),
  ]));
  return { globalTokens, componentTokens };
}

export function extractTokens(antdDir: string) {
  const tokenPath = path.join(antdDir, 'components', 'version', 'token-meta.json');
  return parseTokens(fs.existsSync(tokenPath) ? JSON.parse(fs.readFileSync(tokenPath, 'utf-8')) : {});
}
