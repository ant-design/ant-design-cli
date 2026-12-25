#!/usr/bin/env node

/** Sync antd metadata from release tags. Usage: tsx scripts/sync.ts --antd-dir antd-source */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import semver from 'semver';
import { validateSnapshot } from './validate-data.js';
import type { MetadataStore } from '../src/types.js';
import { readJson } from '../src/utils/json.js';

const MAJORS = [4, 5, 6];
const ANTD_REMOTE = 'https://github.com/ant-design/ant-design.git';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');
const EXTRACT_SCRIPT = path.join(__dirname, 'extract.ts');
const DATA_DIR = path.join(PROJECT_ROOT, 'data');

export function getNpmInvocation(
  platform = process.platform,
  nodeExecutable = process.execPath,
  npmExecPath = process.env.npm_execpath,
): { command: string; args: string[] } {
  if (platform !== 'win32') {
    return { command: 'npm', args: [] };
  }

  const npmCli = npmExecPath && !npmExecPath.toLowerCase().endsWith('.cmd')
    ? npmExecPath
    : path.win32.join(path.win32.dirname(nodeExecutable), 'node_modules', 'npm', 'bin', 'npm-cli.js');
  return { command: nodeExecutable, args: [npmCli] };
}

/** Returns all release tags for a major version, sorted ascending by semver. */
export function fetchTags(major: number): string[] {
  try {
    const out = execFileSync(
      'git', ['ls-remote', '--tags', '--sort=v:refname', ANTD_REMOTE, `refs/tags/${major}.*`],
      { encoding: 'utf8' },
    );
    const tags = out
      .split('\n')
      .filter((line) => line && !line.includes('^{}'))
      .map((line) => line.replace(/.*refs\/tags\//, ''));
    if (tags.length === 0) {
      throw new Error(`No release tags found for v${major}`);
    }
    return tags;
  } catch (err) {
    const stderr = err && typeof err === 'object' && 'stderr' in err && err.stderr
      ? `\n${Buffer.isBuffer(err.stderr) ? err.stderr.toString('utf8') : String(err.stderr)}`
      : '';
    throw new Error(`Error fetching tags for v${major}: ${err instanceof Error ? err.message : err}${stderr}`);
  }
}

/** Both tag sources use Git's ascending version sort, so the last stable patch wins. */
function buildMinorMap(major: number, tags: string[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const tag of tags) {
    if (!/^\d+\.\d+\.\d+$/.test(tag) || !tag.startsWith(`${major}.`)) continue;
    map.set(tag.slice(0, tag.lastIndexOf('.')), tag);
  }
  if (!map.size) throw new Error(`No stable tags found for v${major}. Run git fetch --tags and retry.`);
  return map;
}

export function withTag(antdDir: string, tag: string, run: (source: string) => void) {
  const source = fs.mkdtempSync(path.join(tmpdir(), 'antd-source-'));
  const options = { cwd: antdDir, stdio: 'pipe' as const };
  try {
    execFileSync('git', ['worktree', 'add', '--detach', source, `refs/tags/${tag}`], options);
    try {
      run(source);
    } finally {
      execFileSync('git', ['worktree', 'remove', '--force', source], options);
    }
  } finally {
    fs.rmSync(source, { recursive: true, force: true });
  }
}

/** The generated token metadata lives in the matching published package. */
export function fetchTokenMeta(antdDir: string, tag: string) {
  const targetDir = path.join(antdDir, 'components', 'version');
  const targetFile = path.join(targetDir, 'token-meta.json');
  fs.rmSync(targetFile, { force: true });
  if (parseInt(tag, 10) < 5) return;

  const tmpDir = fs.mkdtempSync(path.join(tmpdir(), 'antd-package-'));
  try {
    const npm = getNpmInvocation();
    execFileSync(npm.command, [...npm.args, 'pack', `antd@${tag}`, '--quiet'], { cwd: tmpDir, stdio: 'pipe' });
    const tarball = fs.readdirSync(tmpDir).find((f) => f.endsWith('.tgz'));
    if (!tarball) throw new Error(`Tarball not found for antd@${tag}`);

    for (const file of ['package/es/version/token-meta.json', 'package/lib/version/token-meta.json']) {
      try {
        execFileSync('tar', ['-xzf', tarball, file], { cwd: tmpDir, stdio: 'pipe' });
      } catch {
        continue;
      }
      fs.mkdirSync(targetDir, { recursive: true });
      fs.copyFileSync(path.join(tmpDir, file), targetFile);
      return;
    }
    throw new Error(`token-meta.json not found in antd@${tag}`);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

type VersionsIndex = Record<string, Record<string, string>>;

function readVersionsIndex(dataDir: string): VersionsIndex {
  const file = path.join(dataDir, 'versions.json');
  if (!fs.existsSync(file)) return {};
  try {
    const index = JSON.parse(fs.readFileSync(file, 'utf8'));
    for (const item of [index, ...Object.values(index)]) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        throw new Error('Expected an object index');
      }
    }
    return index;
  } catch (err) {
    throw new Error(`Failed to parse versions.json: ${err instanceof Error ? err.message : err}`);
  }
}

function syncAssets(source: string, stage: string, major: number) {
  const design = path.join(source, 'DESIGN.md');
  if (fs.existsSync(design)) fs.copyFileSync(design, path.join(stage, `design-v${major}.md`));
  const bugs = path.join(source, 'BUG_VERSIONS.json');
  if (major === Math.max(...MAJORS) && fs.existsSync(bugs)) {
    fs.copyFileSync(bugs, path.join(stage, 'bug-versions.json'));
  }
}

function validateBugVersions(file: string) {
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!Object.keys(data).length) throw new Error(`${file} is empty`);
  for (const [range, urls] of Object.entries(data)) {
    if (!Array.isArray(urls) || urls.some((url) => typeof url !== 'string')) {
      throw new Error(`Invalid URLs for range "${range}" in ${file}`);
    }
  }
}

export function syncSnapshots(
  antdDir: string,
  dataDir: string,
  tagsByMajor: Map<number, string[]>,
  { force = false, assets = false } = {},
) {
  fs.mkdirSync(dataDir, { recursive: true });
  // Sync and bootstrap must share one writer from index read through stale file cleanup.
  const stage = path.join(dataDir, '.sync-stage');
  try {
    fs.mkdirSync(stage);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
    throw new Error(`Snapshot sync already in progress. Retry after ${stage} is removed.`);
  }
  const pending = (name: string) => path.join(stage, name);
  const existing = (name: string) => path.join(dataDir, name);
  const stagedOrExisting = (name: string) => fs.existsSync(pending(name)) ? pending(name) : existing(name);
  let keepStage = false;

  try {
    const index = readVersionsIndex(dataDir);
    for (const [major, tags] of tagsByMajor) {
      const minorMap = buildMinorMap(major, tags);
      const indexed = (index[`v${major}`] ??= {});
      for (const [minor, current] of Object.entries(indexed)) {
        const available = minorMap.get(minor);
        if (!available || semver.lt(available, current)) {
          throw new Error(`Missing antd ${current} or a newer ${minor} patch. Run git fetch --tags in ${antdDir} and retry.`);
        }
      }
      const latest = [...minorMap.values()].at(-1)!;
      for (const [minor, tag] of minorMap) {
        const name = `v${tag}.json`;
        const rebuild = force || !fs.existsSync(existing(name));
        if (rebuild || (assets && tag === latest)) {
          withTag(antdDir, tag, (source) => {
            if (rebuild) {
              fetchTokenMeta(source, tag);
              const patches = tags.filter(t => t.startsWith(minor + '.') && /^\d+\.\d+\.\d+$/.test(t));
              execFileSync(process.execPath, [
                '--import', 'tsx', EXTRACT_SCRIPT, '--antd-dir', source, '--api-tags', patches.join(','), '--output', pending(name),
              ], {
                cwd: PROJECT_ROOT, stdio: 'inherit',
              });
            }
            if (assets && tag === latest) syncAssets(source, stage, major);
          });
        }
        const snapshot = rebuild ? pending(name) : existing(name);
        if (rebuild || tag === latest) {
          const data: MetadataStore = JSON.parse(fs.readFileSync(snapshot, 'utf8'));
          const errors = validateSnapshot(data, tag);
          if (errors.length) throw new Error(`${name}: ${errors.join(', ')}`);
          if (rebuild) {
            // Component introduction dates were curated separately from the source docs.
            const previous = readJson<MetadataStore>(existing(name));
            const since = new Map(previous?.components?.map(c => [c.name, c.since]));
            for (const component of data.components) component.since ??= since.get(component.name);
            if (since.size) fs.writeFileSync(snapshot, JSON.stringify(data, null, 2) + '\n');
          }
        }
        indexed[minor] = tag;
        if (tag === latest) fs.copyFileSync(snapshot, pending(`v${major}.json`));
      }
    }

    if (assets) validateBugVersions(stagedOrExisting('bug-versions.json'));
    const referenced = new Set<string>();
    for (const minors of Object.values(index)) {
      for (const tag of Object.values(minors)) {
        const name = `v${tag}.json`;
        if (!fs.existsSync(stagedOrExisting(name))) {
          throw new Error(`versions.json would reference missing snapshot data/${name}`);
        }
        referenced.add(name);
      }
    }

    // Back up every replacement before publishing anything. The index is committed last.
    const files = fs.readdirSync(stage);
    fs.writeFileSync(pending('versions.json'), JSON.stringify(index, null, 2) + '\n');
    const backupDir = pending('backup');
    fs.mkdirSync(backupDir);
    const backups = new Map<string, string>();
    for (const name of files) {
      if (!fs.existsSync(existing(name))) continue;
      const backup = path.join(backupDir, name);
      fs.copyFileSync(existing(name), backup, fs.constants.COPYFILE_FICLONE);
      backups.set(name, backup);
    }

    const published: string[] = [];
    try {
      for (const name of files) {
        fs.renameSync(pending(name), existing(name));
        published.push(name);
      }
      fs.renameSync(pending('versions.json'), existing('versions.json'));
    } catch (error) {
      const failures: unknown[] = [];
      for (const name of published.reverse()) {
        try {
          const backup = backups.get(name);
          if (backup) fs.renameSync(backup, existing(name));
          else fs.unlinkSync(existing(name));
        } catch (restoreError) {
          failures.push(restoreError);
        }
      }
      if (failures.length) {
        keepStage = true;
        throw new AggregateError([error, ...failures],
          `Snapshot rollback failed. Recover from ${backupDir} before removing ${stage}.`);
      }
      throw error;
    }

    for (const name of fs.readdirSync(dataDir)) {
      const match = name.match(/^v(\d+)\.\d+\.\d+\.json$/);
      if (match && tagsByMajor.has(Number(match[1])) && !referenced.has(name)) {
        fs.unlinkSync(existing(name));
        console.log(`  Removed stale snapshot: data/${name}`);
      }
    }
  } finally {
    if (!keepStage) fs.rmSync(stage, { recursive: true, force: true });
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const { values } = parseArgs({ options: { 'antd-dir': { type: 'string' } } });
  if (!values['antd-dir']) {
    console.error('Usage: tsx scripts/sync.ts --antd-dir <path>');
    process.exit(1);
  }
  const tags = new Map(MAJORS.map((major) => [major, fetchTags(major)]));
  syncSnapshots(path.resolve(values['antd-dir']), DATA_DIR, tags, { assets: true });
  console.log('Sync complete.');
}
