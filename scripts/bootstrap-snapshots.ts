#!/usr/bin/env node

/**
 * Bootstrap the latest patch of each minor series from a local antd repository.
 * Fetch tags first. Add --force to regenerate snapshots that already exist.
 * Usage: tsx scripts/bootstrap-snapshots.ts --antd-dir ~/Projects/ant-design --major 5
 */

import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { syncSnapshots } from './sync.js';

const { values } = parseArgs({
  options: {
    'antd-dir': { type: 'string' },
    major: { type: 'string' },
    force: { type: 'boolean' },
  },
});
if (!values['antd-dir'] || !values.major || !/^\d+$/.test(values.major)) {
  console.error('Usage: tsx scripts/bootstrap-snapshots.ts --antd-dir <path> --major <3|4|5|6> [--force]');
  process.exit(1);
}

const antdDir = path.resolve(values['antd-dir']);
const major = Number(values.major);
const tags = execFileSync('git', ['tag', '--list', `${major}.*`, '--sort=version:refname'], {
  cwd: antdDir,
  encoding: 'utf8',
}).split(/\r?\n/);

syncSnapshots(antdDir, path.join(import.meta.dirname, '..', 'data'), new Map([[major, tags]]), { force: values.force });
console.log(`Updated v${major} snapshots and data/versions.json.`);
