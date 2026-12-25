import type { Command } from 'commander';
import type { GlobalOptions } from '../types.js';
import { localize } from '../types.js';
import { existsSync, lstatSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { execFileSync, type ExecFileSyncOptionsWithStringEncoding } from 'node:child_process';
import { dirname, extname, join, relative, resolve, sep } from 'node:path';
import { apiTables, loadMetadataForVersion } from '../data/loader.js';
import { detectVersion } from '../data/version.js';
import { formatTable, output } from '../output/formatter.js';
import {
  collectAntdImports,
  collectFiles,
  getComponentBySubpath,
  getJSXElementName,
  parseSourceFile,
  reportScanError,
  trackScopes,
  type SourceParser,
  SCAN_EXTENSIONS,
  SKIP_DIRS,
} from '../utils/scan.js';

export interface LintIssue {
  file: string;
  line: number;
  rule: string;
  severity: 'warning' | 'error';
  message: string;
}

interface SkippedFile {
  file: string;
  reason: 'read-error' | 'parse-error';
  message: string;
}

type LintCommandOptions = { only?: string; antdAlias?: string[]; diff?: boolean | string; staged?: boolean };
type LintTarget = { filePath: string; parseFilePath: string; readStaged?: (file: string) => string };

function getDeprecatedProps(store: ReturnType<typeof loadMetadataForVersion>, version: string) {
  const result = new Map<string, string>();
  for (const comp of store.components) {
    for (const [owner, props] of apiTables(comp, version)) {
      for (const p of props) {
        if (!p.deprecated) continue;
        const since = typeof p.deprecated === 'string' ? ` (since ${p.deprecated})` : '';
        const desc = p.description ? `. ${p.description}` : '';
        result.set(`${owner}.${p.name}`, `${owner} \`${p.name}\` is deprecated${since}${desc}`);
      }
    }
  }
  return result;
}

function extractDeprecatedNotice(source: string | undefined): string | undefined {
  const notice = source?.match(
    /:::warning\{\s*title\s*=\s*["']?(?:Deprecated Notice|废弃提示)["']?\s*\}\s*([\s\S]*?)\s*:::/,
  );
  return notice?.[1]?.replace(/\s+/g, ' ').trim();
}

export function getDeprecatedComponents(
  store: ReturnType<typeof loadMetadataForVersion>,
  lang: string,
): Map<string, string> {
  const result = new Map<string, string>();
  for (const comp of store.components) {
    const englishDetail = extractDeprecatedNotice(comp.whenToUse);
    const chineseDetail = extractDeprecatedNotice(comp.whenToUseZh);
    const englishMessage = englishDetail && `\`${comp.name}\` is deprecated. ${englishDetail}`;
    const chineseMessage = chineseDetail && `\`${comp.name}\` 已废弃。${chineseDetail}`;
    const fallbackMessage = englishMessage ?? chineseMessage;
    if (!fallbackMessage) continue;
    result.set(
      comp.name,
      localize(englishMessage ?? fallbackMessage, chineseMessage ?? fallbackMessage, lang),
    );
  }
  return result;
}

// --- AST helpers ---

function findAttr(attrs: any[], name: string): any | null {
  return attrs.find((a: any) => a.type === 'JSXAttribute' && a.name?.name === name) ?? null;
}

function hasAttr(attrs: any[], name: string): boolean {
  return findAttr(attrs, name) !== null;
}

function getStringAttrValue(attrs: any[], name: string): string | null {
  const a = findAttr(attrs, name);
  if (!a) return null;
  if (a.value?.type === 'Literal' && typeof a.value.value === 'string') {
    return a.value.value;
  }
  if (a.value?.type === 'JSXExpressionContainer' &&
      a.value.expression?.type === 'Literal' &&
      typeof a.value.expression.value === 'string') {
    return a.value.expression.value;
  }
  return null;
}

function isBooleanFalse(attrs: any[], name: string): boolean {
  const a = findAttr(attrs, name);
  if (!a) return false;
  return a.value?.type === 'JSXExpressionContainer' &&
    a.value.expression?.type === 'Literal' &&
    a.value.expression.value === false;
}

function hasEnabledAttr(attrs: any[], name: string): boolean {
  return hasAttr(attrs, name) && !isBooleanFalse(attrs, name);
}

function isObjectExpression(attrs: any[], name: string): boolean {
  const a = findAttr(attrs, name);
  if (!a) return false;
  return a.value?.type === 'JSXExpressionContainer' &&
    a.value.expression?.type === 'ObjectExpression';
}

function getObjectExpressionKeys(attrs: any[], name: string): string[] {
  const a = findAttr(attrs, name);
  /* v8 ignore next -- guarded by isObjectExpression() check at every call site */
  if (!a) return [];
  if (a.value?.type === 'JSXExpressionContainer' &&
      a.value.expression?.type === 'ObjectExpression') {
    return a.value.expression.properties
      .filter((p: any) => p.type === 'Property' && p.key)
      .map((p: any) => p.key.name || p.key.value)
      .filter(Boolean);
  }
  /* v8 ignore start -- unreachable: all ObjectExpression cases handled above */
  return [];
}
/* v8 ignore stop */

function getMemberPath(node: any): string[] {
  if (!node) return [];
  if (node.type === 'Identifier') return [node.name];
  if (node.type === 'ChainExpression') return getMemberPath(node.expression);
  if (node.type === 'MemberExpression' || node.type === 'OptionalMemberExpression') {
    const objectPath = getMemberPath(node.object);
    if (objectPath.length === 0) return [];
    let propertyName: string | undefined;
    if (node.property?.type === 'Identifier' && !node.computed) {
      propertyName = node.property.name;
    } else if (node.property?.type === 'Literal' && typeof node.property.value === 'string') {
      propertyName = node.property.value;
    }
    return propertyName ? [...objectPath, propertyName] : [];
  }
  return [];
}

const STATIC_FEEDBACK_METHODS: Record<string, string[]> = {
  message: ['open', 'success', 'error', 'info', 'warning', 'warn', 'loading'],
  notification: ['open', 'success', 'error', 'info', 'warning', 'warn'],
  Modal: ['confirm', 'info', 'success', 'error', 'warning', 'warn'],
};

/** Create a stateful offset-to-line converter that exploits monotonically increasing offsets. */
function createLineMapper(source: string): (offset: number) => number {
  let lastOffset = 0;
  let lastLine = 1;
  return (offset: number) => {
    /* v8 ignore next 4 -- defensive: AST visitor offsets are monotonically increasing */
    if (offset < lastOffset) {
      lastOffset = 0;
      lastLine = 1;
    }
    for (let i = lastOffset; i < offset && i < source.length; i++) {
      if (source[i] === '\n') lastLine++;
    }
    lastOffset = offset;
    return lastLine;
  };
}

function normalizeAntdAliases(antdAliases?: string[]): string[] {
  const normalized = (antdAliases ?? [])
    .flatMap((source) => source.split(','))
    .map((source) => source.trim())
    .filter(Boolean);

  return Array.from(new Set(['antd', ...normalized])).sort((a, b) => b.length - a.length);
}

function isLocalePath(source: string, antdAliases: string[]): boolean {
  return antdAliases.some(
    (alias) =>
      source.startsWith(`${alias}/locale/`) ||
      source.startsWith(`${alias}/es/locale/`) ||
      source.startsWith(`${alias}/lib/locale/`),
  );
}

const MODULE_EXTENSIONS = new Set(['js', 'jsx', 'ts', 'tsx', 'mjs', 'cjs', 'mts', 'cts']);

// A source like `antd/dist/reset.css` resolves to a bundler asset with only a
// default export, so the default/namespace-import performance rule can't apply.
// Bare specifiers and extensionless subpaths (`antd`, `antd/es/button`) have no
// extension and are treated as modules.
function isNonModuleSource(source: string): boolean {
  const match = /\.([^./]+)$/.exec(source);
  if (!match) return false;
  return !MODULE_EXTENSIONS.has(match[1].toLowerCase());
}

function mayContainAntdAlias(content: string, antdAliases: string[]): boolean {
  return antdAliases.some((antdAlias) => content.includes(antdAlias));
}

function collectAntdAlias(source: string, previous: string[]): string[] {
  return [...previous, source];
}

function execGit(cwd: string, args: string[]): string {
  const options: ExecFileSyncOptionsWithStringEncoding = {
    cwd, encoding: 'utf-8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024,
  };
  try {
    return execFileSync('git', args, options);
  } catch (error) {
    const stderr = typeof (error as { stderr?: unknown }).stderr === 'string'
      ? (error as { stderr: string }).stderr.trim()
      : '';
    throw new Error(stderr || (error instanceof Error ? error.message : 'git command failed'));
  }
}

function getGitTarget(targetPath: string, roots: Map<string, string>, staged?: boolean): { repoRoot: string; pathspec: string } {
  const absoluteTarget = resolve(targetPath);
  const stat = statSync(absoluteTarget, { throwIfNoEntry: false });
  if (!stat && !staged) {
    throw new Error(`Lint target not found: ${targetPath}`);
  }
  // A staged file and its parent directories may no longer exist on disk.
  let directory = stat?.isDirectory() ? absoluteTarget : dirname(absoluteTarget);
  while (!existsSync(directory) && directory !== dirname(directory)) directory = dirname(directory);
  const cwd = realpathSync(directory);
  if (staged && cwd !== directory) {
    // Prefer indexed regular files (mode 100xxx) over replacement directory symlinks.
    // An indexed symlink itself (120000) still acts as a directory alias.
    let parent = lstatSync(directory).isSymbolicLink() ? dirname(directory) : directory;
    while (parent !== dirname(parent) && !existsSync(join(parent, '.git'))) parent = dirname(parent);
    if (existsSync(join(parent, '.git'))) {
      const pathspec = getPathspec(parent, absoluteTarget);
      const entries = execGit(parent, ['--literal-pathspecs', 'ls-files', '--stage', '-z', '--', pathspec]);
      if (entries.split('\0').some(entry => entry.startsWith('100'))) {
        return { repoRoot: realpathSync(parent), pathspec };
      }
    }
  }
  const repoRoot = roots.get(cwd) ?? execGit(cwd, ['rev-parse', '--show-toplevel']).trim();
  roots.set(cwd, repoRoot);
  const pathspec = getPathspec(repoRoot, join(cwd, relative(directory, absoluteTarget)));
  if (!stat) {
    execGit(repoRoot, ['--literal-pathspecs', 'ls-files', '--error-unmatch', '--', pathspec]);
  }
  return { repoRoot, pathspec };
}

function getPathspec(repoRoot: string, targetPath: string): string {
  const rel = relative(repoRoot, resolve(targetPath));
  return rel === '' ? '.' : rel.split(sep).join('/');
}

function stagedReader(root: string, files: string[]): (file: string) => string {
  const spec = (file: string) => `:./${getPathspec(root, file)}`;
  const contents = new Map<string, string>();
  try {
    const data = execFileSync('git', ['cat-file', '--batch=%(objectsize)', '-z'], {
      cwd: root, input: files.map(spec).join('\0') + '\0', stdio: 'pipe', maxBuffer: 64 * 1024 * 1024,
    });
    // Git prefixes each blob with its byte length and terminates it with LF.
    let offset = 0;
    for (const file of files) {
      const start = data.indexOf(10, offset) + 1;
      const end = start + Number(data.toString('ascii', offset, start - 1));
      if (!start || data[end] !== 10) throw new Error(`Invalid blob for ${file}`);
      contents.set(file, data.toString('utf8', start, end));
      offset = end + 1;
    }
    return (file) => contents.get(file)!;
  } catch {
    // Older Git versions lack -z and large batches can exceed the buffer.
    return (file) => execGit(root, ['cat-file', 'blob', spec(file)]);
  }
}

function isLintableSource(filePath: string, gitPath: string, staged?: boolean): boolean {
  if (!SCAN_EXTENSIONS.has(extname(filePath))) return false;
  if (gitPath.split('/').some((segment) => SKIP_DIRS.has(segment) || segment.startsWith('.umi'))) return false;
  if (staged) return true;
  if (!existsSync(filePath)) return false;
  try {
    return statSync(filePath).isFile();
  /* v8 ignore start -- defensive: the file may change between existsSync and statSync */
  } catch {
    return false;
  }
  /* v8 ignore stop */
}

function resolveDiffBase(repoRoot: string, diff: boolean | string | undefined): string {
  if (typeof diff === 'string' && diff.trim()) {
    const requested = diff.trim();
    try {
      return execGit(repoRoot, ['merge-base', requested, 'HEAD']).trim() || requested;
    } catch {
      return requested;
    }
  }

  try {
    return execGit(repoRoot, ['merge-base', 'origin/main', 'HEAD']).trim();
  } catch {
    return 'HEAD';
  }
}

function collectGitFiles(repoRoot: string, pathspec: string, opts: LintCommandOptions, bases: Map<string, string>): string[] {
  const base = bases.get(repoRoot) ?? (opts.staged ? '--cached' : resolveDiffBase(repoRoot, opts.diff));
  bases.set(repoRoot, base);
  const args = ['--literal-pathspecs', 'diff', '--name-only', '-z', '--diff-filter=ACMR', base, '--', pathspec];

  return execGit(repoRoot, args)
    .split('\0')
    .filter(Boolean)
    .filter((file) => isLintableSource(join(repoRoot, file), file, opts.staged))
    .map((file) => join(repoRoot, file));
}

/** Resolve a stable real path for dedupe; fall back to resolve() when realpath fails. */
export function realpathOrResolve(file: string): string {
  try {
    return realpathSync(file);
  } catch {
    return resolve(file);
  }
}

function lintFile(
  { filePath, parseFilePath, readStaged }: LintTarget,
  parser: SourceParser,
  deprecatedMap: Map<string, string>,
  deprecatedComponents: Map<string, string>,
  componentBySubpath: Map<string, string>,
  antdAliases: string[],
  antdMajor: number,
  only?: string,
): { issues: LintIssue[]; skipped?: SkippedFile } {
  let content: string;
  try {
    content = readStaged ? readStaged(filePath) : readFileSync(filePath, 'utf-8');
    /* v8 ignore start -- fs read error */
  } catch (error) {
    return {
      issues: [],
      skipped: {
        file: filePath,
        reason: 'read-error',
        message: error instanceof Error ? error.message : 'Failed to read file',
      },
    };
  }
  /* v8 ignore stop */

  // Fast pre-check: skip files that don't reference configured antd aliases
  if (!mayContainAntdAlias(content, antdAliases)) return { issues: [] };

  // parseFilePath keeps the real extension when filePath is a differently-named symlink
  const result = parseSourceFile(parser, parseFilePath, content);
  if (result.errors.length > 0) {
    return {
      issues: [],
      skipped: {
        file: filePath,
        reason: 'parse-error',
        message: result.errors[0]?.message ?? 'Failed to parse file',
      },
    };
  }

  const issues: LintIssue[] = [];
  const {
    antdImportLocals,
    antdRootImportLocals,
    nonNamedImports,
  } = collectAntdImports(result.program, componentBySubpath, antdAliases);
  const offsetToLine = createLineMapper(content);
  const enableV5UsageRules = antdMajor >= 5;

  const lineOf = (node: any): number => {
    if (typeof node.start === 'number') return offsetToLine(node.start);
    /* v8 ignore next -- oxc-parser always emits numeric start offsets; loc fallback is defensive */
    return node.loc?.start?.line ?? 0;
  };

  const report = (rule: string, severity: LintIssue['severity'], line: number, message: string) => {
    issues.push({ file: filePath, line, rule, severity, message });
  };

  // Track JSX ancestor stack for context-aware rules (e.g. Checkbox inside Checkbox.Group)
  const jsxAncestorStack: string[] = [];
  const isInsideComponent = (name: string): boolean => jsxAncestorStack.includes(name);

  // Track namespace/default import usage for performance rule suggestions
  const pendingPerformanceIssues = (!only || only === 'performance')
    ? nonNamedImports
      .filter(({ source }) => !isLocalePath(source, antdAliases) && !isNonModuleSource(source))
      .map(({ node, ...item }) => ({ line: lineOf(node), ...item }))
    : [];
  const namespaceMemberUsage = new Map(
    pendingPerformanceIssues.map((item) => [item.localName, new Set<string>()]),
  );
  const { isShadowed, scopeVisitors } = trackScopes(result.program, parser);

  const resolveCanonicalComponent = (
    compName: string,
  ): { root: string; full: string } | null => {
    const [localRoot, ...members] = compName.split('.');
    if (!localRoot || isShadowed(localRoot)) return null;

    const importedRoot = antdImportLocals.get(localRoot);
    if (importedRoot) {
      return { root: importedRoot, full: [importedRoot, ...members].join('.') };
    }
    if (antdRootImportLocals.has(localRoot) && members.length > 0) {
      return { root: members[0], full: members.join('.') };
    }
    return null;
  };

  const visitor = new parser.Visitor({
    ...scopeVisitors,
    JSXElement(node: any) {
      const elName = getJSXElementName(node.openingElement?.name);
      jsxAncestorStack.push(resolveCanonicalComponent(elName)?.full ?? '');
    },
    'JSXElement:exit'() {
      jsxAncestorStack.pop();
    },

    CallExpression(node: any) {
      if (only && only !== 'usage') return;
      if (!enableV5UsageRules) return;

      const path = getMemberPath(node.callee);
      if (path.length < 2) return;
      const method = path.at(-1)!;
      const api = resolveCanonicalComponent(path.slice(0, -1).join('.'))?.full;
      if (api && STATIC_FEEDBACK_METHODS[api]?.includes(method)) {
        report('usage', 'warning', lineOf(node), `Static antd feedback API \`${path.join('.')}\` cannot consume ConfigProvider context. Use App.useApp() instead.`);
      }
    },

    JSXOpeningElement(node: any) {
      const localName = getJSXElementName(node.name);
      if (!localName || (node.name.type === 'JSXIdentifier' && /^[a-z]/.test(localName))) return;
      const canonicalComponent = resolveCanonicalComponent(localName);
      const compName = canonicalComponent?.full;
      const attrs = node.attributes || [];
      const line = lineOf(node);

      // Collect member usage from namespace/default imports (e.g. <Antd.Button />)
      if (localName.includes('.')) {
        const [obj, prop] = localName.split('.');
        if (obj && prop && !isShadowed(obj)) {
          const members = namespaceMemberUsage.get(obj);
          if (members) members.add(prop);
        }
      }

      // --- Deprecated checks ---
      if (!only || only === 'deprecated') {
        if (canonicalComponent?.full === 'BackTop') {
          report('deprecated', 'warning', line, '`BackTop` is deprecated, use `FloatButton.BackTop` instead');
        }
        if (canonicalComponent?.full === 'Button.Group') {
          report('deprecated', 'warning', line, '`Button.Group` is deprecated, use `Space.Compact` instead');
        }
        if (canonicalComponent?.full === 'Input.Group') {
          report('deprecated', 'warning', line, '`Input.Group` is deprecated, use `Space.Compact` instead');
        }

        if (canonicalComponent) {
          const componentNotice = deprecatedComponents.get(canonicalComponent.root);
          if (componentNotice) {
            report('deprecated', 'warning', line, componentNotice);
          }
          for (const attr of attrs) {
            if (attr.type !== 'JSXAttribute') continue;
            const message = deprecatedMap.get(`${canonicalComponent.full}.${attr.name?.name}`);
            if (message) report('deprecated', 'warning', lineOf(attr) || line, message);
          }
        }
      }

      // --- Accessibility checks ---
      if (!only || only === 'a11y') {
        if (compName === 'Image') {
          if (!hasAttr(attrs, 'alt')) {
            report('a11y', 'warning', line, 'Image component is missing `alt` prop for accessibility');
          }
        }

        if (localName.endsWith('Icon') && hasAttr(attrs, 'onClick') && !hasAttr(attrs, 'aria-label')) {
          report('a11y', 'warning', line, 'Clickable icon should have `aria-label` for screen readers');
        }
      }

      // --- Usage checks ---
      if (!only || only === 'usage') {
        if (compName === 'Form.Item') {
          if (hasEnabledAttr(attrs, 'shouldUpdate') && hasAttr(attrs, 'dependencies')) {
            report('usage', 'warning', line, '`shouldUpdate` and `dependencies` should not be used together on Form.Item');
          }
        }

        if (compName === 'Button') {
          if (hasEnabledAttr(attrs, 'ghost')) {
            const typeVal = getStringAttrValue(attrs, 'type');
            if (typeVal === 'link' || typeVal === 'text') {
              report('usage', 'warning', line, 'Button `ghost` prop cannot be used with `type="link"` or `type="text"`');
            }
          }
        }

        if (compName === 'Checkbox') {
          if (hasAttr(attrs, 'value') && !isInsideComponent('Checkbox.Group')) {
            report('usage', 'warning', line, 'Checkbox `value` is not a valid prop outside Checkbox.Group, did you mean `checked`?');
          }
        }

        if (compName === 'Divider') {
          const typeVal = getStringAttrValue(attrs, 'type');
          if (typeVal === 'vertical' && (!node.selfClosing || hasAttr(attrs, 'children'))) {
            report('usage', 'warning', line, 'Divider `children` are not supported in `type="vertical"` mode');
          }
        }

        if (compName === 'Select') {
          if (hasAttr(attrs, 'maxCount')) {
            const modeVal = getStringAttrValue(attrs, 'mode');
            if (modeVal !== 'multiple' && modeVal !== 'tags') {
              report('usage', 'warning', line, 'Select `maxCount` only works with `mode="multiple"` or `mode="tags"`');
            }
          }
        }

        if (compName === 'Menu') {
          if (hasAttr(attrs, 'inlineCollapsed')) {
            const modeVal = getStringAttrValue(attrs, 'mode');
            if (modeVal !== 'inline') {
              report('usage', 'warning', line, 'Menu `inlineCollapsed` should only be used with `mode="inline"`');
            }
          }
        }

        if (compName === 'QRCode') {
          if (!hasAttr(attrs, 'value')) {
            report('usage', 'warning', line, 'QRCode is missing required `value` prop');
          }
        }

        if (compName === 'Typography.Link') {
          if (isObjectExpression(attrs, 'ellipsis')) {
            report('usage', 'warning', line, 'Typography.Link `ellipsis` only supports boolean value, not object config');
          }
        }

        if (compName === 'Typography.Text') {
          if (isObjectExpression(attrs, 'ellipsis')) {
            const keys = getObjectExpressionKeys(attrs, 'ellipsis');
            if (keys.includes('expandable') || keys.includes('rows')) {
              report('usage', 'warning', line, 'Typography.Text `ellipsis` does not support `expandable` or `rows`');
            }
          }
        }

        if (compName === 'Radio') {
          if (hasAttr(attrs, 'optionType') && !isInsideComponent('Radio.Group')) {
            report('usage', 'warning', line, '`optionType` is only supported on Radio.Group, not Radio');
          }
        }

        if (compName === 'TreeSelect') {
          if (isBooleanFalse(attrs, 'multiple') && hasEnabledAttr(attrs, 'treeCheckable')) {
            report('usage', 'warning', line, 'TreeSelect `multiple={false}` is ignored when `treeCheckable` is true');
          }
        }

        if (enableV5UsageRules && (compName === 'Upload' || compName === 'Upload.Dragger')) {
          if (hasAttr(attrs, 'fileList') && hasAttr(attrs, 'defaultFileList')) {
            report('usage', 'warning', line, 'Upload should not use both controlled `fileList` and uncontrolled `defaultFileList`');
          } else if (hasAttr(attrs, 'fileList') && !hasAttr(attrs, 'onChange')) {
            report('usage', 'warning', line, 'Upload with controlled `fileList` should provide `onChange`');
          }
        }

        if (enableV5UsageRules) {
          if (compName === 'Select.Option') {
            report('usage', 'warning', line, 'Select.Option children are not recommended in antd v5+. Use the `options` prop instead.');
          }
          if (compName === 'Select.OptGroup') {
            report('usage', 'warning', line, 'Select.OptGroup children are not recommended in antd v5+. Use grouped `options` instead.');
          }
        }
      }

      // --- Performance checks ---
      if (!only || only === 'performance') {
        if (compName === 'Select' || compName === 'TreeSelect') {
          if (isBooleanFalse(attrs, 'virtual')) {
            report('performance', 'warning', line, 'Disabling `virtual` scroll on Select may cause performance issues with large datasets');
          }
        }
      }
    },
  });
  visitor.visit(result.program);

  // Process deferred performance issues with actual member usage
  for (const pending of pendingPerformanceIssues) {
    const usedMembers = namespaceMemberUsage.get(pending.localName);
    const memberList = usedMembers?.size ? [...usedMembers].join(', ') : '';
    const importKind = pending.kind === 'namespace' ? 'wildcard' : 'default';
    const suggestion = memberList
      ? `Use named imports: \`import { ${memberList} } from '${pending.source}'\``
      : 'Use named imports instead';
    report('performance', 'error', pending.line, `Avoid ${importKind} import from ${pending.source}. ${suggestion}`);
  }

  return { issues };
}

function printSkippedFiles(skippedFiles: SkippedFile[]): void {
  for (const skipped of skippedFiles) {
    console.log(`  - ${skipped.file} [${skipped.reason}] ${skipped.message}`);
  }
}

export function registerLintCommand(program: Command): void {
  program
    .command('lint [targets...]')
    .description('Check antd usage against best practices')
    .option('--only <category>', 'Only check specific category (deprecated, a11y, usage, performance)')
    .option('--antd-alias <source>', 'Treat additional package names as aliases of antd imports', collectAntdAlias, [])
    .option('--diff [base]', 'Only lint files changed from a git diff base (default: origin/main, fallback: HEAD)')
    .option('--staged', 'Only lint staged git files')
    .action(async (targets: string[], cmdOpts: LintCommandOptions) => {
      const opts = program.opts<GlobalOptions>();
      if (cmdOpts.diff && cmdOpts.staged) {
        return reportScanError('--diff and --staged cannot be used together', opts.format);
      }
      if (cmdOpts.only !== undefined && !['deprecated', 'a11y', 'usage', 'performance'].includes(cmdOpts.only)) {
        return reportScanError(`Invalid --only category '${cmdOpts.only}'. Expected deprecated, a11y, usage or performance.`, opts.format);
      }

      const files: LintTarget[] = [];
      try {
        const groups = new Map<string | undefined, Map<string, LintTarget>>();
        const gitRoots = new Map<string, string>();
        const diffBases = new Map<string, string>();
        for (const targetPath of targets.length ? targets : ['.']) {
          const git = cmdOpts.staged || cmdOpts.diff ? getGitTarget(targetPath, gitRoots, cmdOpts.staged) : undefined;
          if (!git && !existsSync(resolve(targetPath))) {
            throw new Error(`Lint target not found: ${targetPath}`);
          }
          const next = git ? collectGitFiles(git.repoRoot, git.pathspec, cmdOpts, diffBases) : collectFiles(targetPath);
          const stagedRoot = cmdOpts.staged ? git?.repoRoot : undefined;
          const seen = groups.get(stagedRoot) ?? new Map<string, LintTarget>();
          groups.set(stagedRoot, seen);
          for (const filePath of next) {
            const parseFilePath = stagedRoot ? filePath : realpathOrResolve(filePath);
            if (seen.has(parseFilePath)) continue;
            const file = { filePath, parseFilePath };
            seen.set(parseFilePath, file);
            files.push(file);
          }
        }
        for (const [root, group] of groups) {
          if (!root || !group.size) continue;
          const readStaged = stagedReader(root, [...group.keys()]);
          for (const file of group.values()) file.readStaged = readStaged;
        }
      } catch (error) {
        return reportScanError(error, opts.format);
      }

      const parser = await import('oxc-parser');
      const versionInfo = detectVersion(opts.version);
      const store = loadMetadataForVersion(versionInfo.version);
      const deprecatedMap = getDeprecatedProps(store, versionInfo.version);
      const deprecatedComponents = getDeprecatedComponents(store, opts.lang);
      const componentBySubpath = getComponentBySubpath(store);
      const antdAliases = normalizeAntdAliases(cmdOpts.antdAlias);
      const antdMajor = parseInt(versionInfo.majorVersion.slice(1), 10);
      const allIssues: LintIssue[] = [];
      const skippedFiles: SkippedFile[] = [];

      for (const file of files) {
        const result = lintFile(file, parser, deprecatedMap, deprecatedComponents, componentBySubpath, antdAliases, antdMajor, cmdOpts.only);
        allIssues.push(...result.issues);
        if (result.skipped) skippedFiles.push(result.skipped);
      }

      const summary = {
        total: allIssues.length,
        deprecated: allIssues.filter((i) => i.rule === 'deprecated').length,
        a11y: allIssues.filter((i) => i.rule === 'a11y').length,
        usage: allIssues.filter((i) => i.rule === 'usage').length,
        performance: allIssues.filter((i) => i.rule === 'performance').length,
        skipped: skippedFiles.length,
      };

      if (opts.format === 'json') {
        output({ issues: allIssues, skippedFiles, partial: skippedFiles.length > 0, summary }, 'json');
        return;
      }

      const summaryParts = [
        localize(`${summary.deprecated} deprecated`, `${summary.deprecated} 已废弃`, opts.lang),
        localize(`${summary.a11y} a11y`, `${summary.a11y} 无障碍`, opts.lang),
        localize(`${summary.usage} usage`, `${summary.usage} 用法`, opts.lang),
        localize(`${summary.performance} performance`, `${summary.performance} 性能`, opts.lang),
        localize(`${summary.skipped} skipped`, `${summary.skipped} 已跳过`, opts.lang),
      ].join(', ');

      if (opts.format === 'markdown' && (allIssues.length > 0 || skippedFiles.length > 0)) {
        console.log(`## ${localize('Lint Results', 'Lint 结果', opts.lang)}`);
        console.log('');
        console.log(localize(
          `Scanned ${files.length} files. Found ${allIssues.length} issues.`,
          `扫描了 ${files.length} 个文件，发现 ${allIssues.length} 个问题。`,
          opts.lang,
        ));
        console.log('');
        if (allIssues.length > 0) {
          const headers = [
            localize('Rule', '规则', opts.lang),
            localize('Severity', '级别', opts.lang),
            localize('Message', '信息', opts.lang),
            localize('File', '文件', opts.lang),
          ];
          const rows = allIssues.map((i) => [i.rule, i.severity, i.message, `${i.file}:${i.line}`]);
          console.log(formatTable(headers, rows, 'markdown'));
        }
        if (skippedFiles.length > 0) {
          console.log('');
          console.log(`### ${localize('Skipped Files', '跳过文件', opts.lang)}`);
          console.log('');
          console.log(formatTable(
            [
              localize('Reason', '原因', opts.lang),
              localize('Message', '信息', opts.lang),
              localize('File', '文件', opts.lang),
            ],
            skippedFiles.map((file) => [file.reason, file.message, file.file]),
            'markdown',
          ));
        }
        console.log('');
        console.log(`**${localize('Summary:', '摘要：', opts.lang)}** ${summaryParts}`);
        return;
      }

      if (allIssues.length === 0) {
        console.log(localize(
          `Scanned ${files.length} files. No issues found.`,
          `扫描了 ${files.length} 个文件，未发现问题。`,
          opts.lang,
        ));
        if (skippedFiles.length > 0) {
          console.log(localize(
            `Skipped ${skippedFiles.length} file${skippedFiles.length > 1 ? 's' : ''}:`,
            `跳过 ${skippedFiles.length} 个文件：`,
            opts.lang,
          ));
          printSkippedFiles(skippedFiles);
        }
        return;
      }

      console.log(localize(
        `Scanned ${files.length} files. Found ${allIssues.length} issues:`,
        `扫描了 ${files.length} 个文件，发现 ${allIssues.length} 个问题：`,
        opts.lang,
      ) + '\n');

      for (const issue of allIssues) {
        const icon = issue.severity === 'error' ? '✗' : '⚠';
        console.log(`  ${icon} ${issue.file}:${issue.line} [${issue.rule}]`);
        console.log(`    ${issue.message}`);
      }

      if (skippedFiles.length > 0) {
        console.log(`\n${localize('Skipped files:', '跳过文件：', opts.lang)}`);
        printSkippedFiles(skippedFiles);
      }

      console.log(`\n${localize('Summary:', '摘要：', opts.lang)} ${summaryParts}`);
    });
}
