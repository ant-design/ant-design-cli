import { execFileSync, execSync } from 'node:child_process';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getPublishPlan,
  getPublishSteps,
  isGithubReleaseNotFoundError,
  isNpmPackageNotFoundError,
  recoverRelease,
  waitForNpmPublication,
} from '../../../scripts/publish.js';

vi.mock('node:child_process', () => ({ execFileSync: vi.fn(), execSync: vi.fn() }));

describe('publish workflow plan', () => {
  it('commits synced data changes even when the CLI version is already published', () => {
    const plan = getPublishPlan({
      cliVersion: '6.4.4',
      oldVersion: '6.4.4',
      existingVersion: '6.4.4',
      existingGitTag: true,
      existingGithubRelease: true,
      changedFiles: new Set(['data/v5.json']),
    });

    expect(plan.shouldCommit).toBe(true);
    expect(plan.shouldPublish).toBe(false);
    expect(plan.shouldTag).toBe(false);
    expect(plan.shouldRelease).toBe(false);
    expect(plan.shouldSkip).toBe(false);
  });

  it('skips when the published CLI version has no local changes', () => {
    const plan = getPublishPlan({
      cliVersion: '6.4.4',
      oldVersion: '6.4.4',
      existingVersion: '6.4.4',
      existingGitTag: true,
      existingGithubRelease: true,
      changedFiles: new Set(),
    });

    expect(plan.shouldCommit).toBe(false);
    expect(plan.shouldPublish).toBe(false);
    expect(plan.shouldTag).toBe(false);
    expect(plan.shouldRelease).toBe(false);
    expect(plan.shouldSkip).toBe(true);
  });

  it('recovers a missing git tag and GitHub Release even when npm is already published', () => {
    const plan = getPublishPlan({
      cliVersion: '6.4.4',
      oldVersion: '6.4.4',
      existingVersion: '6.4.4',
      existingGitTag: false,
      existingGithubRelease: false,
      changedFiles: new Set(),
    });

    expect(plan.shouldCommit).toBe(false);
    expect(plan.shouldPublish).toBe(false);
    expect(plan.shouldTag).toBe(true);
    expect(plan.shouldRelease).toBe(true);
    expect(plan.shouldSkip).toBe(false);
  });

  it('recovers tag, release, and npm publish when package version already changed but publish failed', () => {
    const plan = getPublishPlan({
      cliVersion: '6.4.4',
      oldVersion: '6.4.4',
      existingVersion: null,
      existingGitTag: false,
      existingGithubRelease: false,
      changedFiles: new Set(),
    });

    expect(plan.shouldCommit).toBe(false);
    expect(plan.shouldPublish).toBe(true);
    expect(plan.shouldTag).toBe(true);
    expect(plan.shouldRelease).toBe(true);
    expect(plan.shouldSkip).toBe(false);
  });

  it('defaults omitted tag and release state to recovery when publish is needed', () => {
    const plan = getPublishPlan({
      cliVersion: '6.4.4',
      oldVersion: '6.4.4',
      existingVersion: null,
      changedFiles: new Set(),
    });

    expect(plan.shouldTag).toBe(true);
    expect(plan.shouldRelease).toBe(true);
  });

  it('only classifies missing GitHub releases as recoverable lookup misses', () => {
    expect(isGithubReleaseNotFoundError(new Error('release not found'))).toBe(true);
    expect(isGithubReleaseNotFoundError({ stderr: Buffer.from('HTTP 404: Not Found') })).toBe(true);
    expect(isGithubReleaseNotFoundError(new Error('HTTP 401: Bad credentials'))).toBe(false);
    expect(isGithubReleaseNotFoundError({ stderr: Buffer.from('sh: gh: command not found') })).toBe(false);
  });

  it('only classifies npm not-found errors as unpublished packages', () => {
    expect(isNpmPackageNotFoundError({ stderr: Buffer.from('npm ERR! code E404\nnpm ERR! 404 Not Found') })).toBe(true);
    expect(isNpmPackageNotFoundError(new Error('No match found for version 6.4.4'))).toBe(true);
    expect(isNpmPackageNotFoundError(new Error('network timeout'))).toBe(false);
    expect(isNpmPackageNotFoundError(new Error('npm ERR! code E401'))).toBe(false);
  });

  it('publishes to npm before creating a GitHub Release', () => {
    const steps = getPublishSteps({
      shouldCommit: true,
      shouldPublish: true,
      shouldTag: true,
      shouldRelease: true,
      shouldSkip: false,
    });

    expect(steps.slice(-3)).toEqual(['publish', 'verify', 'release']);
  });

  it('keeps publish before release during recovery without a commit', () => {
    const steps = getPublishSteps({
      shouldCommit: false,
      shouldPublish: true,
      shouldTag: false,
      shouldRelease: true,
      shouldSkip: false,
    });

    expect(steps).toEqual(['publish', 'verify', 'release']);
  });

  it('pushes a recovered tag before creating a missing release when npm is already published', () => {
    const steps = getPublishSteps({
      shouldCommit: false,
      shouldPublish: false,
      shouldTag: true,
      shouldRelease: true,
      shouldSkip: false,
    });

    expect(steps).toEqual(['tag', 'push', 'verify', 'release']);
  });

  it('rechecks npm before completing a release without republishing the tagged package', () => {
    const plan = getPublishPlan({
      cliVersion: '6.4.4', oldVersion: '6.4.4', existingVersion: '6.4.4',
      existingGitTag: true, existingGithubRelease: false, changedFiles: new Set(),
    });
    expect(getPublishSteps(plan)).toEqual(['verify', 'release']);
  });
});

describe('npm publication visibility', () => {
  const version = '6.7.5';
  const tarball = 'https://registry.npmjs.org/@ant-design/cli/-/cli-6.7.5.tgz';
  const manifest = { name: '@ant-design/cli', version, dist: { tarball } };
  const request = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.resetAllMocks();
    vi.useFakeTimers();
    vi.stubGlobal('fetch', request.mockReset());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('recovers only the specified GitHub release after checking npm, without changing latest', async () => {
    vi.mocked(execFileSync)
      .mockImplementationOnce(() => { throw new Error('release not found'); })
      .mockReturnValueOnce('abc refs/tags/v6.7.5');
    request.mockResolvedValueOnce(Response.json(manifest)).mockResolvedValueOnce(new Response('x'));
    await recoverRelease(version, '## 6.7.6\nNewer notes\n## 6.7.5\nOriginal notes');
    expect(request).toHaveBeenLastCalledWith(tarball, expect.anything());
    expect(vi.mocked(execFileSync).mock.calls.map(([cmd, args]) => [cmd, args])).toEqual([
      ['gh', ['release', 'view', 'v6.7.5']],
      ['git', ['ls-remote', '--tags', 'origin', 'refs/tags/v6.7.5']],
      ['gh', ['release', 'create', 'v6.7.5', '--title', 'v6.7.5', '--verify-tag', '--notes-file', '-', '--latest=false']],
    ]);
    expect(vi.mocked(execFileSync).mock.calls.at(-1)?.[2]).toMatchObject({ input: 'Original notes' });
    expect(execSync).not.toHaveBeenCalled();
  });

  it('does not publish or create a tag for an invalid, completed or untagged recovery', async () => {
    await expect(recoverRelease('latest', '')).rejects.toThrow(/Invalid/);
    await recoverRelease(version, '');
    expect(execFileSync).toHaveBeenCalledTimes(1);
    vi.mocked(execFileSync)
      .mockImplementationOnce(() => { throw new Error('release not found'); })
      .mockReturnValueOnce('');
    await expect(recoverRelease(version, '')).rejects.toThrow(/tag/);
    expect(request).not.toHaveBeenCalled();
    expect(execFileSync).toHaveBeenCalledTimes(3);
    expect(execSync).not.toHaveBeenCalled();
  });

  it('waits for both the exact manifest and a readable tarball', async () => {
    request
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(Response.json(manifest))
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(Response.json(manifest))
      .mockResolvedValueOnce(new Response('x'));
    const ready = waitForNpmPublication(version);
    await vi.runAllTimersAsync();
    await ready;
    const url = 'https://registry.npmjs.org/@ant-design%2fcli/6.7.5';
    expect(request.mock.calls.map(([input]) => input)).toEqual([url, url, tarball, url, tarball]);
    expect(request.mock.calls[2][1]?.headers).toEqual({ Range: 'bytes=0-0' });
  });

  it('stops waiting when a version stays unavailable', async () => {
    request.mockResolvedValue(new Response(null, { status: 404 }));
    const started = Date.now();
    const timeout = expect(waitForNpmPublication(version)).rejects.toThrow(/Timed out.*6\.7\.5/);
    await vi.runAllTimersAsync();
    await timeout;
    expect(Date.now() - started).toBe(10 * 60_000);
  });

  it('fails immediately on a registry error or mismatched metadata', async () => {
    request.mockResolvedValueOnce(new Response(null, { status: 403 }));
    await expect(waitForNpmPublication(version)).rejects.toThrow(/403/);
    request.mockResolvedValueOnce(Response.json({ ...manifest, version: '6.7.4' }));
    await expect(waitForNpmPublication(version)).rejects.toThrow(/6\.7\.5/);
    request.mockResolvedValueOnce(Response.json({ ...manifest, dist: { tarball: tarball.replace(version, '6.7.4') } }));
    await expect(waitForNpmPublication(version)).rejects.toThrow(/6\.7\.5/);
    expect(request).toHaveBeenCalledTimes(3);
  });

  it('rejects an empty tarball even after a successful response', async () => {
    request.mockResolvedValueOnce(Response.json(manifest)).mockResolvedValueOnce(new Response(null));
    await expect(waitForNpmPublication(version)).rejects.toThrow(/Empty npm tarball/);
  });
});
