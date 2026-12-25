import type { Command } from 'commander';
import type { GlobalOptions } from '../types.js';
import { readdirSync } from 'node:fs';
import { execFile } from 'node:child_process';
import os from 'node:os';
import { basename, delimiter, dirname, isAbsolute, join, resolve, sep } from 'node:path';
import stringWidth from 'string-width';
import { output } from '../output/formatter.js';
import { readJson, type PackageJson } from '../utils/json.js';

export type EnvinfoValue = string | { version?: string; path?: string } | null;
export type EnvinfoData = Record<string, Record<string, EnvinfoValue>>;

export interface EnvResult {
  envinfo: EnvinfoData;
  dependencies: Record<string, string | null>;
  ecosystem: Record<string, string>;
  buildTools: Record<string, string>;
}

// Fixed version probes only. Never pass project paths or package names to a shell.
const tools: Record<string, Record<string, string[]>> = {
  Binaries: { Yarn: ['yarn'], npm: ['npm'], pnpm: ['pnpm'], bun: ['bun'], Deno: ['deno'] },
  Managers: { Cargo: ['cargo'], Homebrew: ['brew'], pip3: ['pip3'], RubyGems: ['gem'] },
  Utilities: {
    Make: ['make'], GCC: ['gcc'], Git: ['git'], Clang: ['clang'],
    FFmpeg: ['ffmpeg', '-version'], Curl: ['curl'], OpenSSL: ['openssl', 'version'],
  },
  Servers: { Apache: ['apachectl', '-v'] },
  IDEs: { VSCode: ['code'], 'Claude Code': ['claude'], Vim: ['vim'], Xcode: ['xcodebuild', '-version'] },
  Languages: { Bash: ['bash'], Perl: ['perl', '-v'], Python3: ['python3'], Ruby: ['ruby'], Rust: ['rustc'] },
  Databases: { SQLite: ['sqlite3'] },
};

function browserCommands(): Record<string, string[]> {
  if (os.platform() === 'darwin') {
    const app = (name: string) => ['plutil', '-extract', 'CFBundleShortVersionString', 'raw', '-o', '-',
      `/Applications/${name}.app/Contents/Info.plist`];
    return { Chrome: app('Google Chrome'), Firefox: app('Firefox'), Safari: app('Safari'), Edge: app('Microsoft Edge') };
  }
  if (os.platform() === 'win32') {
    return {
      Chrome: ['reg', 'query', 'HKCU\\Software\\Google\\Chrome\\BLBeacon', '/v', 'version'],
      Firefox: ['reg', 'query', 'HKLM\\Software\\Mozilla\\Mozilla Firefox', '/v', 'CurrentVersion'],
      Edge: ['reg', 'query', 'HKCU\\Software\\Microsoft\\Edge\\BLBeacon', '/v', 'version'],
    };
  }
  return { Chrome: ['google-chrome'], Firefox: ['firefox'], Edge: ['microsoft-edge'] };
}

export async function collectEnvinfo(cwd = process.cwd()): Promise<EnvinfoData> {
  const platform = os.platform();
  const nodeDir = dirname(process.execPath);
  const project = resolve(cwd);
  // npm and npx prepend project binaries to PATH. Only probe installed tools.
  const path = (process.env.PATH ?? '').split(delimiter).filter(dir =>
    isAbsolute(dir) && !dir.split(sep).includes('node_modules') &&
    dir !== project && !dir.startsWith(project + sep),
  ).join(delimiter);
  const env = {
    ...process.env, PATH: path, COREPACK_ENABLE_NETWORK: '0', COREPACK_ENABLE_AUTO_PIN: '0',
    YARN_IGNORE_PATH: '1', npm_config_offline: 'true', npm_config_update_notifier: 'false',
    // Keep cmd.exe from looking for npm.cmd in the project whose registry we're reading.
    NoDefaultCurrentDirectoryInExePath: '1',
  };

  function query(file: string, args: string[], dir = nodeDir): Promise<string> {
    if (!path) return Promise.resolve('');
    if (platform === 'win32' && ['npm', 'pnpm', 'yarn', 'code'].includes(file)) {
      args = ['/d', '/c', file, ...args];
      file = 'cmd.exe';
    }
    return new Promise(resolve => {
      execFile(file, args, { cwd: dir, env, encoding: 'utf8', timeout: 5000, windowsHide: true },
        (error, stdout) => resolve(error ? '' : stdout.trim()));
    });
  }

  async function toolVersion(category: string, [file, ...args]: string[]) {
    const output = await query(file, args.length ? args : ['--version']);
    const version = output.match(/\d+\.\d+(?:\.\d+)*(?:[-+][\w.-]+)?/)?.[0];
    if (!version) return;
    if (category === 'Browsers' || category === 'System') return { version };
    const path = (await query(platform === 'win32' ? 'where' : 'which', [file])).split(/\r?\n/)[0];
    return path ? { version, path } : { version };
  }

  const cpus = os.cpus();
  const gb = (n: number) => (n / 2 ** 30).toFixed(2);
  const shell = process.env.SHELL || process.env.ComSpec || '';
  const name = basename(shell);
  const knownShell = ['bash', 'zsh', 'fish', 'sh', 'ksh', 'tcsh'].find(file => file === name);
  const shellInfo = knownShell ? toolVersion('System', [knownShell]) : undefined;
  let system = `${os.type()} ${os.release()}`;
  if (platform === 'darwin') {
    const version = await query('sw_vers', ['-productVersion']);
    if (version) system = `macOS ${version}`;
  } else if (platform === 'linux') {
    system = await query('lsb_release', ['-ds']) || system;
  } else if (platform === 'win32') {
    system = os.version();
  }
  const result: EnvinfoData = {
    System: {
      OS: system,
      CPU: `(${cpus.length}) ${os.arch()} ${cpus[0]?.model ?? ''}`.trim(),
      Memory: `${gb(os.freemem())} GB / ${gb(os.totalmem())} GB`,
      Shell: shell ? { version: (await shellInfo)?.version ?? name, path: shell } : null,
    },
    Binaries: { Node: { version: process.versions.node, path: process.execPath } },
  };

  const registry = query('npm', ['config', 'get', 'registry'], cwd);
  const categories = { ...tools, Browsers: browserCommands() };
  const versions = await Promise.all(Object.entries(categories).flatMap(([category, commands]) =>
    Object.entries(commands).map(async ([name, command]) => ({
      category, name, info: await toolVersion(category, command),
    })),
  ));
  for (const { category, name, info } of versions) {
    if (info) (result[category] ??= {})[name] = info;
  }
  result.Binaries.Registry = await registry || null;
  return result;
}

const CORE_DEPS = ['antd', 'react', 'react-dom', 'dayjs', '@ant-design/cssinjs', '@ant-design/icons'];

export function collectDependencies(cwd: string): Record<string, string | null> {
  const result: Record<string, string | null> = {};
  for (const dep of CORE_DEPS) {
    const pkg = readJson<PackageJson>(join(cwd, 'node_modules', dep, 'package.json'));
    result[dep] = pkg?.version ?? null;
  }
  return result;
}

export function scanEcosystem(cwd: string): Record<string, string> {
  const result: Record<string, string> = {};
  const coreSet = new Set(CORE_DEPS);

  const nmDir = join(cwd, 'node_modules');
  for (const scope of ['@ant-design', '@rc-component']) {
    const scopeDir = join(nmDir, scope);
    let entries: string[];
    try {
      entries = readdirSync(scopeDir);
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (entry.startsWith('.')) continue;
      const fullName = `${scope}/${entry}`;
      if (coreSet.has(fullName)) continue;
      const pkg = readJson<PackageJson>(join(scopeDir, entry, 'package.json'));
      if (pkg?.version) result[fullName] = pkg.version;
    }
  }

  // rc-* packages
  try {
    const entries = readdirSync(nmDir);
    for (const entry of entries) {
      if (!entry.startsWith('rc-')) continue;
      const pkg = readJson<PackageJson>(join(nmDir, entry, 'package.json'));
      if (pkg?.version) result[entry] = pkg.version;
    }
  } catch { /* node_modules doesn't exist */ }

  return result;
}

const BUILD_TOOLS = [
  // Frameworks
  'umi', '@umijs/max', 'next', 'remix', 'gatsby', 'create-react-app', 'ice',
  'rax', 'taro', 'remax', 'modern-js',
  // Bundlers
  'webpack', 'vite', 'esbuild', 'rollup', '@rspack/core', 'turbopack', 'farm',
  // Compilers
  'typescript', '@babel/core', '@swc/core',
  // CSS
  'less', 'sass', 'tailwindcss', 'styled-components', 'postcss',
];

const ENVINFO_ORDER = ['System', 'Binaries', 'Managers', 'Utilities', 'Servers', 'IDEs', 'Languages', 'Databases', 'Browsers'];

export function collectBuildTools(cwd: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const tool of BUILD_TOOLS) {
    const pkg = readJson<PackageJson>(join(cwd, 'node_modules', tool, 'package.json'));
    if (pkg?.version) result[tool] = pkg.version;
  }
  return result;
}

/** Extract version string from EnvinfoValue (string or {version, path} object) */
function getDisplayValue(value: EnvinfoValue): string | null {
  if (value === null) return null;
  if (typeof value === 'string') return value;
  return value.version || null;
}

export function formatText(data: EnvResult): string {
  const lines: string[] = ['Environment', ''];

  const section = (title: string, entries: Record<string, EnvinfoValue>, showNull: boolean) => {
    const filtered = showNull
      ? Object.entries(entries)
      : Object.entries(entries).filter(([, v]) => getDisplayValue(v) !== null);
    if (filtered.length === 0) return;

    lines.push(`  ${title}:`);
    const maxKeyWidth = Math.max(...filtered.map(([k]) => stringWidth(k)));
    for (const [key, value] of filtered) {
      const display = getDisplayValue(value);
      const padded = key + ' '.repeat(maxKeyWidth - stringWidth(key) + 1);
      lines.push(`    ${padded} ${display ?? 'Not found'}`);
    }
    lines.push('');
  };

  for (const cat of ENVINFO_ORDER) {
    if (data.envinfo[cat]) {
      section(cat, data.envinfo[cat], false);
    }
  }

  section('Dependencies', data.dependencies, true);
  section('Ecosystem', data.ecosystem, false);
  section('Build Tools', data.buildTools, false);

  return lines.join('\n');
}

export function formatMarkdown(data: EnvResult): string {
  const lines: string[] = ['## Environment', ''];

  const table = (title: string, col1: string, col2: string, entries: Record<string, EnvinfoValue>, showNull: boolean) => {
    const filtered = showNull
      ? Object.entries(entries)
      : Object.entries(entries).filter(([, v]) => getDisplayValue(v) !== null);
    if (filtered.length === 0) return;

    lines.push(`### ${title}`, '');
    lines.push(`| ${col1} | ${col2} |`);
    lines.push('|------|---------|');
    for (const [key, value] of filtered) {
      const display = getDisplayValue(value);
      lines.push(`| ${key} | ${display ?? 'Not found'} |`);
    }
    lines.push('');
  };

  for (const cat of ENVINFO_ORDER) {
    if (data.envinfo[cat]) {
      table(cat, 'Item', 'Version', data.envinfo[cat], false);
    }
  }

  table('Dependencies', 'Package', 'Version', data.dependencies, true);
  table('Ecosystem', 'Package', 'Version', data.ecosystem, false);
  table('Build Tools', 'Package', 'Version', data.buildTools, false);

  return lines.join('\n');
}

/* v8 ignore start -- entry-point action; covered by e2e tests in cli.test.ts */
export function registerEnvCommand(program: Command): void {
  program
    .command('env [dir]')
    .description('Collect antd-related environment information for bug reporting')
    .action(async (dir?: string) => {
      const opts = program.opts<GlobalOptions>();
      const cwd = dir ? (isAbsolute(dir) ? dir : join(process.cwd(), dir)) : process.cwd();

      const data: EnvResult = {
        envinfo: await collectEnvinfo(cwd),
        dependencies: collectDependencies(cwd),
        ecosystem: scanEcosystem(cwd),
        buildTools: collectBuildTools(cwd),
      };

      if (opts.format === 'json') {
        output(data, 'json');
      } else if (opts.format === 'markdown') {
        console.log(formatMarkdown(data));
      } else {
        console.log(formatText(data));
      }
    });
}
/* v8 ignore stop */
