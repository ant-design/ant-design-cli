import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import * as ts from 'typescript/sync';
import { getDataPath, latestTag } from '../src/data/files.js';
import type { MetadataStore } from '../src/types.js';

const primitives = new Map([
  ['string', ts.TypeFlags.StringLike],
  ['number', ts.TypeFlags.NumberLike],
  ['boolean', ts.TypeFlags.BooleanLike],
]);
const primitiveFlags = ts.TypeFlags.StringLike | ts.TypeFlags.NumberLike | ts.TypeFlags.BooleanLike;

function branches(type: ts.Type) {
  return ts.isUnionType(type) ? type.getTypes() : [type];
}

/** Check the documented API against the matching published declarations, without changing the data. */
export function validateApiTypes(antdDir: string, snapshot = join(getDataPath(), `v${latestTag()}.json`)) {
  const store: MetadataStore = JSON.parse(readFileSync(snapshot, 'utf8'));
  const pkg = JSON.parse(readFileSync(join(antdDir, 'package.json'), 'utf8'));
  if (pkg.name !== 'antd' || pkg.version !== store.version) {
    throw new Error(`Expected antd@${store.version} for ${snapshot}, got ${pkg.name}@${pkg.version}`);
  }

  const entry = resolve(antdDir, 'es/index.d.ts');
  using api = new ts.API();
  using program = api.createProgram([entry], {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    strict: true,
    // @rc-component/image narrows a callback parameter. Callback variance is outside this audit.
    strictFunctionTypes: false,
    types: [],
    skipDefaultLibCheck: true,
    noEmit: true,
  });
  const diagnostics = [
    ...program.getProgramDiagnostics(),
    ...program.getSyntacticDiagnostics(),
    ...program.getGlobalDiagnostics(),
    ...program.getSemanticDiagnostics(),
  ];
  if (diagnostics.length) throw new Error(ts.formatDiagnostics(diagnostics, program));
  const { checker } = program.getProject();

  function exported(name: string, file = entry) {
    const module = checker.getSymbolOfSourceFile(file);
    const symbol = module && checker.getExportsOfModule(module).find(s => s.name === name);
    if (!symbol) throw new Error(`Missing export ${name} in ${file}`);
    return checker.getDeclaredTypeOfSymbol(symbol);
  }

  // Nested keys can exist only on the object branch, e.g. showTime?: boolean | SharedTimeProps.
  function members(types: ts.Type[], [head, ...tail]: string[]): ts.Symbol[] {
    const symbols = types.flatMap(branches).flatMap(t => checker.getPropertyOfType(t, head) ?? []);
    return tail.length ? members(symbols.map(s => checker.getTypeOfSymbol(s)), tail) : symbols;
  }

  let checked = 0;
  let unmappedRows = 0;
  const errors: string[] = [];
  const warnings: string[] = [];
  const skipped: string[] = [];
  for (const { name, props, subComponentProps } of store.components) {
    const subtableOnly = ['Grid', 'Icon', 'Typography'].includes(name)
      && Object.values(subComponentProps ?? {}).some(rows => rows.length);
    if (!props || (!props.length && !subtableOnly)) errors.push(`${name} is missing its main API table`);
    for (const [table, rows] of Object.entries({ [name]: props, ...subComponentProps })) {
      if (table === name && !rows?.length) continue;
      let types: ts.Type[];
      let prefix = '';
      try {
        if (table === `${name}.Global Config`) {
          types = [exported('ConfigProviderProps')];
          prefix = name[0].toLowerCase() + name.slice(1) + '.';
        } else if (table === 'ColorPicker.Color') {
          types = [exported('Color', resolve(antdDir, 'es/color-picker/index.d.ts'))];
        } else if (table !== name) {
          unmappedRows += rows.length;
          continue;
        } else if (name === 'Message' || name === 'Notification') {
          skipped.push(`${table} (${rows.length})`);
          continue;
        } else if (name === 'Slider') {
          types = [exported('SliderSingleProps'), exported('SliderRangeProps')];
        } else {
          types = [exported(`${name}Props`)];
        }
      } catch (error) {
        errors.push(`${table}: ${error}`);
        continue;
      }
      if (!rows.length) errors.push(`${table} has an empty API table`);
      for (const prop of rows) {
        const key = `${table}.${prop.name}`;
        const symbols = members(types, (prefix + prop.name).split('.'));
        // DatePicker still forwards the deprecated callback for picker="time".
        if (!symbols.length && key === 'DatePicker.onSelect' && prop.deprecated) {
          skipped.push(key);
          continue;
        }
        checked++;
        if (!symbols.length) {
          errors.push(`${key} is missing from antd@${pkg.version}`);
          continue;
        }
        if (table === name && !prop.deprecated && symbols.every(s => s.getJsDocTags(checker).some(t => t.name === 'deprecated'))) {
          warnings.push(`${key} is @deprecated in antd@${pkg.version}`);
        }
        const expected = primitives.get(prop.type);
        if (expected) {
          const actual = symbols.flatMap(s => branches(checker.getNonNullableType(checker.getTypeOfSymbol(s))));
          if (actual.every(t => (t.flags & primitiveFlags) && !(t.flags & expected))) {
            warnings.push(`${key} documented as ${prop.type}, declared as ${actual.map(t => checker.typeToString(t)).join(' | ')}`);
          }
        }
      }
    }
  }
  if (!checked) errors.push('No comparable API rows');
  return { checked, errors, warnings, skipped, unmappedRows };
}

if (process.argv[1] && import.meta.filename === resolve(process.argv[1])) {
  const result = validateApiTypes(process.argv[2] ?? 'node_modules/antd');
  console.log(`Checked ${result.checked} API rows. Skipped ${result.unmappedRows} unmapped subtable rows and ${result.skipped.join(', ') || 'no main rows'}.`);
  for (const warning of result.warnings) console.warn(`[WARN] ${warning}`);
  for (const error of result.errors) console.error(`[ERROR] ${error}`);
  if (result.errors.length) process.exitCode = 1;
}
