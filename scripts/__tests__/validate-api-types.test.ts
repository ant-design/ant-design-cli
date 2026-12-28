import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { validateApiTypes } from '../validate-api-types.js';

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'antd-api-types-'));
  mkdirSync(join(dir, 'es'));
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'antd', version: '6.7.4' }));
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

function fixture(declarations: string, components: unknown[], version = '6.7.4') {
  // Limit fixtures to ES5 utilities such as Omit to avoid loading the DOM declarations.
  writeFileSync(join(dir, 'es/index.d.ts'), `/// <reference no-default-lib="true" />
/// <reference lib="es5" />
${declarations}`);
  const snapshot = join(dir, 'v6.7.4.json');
  writeFileSync(snapshot, JSON.stringify({ version, components }));
  return validateApiTypes(dir, snapshot);
}

const props = (...names: string[]) => names.map(name => ({ name }));

it('resolves exported aliases, inherited keys, nested unions and both Slider variants', () => {
  const result = fixture(`
    interface Base {
      /** @deprecated Use onPress */
      onClick(): void;
      hidden: boolean;
    }
    interface Button extends Omit<Base, 'hidden'> { options?: false | { open: boolean } }
    export { Button as ButtonProps };
    export type SliderSingleProps = { startPoint?: number };
    export type SliderRangeProps = { range: true };
    export type DatePickerProps = { open?: boolean };
  `, [
    { name: 'Button', props: props('onClick', 'options.open', 'hidden', 'options.missing') },
    { name: 'Slider', props: props('startPoint', 'range') },
    { name: 'DatePicker', props: [{ name: 'onSelect', deprecated: true }, { name: 'typo', deprecated: true }] },
    { name: 'Message', props: props('content') },
    { name: 'Missing', props: props('value') },
  ]);
  expect(result.checked).toBe(7);
  expect(result.errors).toEqual([
    expect.stringContaining('Button.hidden'),
    expect.stringContaining('Button.options.missing'),
    expect.stringContaining('DatePicker.typo'),
    expect.stringContaining('MissingProps'),
  ]);
  expect(result.skipped.join(' ')).toContain('Message');
  expect(result.skipped.join(' ')).toContain('DatePicker.onSelect');
  expect(result.warnings).toEqual([expect.stringContaining('Button.onClick')]);
});

it('rejects lost or misplaced main tables even when a global setting passes', () => {
  const result = fixture('export type ConfigProviderProps = { button?: { loadingIcon: string } };', [
    { name: 'Button', props: [], subComponentProps: { 'Button.Global Config': props('loadingIcon') } },
    { name: 'Select', props: [], subComponentProps: { 'Select.Options': props('value') } },
    { name: 'Grid', props: [], subComponentProps: { 'Grid.Row': props('align') } },
    { name: 'Icon', props: [], subComponentProps: { 'Icon.Common Icon': props('spin') } },
    { name: 'Typography', props: [], subComponentProps: { 'Typography.Text': props('strong') } },
  ]);
  expect(result.errors).toEqual([
    'Button is missing its main API table',
    'Select is missing its main API table',
  ]);
});

it('rejects missing props and empty mapped subtables', () => {
  const result = fixture(`
    export type ButtonProps = { loading: boolean };
    export type ConfigProviderProps = { button?: { loadingIcon: string } };
  `, [
    { name: 'Grid', props: [] },
    { name: 'Input' },
    { name: 'Button', props: props('loading'), subComponentProps: { 'Button.Global Config': [] } },
  ]);
  expect(result.errors).toEqual([
    expect.stringContaining('Grid'),
    expect.stringContaining('Input'),
    expect.stringContaining('Button.Global Config'),
  ]);
});

it('checks global-only options and Color methods against their own types', () => {
  mkdirSync(join(dir, 'es/color-picker'));
  writeFileSync(join(dir, 'es/color-picker/index.d.ts'), `
    export interface Color { toHex(): string }
    export interface ColorPickerProps { value?: Color }
  `);
  const result = fixture(`
    export type { ColorPickerProps } from './color-picker';
    export type ButtonProps = { loading: boolean };
    export type ConfigProviderProps = { button?: {
      /** @deprecated This tag belongs to the local option */
      loadingIcon?: string;
    } };
  `, [
    { name: 'Button', props: props('loadingIcon'), subComponentProps: {
      'Button.Global Config': props('loadingIcon', 'loading'),
      'Button.Methods': props('focus'),
    } },
    { name: 'ColorPicker', props: props('value'), subComponentProps: { 'ColorPicker.Color': props('toHex', 'value') } },
  ]);
  expect(result.errors).toEqual([
    expect.stringContaining('Button.loadingIcon'),
    expect.stringContaining('Button.Global Config.loading'),
    expect.stringContaining('ColorPicker.Color.value'),
  ]);
  expect(result.unmappedRows).toBe(1);
  expect(result.warnings).toEqual([]);
});

it('only warns on definite primitive conflicts, allowing literals, unions and opaque types', () => {
  const result = fixture(`
    type Size = 'large' | 'small';
    export type ButtonProps<T> = { size?: Size; count?: 1 | 2; value: string | number; data: T };
  `, [{ name: 'Button', props: [
    { name: 'size', type: 'string' },
    { name: 'count', type: 'boolean' },
    { name: 'value', type: 'string' },
    { name: 'data', type: 'number' },
  ] }]);
  expect(result.errors).toEqual([]);
  expect(result.warnings).toEqual([expect.stringContaining('Button.count')]);
});

it('rejects unresolved type dependencies even when the documented key exists', () => {
  expect(() => fixture(`
    import type { Native } from 'missing-dependency';
    export interface ButtonProps extends Native { loading: boolean }
  `, [{ name: 'Button', props: props('loading') }])).toThrow('missing-dependency');
});

it('rejects a mismatched snapshot', () => {
  expect(() => fixture('', [], '6.7.3')).toThrow(/6\.7\.4/);
});
