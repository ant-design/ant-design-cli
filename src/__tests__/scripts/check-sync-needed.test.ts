import { describe, expect, it } from 'vitest';
import { getLatestStableVersion, resolveSyncStatus } from '../../../scripts/check-sync-needed.js';

describe('check-sync-needed', () => {
  it('picks the latest stable version from npm view version output', () => {
    const output = [
      "antd@6.0.0 '6.0.0'",
      "antd@6.4.3 '6.4.3'",
      "antd@6.4.4 '6.4.4'",
    ].join('\n');

    expect(getLatestStableVersion(output)).toBe('6.4.4');
  });

  it('does not request sync when npm output includes all versions and local data is current', () => {
    const status = resolveSyncStatus({
      majors: [6],
      getLatestNpmVersion: () => '6.4.4',
      getLocalVersion: () => '6.4.4',
      isCliVersionPublished: () => true,
      gitTagExists: () => true,
      githubReleaseExists: () => true,
    });

    expect(status.needsSync).toBe(false);
    expect(status.needsPublish).toBe(false);
  });

  it('requests publish recovery when npm is published but tag or release is missing', () => {
    const status = resolveSyncStatus({
      majors: [6],
      getLatestNpmVersion: () => '6.4.4',
      getLocalVersion: () => '6.4.4',
      isCliVersionPublished: () => true,
      gitTagExists: () => false,
      githubReleaseExists: () => false,
    });

    expect(status.needsSync).toBe(false);
    expect(status.needsPublish).toBe(true);
  });

  it('recovers a published version before syncing a newer version', () => {
    const options = {
      majors: [6],
      getLatestNpmVersion: () => '6.4.5',
      getLocalVersion: () => '6.4.4',
      isCliVersionPublished: (v: string) => v === '6.4.4',
      gitTagExists: (v: string) => v === '6.4.4',
      githubReleaseExists: () => false,
    };
    expect(resolveSyncStatus(options)).toMatchObject({ needsSync: false, needsPublish: true });
    options.githubReleaseExists = () => true;
    expect(resolveSyncStatus(options)).toMatchObject({ needsSync: true, needsPublish: true });
  });

  it('allows sync when there is no published version to recover', () => {
    const status = resolveSyncStatus({
      majors: [6],
      getLatestNpmVersion: () => '6.4.5',
      getLocalVersion: () => '6.4.4',
      isCliVersionPublished: () => false,
      gitTagExists: () => {
        throw new Error('should not check git tag when sync is needed');
      },
      githubReleaseExists: () => {
        throw new Error('should not check GitHub Release when sync is needed');
      },
    });

    expect(status.needsSync).toBe(true);
    expect(status.needsPublish).toBe(true);
  });
});
