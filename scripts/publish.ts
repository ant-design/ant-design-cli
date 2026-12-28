#!/usr/bin/env node
/**
 * Publish script for sync.yml workflow.
 * Handles version check, git operations, and npm publish.
 */

import { execFileSync, execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import semver from 'semver';
import { extractReleaseNotes } from './extract-changelog.js';
import { getErrorText, isNpmPackageNotFoundError } from './utils/npm-errors.js';

export { isNpmPackageNotFoundError } from './utils/npm-errors.js';

function run(cmd: string, options?: { cwd?: string; stdio?: 'pipe' | 'inherit' }): string {
  const result = execSync(cmd, {
    encoding: 'utf-8',
    stdio: options?.stdio ?? 'pipe',
    cwd: options?.cwd,
  });
  // execSync returns null when stdio is 'inherit'
  return result?.trim() ?? '';
}

function getNpmVersion(pkgName: string, version: string): string | null {
  try {
    return execFileSync('npm', ['view', `${pkgName}@${version}`, 'version'], { encoding: 'utf8' }).trim();
  } catch (err) {
    if (!isNpmPackageNotFoundError(err)) {
      throw err;
    }
    return null;
  }
}

async function readRegistry(url: string, headers?: Record<string, string>) {
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(15_000), redirect: 'error' });
  if (response.ok) return response;
  await response.body?.cancel();
  if (response.status === 404) return null;
  throw new Error(`npm registry returned HTTP ${response.status} for ${url}`);
}

export async function waitForNpmPublication(version: string): Promise<void> {
  const registry = 'https://registry.npmjs.org';
  const url = `${registry}/@ant-design/cli/-/cli-${version}.tgz`;
  const deadline = Date.now() + 10 * 60_000;
  let delay = 5_000;
  for (;;) {
    const response = await readRegistry(`${registry}/@ant-design%2fcli/${version}`);
    if (response) {
      const pkg = await response.json() as { name: string; version: string; dist: { tarball: string } };
      if (pkg?.name !== '@ant-design/cli' || pkg.version !== version || pkg.dist?.tarball !== url) {
        throw new Error(`Unexpected npm metadata for @ant-design/cli@${version}`);
      }
      const tarball = await readRegistry(url, { Range: 'bytes=0-0' });
      if (tarball) {
        if (!(await tarball.arrayBuffer()).byteLength) throw new Error(`Empty npm tarball for @ant-design/cli@${version}`);
        return;
      }
    }

    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new Error(`Timed out waiting for @ant-design/cli@${version} on npm`);
    await new Promise(resolve => setTimeout(resolve, Math.min(delay, remaining)));
    delay = Math.min(delay * 2, 30_000);
  }
}

interface PublishPlanInput {
  cliVersion: string;
  oldVersion: string;
  existingVersion: string | null;
  existingGitTag?: boolean;
  existingGithubRelease?: boolean;
  changedFiles: Set<string>;
}

export function getPublishPlan(input: PublishPlanInput) {
  const hasLocalChanges = input.changedFiles.size > 0 || input.cliVersion !== input.oldVersion;
  const shouldPublish = !input.existingVersion;
  const shouldTag = input.existingGitTag !== true;
  const shouldRelease = input.existingGithubRelease !== true;
  return {
    shouldCommit: hasLocalChanges,
    shouldPublish,
    shouldTag,
    shouldRelease,
    shouldSkip: !hasLocalChanges && !shouldPublish && !shouldTag && !shouldRelease,
  };
}

type PublishStep = 'commit' | 'tag' | 'push' | 'publish' | 'verify' | 'release';

export function getPublishSteps(plan: ReturnType<typeof getPublishPlan>): PublishStep[] {
  const steps: PublishStep[] = [];
  if (plan.shouldCommit) steps.push('commit');
  if (plan.shouldTag) steps.push('tag');
  if (plan.shouldCommit || plan.shouldTag) steps.push('push');
  if (plan.shouldPublish) steps.push('publish');
  if (plan.shouldPublish || plan.shouldRelease) steps.push('verify');
  if (plan.shouldRelease) steps.push('release');
  return steps;
}

function gitTagExists(version: string): boolean {
  try {
    return execFileSync('git', ['ls-remote', '--tags', 'origin', `refs/tags/v${version}`], { encoding: 'utf8' }).trim().length > 0;
  } catch {
    return false;
  }
}

export function isGithubReleaseNotFoundError(err: unknown): boolean {
  const errorText = getErrorText(err);
  return errorText.includes('release not found')
    || errorText.includes('http 404')
    || errorText.includes('could not resolve to a release');
}

function githubReleaseExists(version: string): boolean {
  try {
    execFileSync('gh', ['release', 'view', `v${version}`], { stdio: 'pipe' });
    return true;
  } catch (err) {
    if (!isGithubReleaseNotFoundError(err)) {
      throw err;
    }
    return false;
  }
}

function createRelease(version: string, notes: string, recovery = false) {
  const tag = `v${version}`;
  const args = ['release', 'create', tag, '--title', tag, '--verify-tag', '--notes-file', '-'];
  if (recovery) args.push('--latest=false');
  execFileSync('gh', args, { input: notes, stdio: ['pipe', 'inherit', 'inherit'] });
}

export async function recoverRelease(version: string, changelog: string) {
  if (semver.valid(version) !== version) throw new Error(`Invalid release version: ${version}`);
  if (githubReleaseExists(version)) return;
  if (!gitTagExists(version)) throw new Error(`Missing remote tag v${version}`);
  const notes = extractReleaseNotes(changelog, version);
  await waitForNpmPublication(version);
  createRelease(version, notes, true);
}

async function main() {
  const { values } = parseArgs({ options: { 'recover-release': { type: 'string' } } });
  if (values['recover-release'] !== undefined) {
    return recoverRelease(values['recover-release'], readFileSync('CHANGELOG.md', 'utf-8'));
  }

  // Get CLI version from v6.json (antd v6 version as CLI version)
  const v6Data = JSON.parse(readFileSync('data/v6.json', 'utf-8'));
  const cliVersion = v6Data.version;

  // Check if already published
  const existingVersion = getNpmVersion('@ant-design/cli', cliVersion);
  const existingGitTag = gitTagExists(cliVersion);
  const existingGithubRelease = githubReleaseExists(cliVersion);

  // Collect version info for changelog — only include versions whose data file actually changed
  const changedFiles = new Set(run('git diff --name-only HEAD -- data/').split(/\r?\n/).filter(Boolean));
  const versions: string[] = [];
  for (const major of [4, 5, 6]) {
    if (!changedFiles.has(`data/v${major}.json`)) continue;
    const data = JSON.parse(readFileSync(`data/v${major}.json`, 'utf-8'));
    versions.push(`v${major}@${data.version}`);
  }
  const versionsStr = versions.join(', ');

  // Get current package.json version
  const pkg = JSON.parse(readFileSync('package.json', 'utf-8'));
  const oldVersion = pkg.version;
  const plan = getPublishPlan({ cliVersion, oldVersion, existingVersion, existingGitTag, existingGithubRelease, changedFiles });

  if (plan.shouldSkip) {
    console.log(`Version ${cliVersion} already published to npm and no local changes were found, skipping release`);
    process.exit(0);
  }

  // Update package.json version if needed
  if (cliVersion !== oldVersion) {
    run(`npm version "${cliVersion}" --no-git-tag-version`);

    // Update changelog
    run(`npx tsx scripts/update-changelog.ts --old "${oldVersion}" --new "${cliVersion}" --versions "${versionsStr}"`);
  } else {
    console.log(`package.json already has version ${cliVersion}, proceeding with publish`);
  }

  const releaseNotes = plan.shouldPublish || plan.shouldRelease
    ? extractReleaseNotes(readFileSync('CHANGELOG.md', 'utf-8'), cliVersion)
    : '';

  // Build and test BEFORE any git operations
  run('npm run build', { stdio: 'inherit' });
  run('npx vitest run --update', { stdio: 'inherit' });

  for (const step of getPublishSteps(plan)) {
    if (step === 'commit') {
      run('git config user.name "github-actions[bot]"');
      run('git config user.email "github-actions[bot]@users.noreply.github.com"');
      run('git add data/ package.json package-lock.json CHANGELOG.md CHANGELOG.zh-CN.md src/__tests__/snapshots/');
      run(`git commit -m "data: sync antd metadata (${versionsStr || cliVersion})"`);
    } else if (step === 'tag') {
      run(`git tag "v${cliVersion}"`);
    } else if (step === 'push') {
      if (plan.shouldCommit) {
        run(plan.shouldTag ? 'git push origin main --tags' : 'git push origin main');
      } else {
        run(`git push origin "v${cliVersion}"`);
      }
    } else if (step === 'publish') {
      run('NODE_AUTH_TOKEN="" npm publish --provenance --access public', { stdio: 'inherit' });
    } else if (step === 'verify') {
      console.log(`Waiting for @ant-design/cli@${cliVersion} and its tarball on npm`);
      await waitForNpmPublication(cliVersion);
    } else if (step === 'release') {
      createRelease(cliVersion, releaseNotes);
    }
  }

  if (!plan.shouldPublish) {
    console.log(`Version ${cliVersion} already published to npm; recovered pending release artifacts and/or committed synced data changes`);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  await main();
}
