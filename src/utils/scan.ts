import { statSync, readFileSync } from 'node:fs';
import { extname } from 'node:path';
import fg from 'fast-glob';
import type { ImportDeclaration, JSXOpeningElement, Program } from 'oxc-parser';
import type { MetadataStore } from '../types.js';
import { createError, ErrorCodes, printError } from '../output/error.js';

export type SourceParser = typeof import('oxc-parser');

export const SCAN_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx']);
export const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', '.next']);

// .umi* matches umi's generated temp dirs (.umi, .umi-production, etc.)
const GLOB_IGNORE = [...SKIP_DIRS, '.umi*'].map((d) => `**/${d}/**`);

// Derive glob pattern from SCAN_EXTENSIONS to keep them in sync
const SOURCE_GLOB = `**/*.{${[...SCAN_EXTENSIONS].map((e) => e.slice(1)).join(',')}}`;

/**
 * Recursively collect source files from a directory or return a single file.
 */
export function collectFiles(dir: string): string[] {
  const stat = statSync(dir);
  if (stat.isFile()) return [dir];
  if (!stat.isDirectory()) throw new Error(`Expected a file or directory: ${dir}`);

  return fg.globSync(SOURCE_GLOB, {
    cwd: dir,
    absolute: true,
    ignore: GLOB_IGNORE,
    onlyFiles: true,
  });
}

export function reportScanError(error: unknown, format: string): void {
  printError(createError(ErrorCodes.INVALID_ARGUMENT, error instanceof Error ? error.message : String(error)), format);
  process.exitCode = 1;
}

/** Get the component name from a JSX element name AST node (e.g. "Button", "Typography.Text"). */
export function getJSXElementName(name: any): string {
  if (name.type === 'JSXMemberExpression') {
    return getJSXElementName(name.object) + '.' + name.property.name;
  }
  if (name.type === 'JSXIdentifier') {
    return name.name;
  }
  return '';
}

export interface ScanFileResult {
  usage: Map<string, { count: number; subComponents: Map<string, number> }>;
  migrationSource?: string;
}

function normalizeComponentKey(name: string): string {
  return name.replace(/[^a-z0-9]/gi, '').toLowerCase();
}

export function getComponentBySubpath(store: MetadataStore): Map<string, string> {
  const components = new Map(store.components.map((c) => [normalizeComponentKey(c.name), c.name]));
  for (const comp of store.components) {
    for (const key of Object.keys(comp.subComponentProps ?? {})) {
      const leaf = key.split('.').pop();
      if (!leaf) continue;
      const normalized = normalizeComponentKey(leaf);
      if (!components.has(normalized)) components.set(normalized, leaf);
    }
  }
  return components;
}

/** Parse source files, retrying .js files as JSX when standard JavaScript parsing fails. */
export function parseSourceFile({ parseSync }: SourceParser, filePath: string, content: string) {
  const parsed = parseSync(filePath, content);
  if (parsed.errors.length === 0 || extname(filePath).toLowerCase() !== '.js') {
    return parsed;
  }
  return parseSync(filePath, content, { lang: 'jsx' });
}

function getSubpathComponentName(subpath: string, componentBySubpath: Map<string, string>): string | undefined {
  const parts = subpath.split('/');
  if (parts.includes('style') || parts.includes('locale')) return undefined;
  for (let i = parts.length - 1; i >= 0; i--) {
    const componentName = componentBySubpath.get(normalizeComponentKey(parts[i]));
    if (componentName) return componentName;
  }
  return undefined;
}

export function collectAntdImports(program: Program, componentBySubpath: Map<string, string>, aliases = ['antd']) {
  const antdImportLocals = new Map<string, string>();
  const antdRootImportLocals = new Set<string>();
  const nonNamedImports: { node: ImportDeclaration; source: string; localName: string; kind: 'namespace' | 'default' }[] = [];

  for (const node of program.body) {
    if (node.type !== 'ImportDeclaration' || node.importKind === 'type') continue;
    const source = node.source.value;
    const alias = aliases.find((name) => source === name || source.startsWith(`${name}/`));
    if (!alias) continue;
    for (const spec of node.specifiers) {
      const localName = spec.local.name;
      if (spec.type === 'ImportSpecifier') {
        if (spec.importKind !== 'type') {
          antdImportLocals.set(localName, spec.imported.type === 'Literal' ? spec.imported.value : spec.imported.name);
        }
        continue;
      }
      const kind = spec.type === 'ImportDefaultSpecifier' ? 'default' : 'namespace';
      nonNamedImports.push({ node, source, localName, kind });
      if (source === alias) {
        antdRootImportLocals.add(localName);
      } else if (kind === 'default') {
        const name = getSubpathComponentName(source.slice(alias.length + 1), componentBySubpath);
        if (name) antdImportLocals.set(localName, name);
      }
    }
  }
  return { antdImportLocals, antdRootImportLocals, nonNamedImports };
}

function collectPatternNames(pattern: any, names: string[] = []): string[] {
  if (!pattern) return names;
  if (pattern.type === 'Identifier') {
    names.push(pattern.name);
  /* v8 ignore start -- defensive support for uncommon binding patterns */
  } else if (pattern.type === 'AssignmentPattern') {
    collectPatternNames(pattern.left, names);
  } else if (pattern.type === 'RestElement') {
    collectPatternNames(pattern.argument, names);
  } else if (pattern.type === 'ArrayPattern') {
    for (const element of pattern.elements ?? []) collectPatternNames(element, names);
  } else if (pattern.type === 'ObjectPattern') {
    for (const property of pattern.properties ?? []) {
      if (property.type === 'Property') {
        collectPatternNames(property.value, names);
      } else if (property.type === 'RestElement') {
        collectPatternNames(property.argument, names);
      }
    }
  } else if (pattern.pattern) {
    collectPatternNames(pattern.pattern, names);
  }
  /* v8 ignore stop */
  return names;
}

type BindingScopeKind = 'program' | 'function' | 'block' | 'catch' | 'class' | 'loop' | 'switch' | 'static';

function collectScopeBindings(program: Program, Visitor: SourceParser['Visitor']): Map<any, Set<string>> {
  const bindings = new Map<any, Set<string>>();
  const scopeStack: { node: any; kind: BindingScopeKind }[] = [];

  const pushScope = (node: any, kind: BindingScopeKind) => {
    bindings.set(node, new Set());
    scopeStack.push({ node, kind });
  };
  const declareIn = (scope: { node: any }, pattern: any) => {
    const names = bindings.get(scope.node)!;
    for (const name of collectPatternNames(pattern)) names.add(name);
  };
  const currentScope = () => scopeStack[scopeStack.length - 1];
  const nearestFunctionScope = () => [...scopeStack].reverse().find(
    ({ kind }) => kind === 'function' || kind === 'program' || kind === 'static',
  )!;
  const pushFunctionScope = (node: any) => {
    pushScope(node, 'function');
    if (node.type === 'FunctionExpression' && node.id) declareIn(currentScope(), node.id);
    for (const param of node.params ?? []) declareIn(currentScope(), param);
  };

  pushScope(program, 'program');
  const visitor = new Visitor({
    BlockStatement(node: any) {
      pushScope(node, 'block');
    },
    'BlockStatement:exit'() {
      scopeStack.pop();
    },
    FunctionDeclaration(node: any) {
      declareIn(currentScope(), node.id);
      pushFunctionScope(node);
    },
    'FunctionDeclaration:exit'() {
      scopeStack.pop();
    },
    FunctionExpression: pushFunctionScope,
    'FunctionExpression:exit'() {
      scopeStack.pop();
    },
    ArrowFunctionExpression: pushFunctionScope,
    'ArrowFunctionExpression:exit'() {
      scopeStack.pop();
    },
    ClassDeclaration(node: any) {
      declareIn(currentScope(), node.id);
      pushScope(node, 'class');
      declareIn(currentScope(), node.id);
    },
    'ClassDeclaration:exit'() {
      scopeStack.pop();
    },
    ClassExpression(node: any) {
      pushScope(node, 'class');
      if (node.id) declareIn(currentScope(), node.id);
    },
    'ClassExpression:exit'() {
      scopeStack.pop();
    },
    ForStatement(node: any) {
      pushScope(node, 'loop');
    },
    'ForStatement:exit'() {
      scopeStack.pop();
    },
    ForInStatement(node: any) {
      pushScope(node, 'loop');
    },
    'ForInStatement:exit'() {
      scopeStack.pop();
    },
    ForOfStatement(node: any) {
      pushScope(node, 'loop');
    },
    'ForOfStatement:exit'() {
      scopeStack.pop();
    },
    SwitchStatement(node: any) {
      // All cases share bindings. The discriminant still uses the enclosing scope.
      pushScope(node.cases[0] ?? node, 'switch');
    },
    'SwitchStatement:exit'() {
      scopeStack.pop();
    },
    StaticBlock(node: any) {
      pushScope(node, 'static');
    },
    'StaticBlock:exit'() {
      scopeStack.pop();
    },
    CatchClause(node: any) {
      pushScope(node, 'catch');
      if (node.param) declareIn(currentScope(), node.param);
    },
    'CatchClause:exit'() {
      scopeStack.pop();
    },
    VariableDeclaration(node: any) {
      const target = node.kind === 'var' ? nearestFunctionScope() : currentScope();
      for (const declaration of node.declarations ?? []) declareIn(target, declaration.id);
    },
  });
  visitor.visit(program);
  scopeStack.pop();
  return bindings;
}

export function trackScopes(program: Program, parser: SourceParser) {
  const bindings = collectScopeBindings(program, parser.Visitor);
  const stack = [bindings.get(program)!];
  const pushScope = (node: any) => { stack.push(bindings.get(node)!); };
  const popScope = () => { stack.pop(); };
  const isShadowed = (name: string) => stack.some((scope) => scope.has(name));
  const scopeVisitors = {
    BlockStatement: pushScope,
    'BlockStatement:exit': popScope,
    FunctionDeclaration: pushScope,
    'FunctionDeclaration:exit': popScope,
    FunctionExpression: pushScope,
    'FunctionExpression:exit': popScope,
    ArrowFunctionExpression: pushScope,
    'ArrowFunctionExpression:exit': popScope,
    ClassDeclaration: pushScope,
    'ClassDeclaration:exit': popScope,
    ClassExpression: pushScope,
    'ClassExpression:exit': popScope,
    ForStatement: pushScope,
    'ForStatement:exit': popScope,
    ForInStatement: pushScope,
    'ForInStatement:exit': popScope,
    ForOfStatement: pushScope,
    'ForOfStatement:exit': popScope,
    SwitchCase(node: any) {
      if (bindings.has(node)) pushScope(node);
    },
    'SwitchStatement:exit'(node: any) {
      if (node.cases.length) popScope();
    },
    StaticBlock: pushScope,
    'StaticBlock:exit': popScope,
    CatchClause: pushScope,
    'CatchClause:exit': popScope,
  };
  return { isShadowed, scopeVisitors };
}

/** Scan a single file for antd component imports and sub-component JSX usage. */
export function scanFile(
  filePath: string,
  parser: SourceParser,
  componentBySubpath: Map<string, string>,
  onSubComponent?: (name: string, node: JSXOpeningElement) => void,
): ScanFileResult {
  const usage: ScanFileResult['usage'] = new Map();
  let content: string;
  try {
    content = readFileSync(filePath, 'utf-8');
  /* v8 ignore start -- fs read error */
  } catch {
    return { usage };
  }
  /* v8 ignore stop */

  if (!content.includes('antd') && !content.includes('@ant-design/')) return { usage };
  const parsed = parseSourceFile(parser, filePath, content);
  if (parsed.errors.length > 0) return { usage };

  const { antdImportLocals } = collectAntdImports(parsed.program, componentBySubpath);
  for (const name of antdImportLocals.values()) {
    if (!usage.has(name)) usage.set(name, { count: 0, subComponents: new Map() });
    usage.get(name)!.count++;
  }

  if (!usage.size) {
    // Standalone style and patch imports can require migration even without component bindings.
    const imports = parsed.program.body.filter((node) =>
      node.type === 'ImportDeclaration' && !node.specifiers.length &&
      (node.source.value.startsWith('antd/') || node.source.value.startsWith('@ant-design/')),
    );
    return { usage, migrationSource: imports.map((node) => content.slice(node.start, node.end)).join('\n') };
  }
  const { isShadowed, scopeVisitors } = trackScopes(parsed.program, parser);
  const visitor = new parser.Visitor({
    ...scopeVisitors,
    JSXOpeningElement(node) {
      const [localName, ...members] = getJSXElementName(node.name).split('.');
      const parent = antdImportLocals.get(localName);
      if (!parent || !members.length || isShadowed(localName)) return;
      const fullName = [parent, ...members].join('.');
      onSubComponent?.(fullName, node);
      const { subComponents } = usage.get(parent)!;
      subComponents.set(fullName, (subComponents.get(fullName) || 0) + 1);
    },
  });
  visitor.visit(parsed.program);

  return { usage, migrationSource: content };
}
