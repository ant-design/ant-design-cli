import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import semver from 'semver';
import { readJson } from '../utils/json.js';

const here = dirname(fileURLToPath(import.meta.url));
const candidates = [join(here, '..', 'data'), join(here, '..', '..', 'data')];
let dataPath: string | undefined;
export const MAJOR_SNAPSHOT = /^v(\d+)\.json(?:\.(?:br|gz))?$/;

export function getDataPath(): string {
  return dataPath ??= candidates.find(dir => existsSync(join(dir, 'versions.json')))
    ?? candidates.find(dir => existsSync(dir) && readdirSync(dir).some(file => MAJOR_SNAPSHOT.test(file)))
    ?? candidates[0];
}

export function readDataFile(filePath: string): string {
  if (existsSync(filePath)) return readFileSync(filePath, 'utf8');
  if (existsSync(filePath + '.br')) return brotliDecompressSync(readFileSync(filePath + '.br')).toString();
  return gunzipSync(readFileSync(filePath + '.gz')).toString();
}

type VersionIndex = Record<string, Record<string, string>>;
let index: VersionIndex | undefined;

export function getVersionIndex(): VersionIndex {
  return index ??= readJson<VersionIndex>(join(getDataPath(), 'versions.json')) ?? {};
}

/** The latest minor snapshot is also the major's primary snapshot. */
export function latestTag(major?: string): string | undefined {
  const versions = getVersionIndex();
  const tags = major ? Object.values(versions[major] ?? {}) : Object.values(versions).flatMap(Object.values);
  return semver.rsort(tags.filter(tag => semver.valid(tag)))[0];
}
