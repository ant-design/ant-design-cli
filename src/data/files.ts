import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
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

// Group nearby minors so Brotli can reuse their common content.
const HISTORY_GROUP_SIZE = 6;

export function historyArchive(file: string): string | undefined {
  const match = file.match(/^(v\d+)\.(\d+)\./);
  if (!match) return;
  const minor = Number(match[2]);
  return `history-${match[1]}-${minor - minor % HISTORY_GROUP_SIZE}.br`;
}

export function readDataFile(filePath: string): string {
  if (existsSync(filePath)) return readFileSync(filePath, 'utf8');
  if (existsSync(filePath + '.br')) return brotliDecompressSync(readFileSync(filePath + '.br')).toString();
  const file = basename(filePath);
  const archive = historyArchive(file);
  if (!archive || existsSync(filePath + '.gz')) return gunzipSync(readFileSync(filePath + '.gz')).toString();

  // Avoid a second full-size copy for groups of up to ~4 MiB per snapshot.
  const data = brotliDecompressSync(readFileSync(join(dirname(filePath), archive)), {
    chunkSize: HISTORY_GROUP_SIZE * 4 * 1024 * 1024,
  });
  // Raw NUL cannot occur in JSON. Decode only the requested snapshot.
  const marker = Buffer.from(`\0${file}\0`);
  const offset = data.indexOf(marker);
  const start = offset + marker.length;
  const end = data.indexOf(0, start);
  if (offset < 0 || end < 0) throw new Error(`Missing snapshot ${file} in ${archive}`);
  return data.toString('utf8', start, end);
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
