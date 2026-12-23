/**
 * Extract changelog section for a given version from CHANGELOG.md.
 * Usage: npx tsx scripts/extract-changelog.ts 6.3.4
 */

import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

export function extractReleaseNotes(content: string, version: string): string {
  for (const section of content.split(/^## /m).slice(1)) {
    const [heading, ...body] = section.split('\n');
    if (!heading.startsWith(`[${version}]`) && heading.split(/\s/, 1)[0] !== version) continue;
    const notes = body.join('\n').trim();
    if (notes) return notes;
    break;
  }
  throw new Error(`Missing or empty CHANGELOG.md section for ${version}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const version = process.argv[2];
  if (!version) {
    console.error('Usage: tsx scripts/extract-changelog.ts <version>');
    process.exit(1);
  }
  const content = fs.readFileSync('CHANGELOG.md', 'utf8');
  process.stdout.write(extractReleaseNotes(content, version) + '\n');
}
