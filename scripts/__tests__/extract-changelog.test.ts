import { describe, expect, it } from 'vitest';
import { extractReleaseNotes } from '../extract-changelog.js';

const changelog = `# Changelog
## [6.7.4](https://example.org/compare/v6.7.3...v6.7.4)
Latest
## [6.7.3](https://example.org/compare/v6.7.3-beta.0...v6.7.3)
### Fixes
- Fixed a bug
## [6.7.3-beta.0](https://example.org/compare/v6.7.2...v6.7.3-beta.0)
Preview
## 6.7.2 (2026-01-01)
First release`;

describe('extractReleaseNotes', () => {
  it('matches the heading version and keeps nested headings', () => {
    expect(extractReleaseNotes(changelog, '6.7.3')).toBe('### Fixes\n- Fixed a bug');
    expect(extractReleaseNotes(changelog, '6.7.3-beta.0')).toBe('Preview');
    expect(extractReleaseNotes(changelog, '6.7.2')).toBe('First release');
  });

  it('rejects missing or empty entries without falling through to another version', () => {
    expect(() => extractReleaseNotes(changelog, '6.7')).toThrow(/6\.7/);
    expect(() => extractReleaseNotes('## 6.7.3\n\n## 6.7.2\nNotes', '6.7.3')).toThrow(/6\.7\.3/);
  });
});
