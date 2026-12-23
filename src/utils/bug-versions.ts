import { join } from 'node:path';
import { getDataPath, readDataFile } from '../data/files.js';
import { satisfies } from '../data/version.js';

export type BugVersionsMap = Record<string, string[]>;

export interface BugMatchResult {
  range: string;
  urls: string[];
}

let bundledBugVersions: BugVersionsMap | null | undefined;

/** Load bundled BUG_VERSIONS data without network or runtime cache access. */
export function loadBundledBugVersions(): BugVersionsMap | null {
  if (bundledBugVersions !== undefined) return bundledBugVersions;
  try {
    bundledBugVersions = JSON.parse(readDataFile(join(getDataPath(), 'bug-versions.json'))) as BugVersionsMap;
  } catch {
    bundledBugVersions = null;
  }
  return bundledBugVersions;
}

/** Find the first bug range that the given antd version matches. */
export function findBugInfo(version: string, bugVersions: BugVersionsMap): BugMatchResult | null {
  for (const [range, urls] of Object.entries(bugVersions)) {
    if (satisfies(version, range)) {
      return { range, urls };
    }
  }
  return null;
}
