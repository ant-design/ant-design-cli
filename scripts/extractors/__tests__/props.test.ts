import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it, expect } from 'vitest';
import { parseApiSections } from '../api-doc.js';
import { extractComponentApis, extractProps } from '../props.js';

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  tempDirs.length = 0;
});

it('treats both Markdown strikethrough spellings as deprecation', () => {
  const doc = '## API\n| Property | Type |\n| --- | --- |\n| ~foo~ | boolean |\n| ~~bar~~ | string |';
  expect(parseApiSections(doc, 'en').get('__main__')).toMatchObject([
    { name: 'foo', deprecated: true }, { name: 'bar', deprecated: true },
  ]);
});

it('excludes standalone references to inherited props from the property list', () => {
  const doc = '## API\n| Property | Type |\n| --- | --- |\n| icon | ReactNode |\n| [DropdownProps](/dropdown) | |';
  expect(parseApiSections(doc, 'en').get('__main__')).toMatchObject([{ name: 'icon' }]);
});

describe('API table cells', () => {
  it.each([
    ['`default` \\| `primary` \\| `danger`', '`default` | `primary` | `danger`'],
    ['`top` \\| `bottom` \\  | `left`', '`top` | `bottom` | `left`'],
    ['boolean', 'boolean'],
    ['string\\[]', 'string[]'],
    ['(item: T) \\<ReactNode>', '(item: T) <ReactNode>'],
    ['\\[ItemType\\[]](#itemtype)', '[ItemType[]](#itemtype)'],
    ['React.ReactElement&lt;InputProps>', 'React.ReactElement<InputProps>'],
    ['string &amp; number', 'string & number'],
    ['Array&lt;{key: string}&gt;\\[]', 'Array<{key: string}>[]'],
  ])('parses %s without shifting adjacent columns', (raw, type) => {
    const doc = `## API
| Property | Description | Type | Default | Version |
| --- | --- | --- | --- | --- |
| value | Set value | ${raw} | &lt;Input /&gt; | 5.21.0 |
| items | Optional items | string\\[] | \\[] | |`;
    expect(parseApiSections(doc, 'en').get('__main__')).toMatchObject([
      { name: 'value', description: 'Set value', type, default: '<Input />', since: '5.21.0' },
      { name: 'items', type: 'string[]', default: '[]' },
    ]);
  });
});

describe('extractProps', () => {
  it('reads the dateRender deprecation from the cellRender version without strikethrough', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'antd-cli-picker-'));
    tempDirs.push(root);
    const dir = path.join(root, 'components', 'date-picker');
    fs.mkdirSync(dir, { recursive: true });
    const table = `| Property | Description | Type | Version |
| --- | --- | --- | --- |
| dateRender | Use \`cellRender\` instead | Function | < 5.4.0 |
| cellRender | Render a cell | Function | 5.4.0 |`;
    fs.writeFileSync(path.join(dir, 'index.en-US.md'), `## API\n\n${table}\n\n### RangePicker\n\n${table}`);
    const api = extractProps(root, 'date-picker', 'DatePicker');
    for (const props of [api.props, api.subComponentProps['DatePicker.RangePicker']]) {
      expect(props.find(p => p.name === 'dateRender')?.deprecated).toBe('5.4.0');
    }
  });

  it('follows legacy Tooltip API links without inheriting Tooltip-only rows', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'antd-cli-common-'));
    tempDirs.push(root);
    const dirs = new Map([['Tooltip', 'tooltip'], ['Popover', 'popover'], ['Popconfirm', 'popconfirm']]);
    const table = (name: string) => `| Property | Type |\n| --- | --- |\n| ${name} | boolean |`;
    for (const [name, folder] of dirs) {
      const dir = path.join(root, 'components', folder);
      fs.mkdirSync(dir, { recursive: true });
      const body = name === 'Tooltip'
        ? `${table('title')}\n\n### Common API\n\n${table('open')}`
        : `${table('content')}\n\nConsult [Tooltip](/components/tooltip/#API).`;
      fs.writeFileSync(path.join(dir, 'index.en-US.md'), `## API\n\n${body}`);
    }
    const apis = extractComponentApis(root, dirs);
    for (const name of ['Popover', 'Popconfirm']) {
      expect(apis.get(name)!.props.map(p => p.name)).toEqual(['content', 'open']);
    }
  });

  it('expands common props, fills missing fields, and preserves specific duplicates', () => {
    const antdDir = fs.mkdtempSync(path.join(os.tmpdir(), 'antd-cli-props-'));
    tempDirs.push(antdDir);

    const tooltipDir = path.join(antdDir, 'components', 'tooltip');
    const sharedDir = path.join(tooltipDir, 'shared');
    const nestedDir = path.join(sharedDir, 'nested');
    fs.mkdirSync(nestedDir, { recursive: true });

    fs.writeFileSync(path.join(tooltipDir, 'index.en-US.md'), `---
title: Tooltip
---

## API

| Property | Description | Type | Default value | Version |
| --- | --- | --- | --- | --- |
| title | Tooltip title | ReactNode | - | 5.0.0 |
| active | Component active | boolean | | 6.0.0 |
| width | Set title width | number \\| string | - | |
| width | Set paragraph width | number \\| string \\| Array<number \\| string> | - | |

### Common API

<embed src="./shared/sharedProps.en-US.md"></embed>

### ItemType

#### MenuItem

| Property | Description | Type | Default |
| --- | --- | --- | --- |
| disabled | Whether the menu item is disabled | boolean | false |

#### SubMenu

| Property | Description | Type | Default |
| --- | --- | --- | --- |
| disabled | Whether the sub-menu is disabled | boolean | false |
`);
    fs.writeFileSync(path.join(tooltipDir, 'index.zh-CN.md'), `---
title: Tooltip
---

## API

| 参数 | 说明 | 类型 | 默认值 | 版本 |
| --- | --- | --- | --- | --- |
| title | 提示文字 | ReactNode | - | 5.0.0 |
| width | 设置标题占位图的宽度 | number \| string | - | |
| width | 设置段落占位图的宽度 | number \| string \| Array<number \| string> | - | |

### 共同的 API

<embed src="./shared/sharedProps.zh-CN.md"></embed>

### ItemType

#### MenuItem

| 参数 | 说明 | 类型 | 默认值 |
| --- | --- | --- | --- |
| disabled | 菜单项是否禁用 | boolean | false |

#### SubMenu

| 参数 | 说明 | 类型 | 默认值 |
| --- | --- | --- | --- |
| disabled | 子菜单是否禁用 | boolean | false |
`);
    fs.writeFileSync(path.join(sharedDir, 'sharedProps.en-US.md'), `| Property | Description | Type | Default | Version |
| --- | --- | --- | --- | --- |
| title | Shared title | ReactNode | - | 4.0.0 |
| active | Shared active | boolean | false | 5.0.0 |
| arrow | Show the arrow | boolean | true | 5.2.0 |
| open | Whether the popup is open | boolean | false | - |

<embed src="./nested/nestedProps.en-US.md"></embed>
`);
    fs.writeFileSync(path.join(sharedDir, 'sharedProps.zh-CN.md'), `| 参数 | 说明 | 类型 | 默认值 | 版本 |
| --- | --- | --- | --- | --- |
| title | 共享标题 | ReactNode | - | 4.0.0 |
| active | 是否展示动画效果 | boolean | false | 5.0.0 |
| arrow | 是否显示箭头 | boolean | true | 5.2.0 |
| open | 浮层是否打开 | boolean | false | - |

<embed src="./nested/nestedProps.zh-CN.md"></embed>
`);
    fs.writeFileSync(path.join(nestedDir, 'nestedProps.en-US.md'), `| Property | Description | Type | Default |
| --- | --- | --- | --- |
| nested | Nested shared prop | string | - |

<embed src="../sharedProps.en-US.md"></embed>
`);
    fs.writeFileSync(path.join(nestedDir, 'nestedProps.zh-CN.md'), `| 参数 | 说明 | 类型 | 默认值 |
| --- | --- | --- | --- |
| nested | 嵌套共享属性 | string | - |

<embed src="../sharedProps.zh-CN.md"></embed>
`);

    const result = extractProps(antdDir, 'tooltip', 'Tooltip');

    expect(result.props.map((prop) => prop.name)).toEqual([
      'title',
      'active',
      'width',
      'width',
      'arrow',
      'open',
      'nested',
    ]);
    expect(result.props[0]).toMatchObject({
      description: 'Tooltip title',
      descriptionZh: '提示文字',
      since: '5.0.0',
    });
    expect(result.props[1]).toMatchObject({
      description: 'Component active',
      descriptionZh: '是否展示动画效果',
      default: 'false',
      since: '6.0.0',
    });
    expect(result.props.filter((prop) => prop.name === 'width')).toEqual([
      expect.objectContaining({
        description: 'Set title width',
        descriptionZh: '设置标题占位图的宽度',
      }),
      expect.objectContaining({
        description: 'Set paragraph width',
        descriptionZh: '设置段落占位图的宽度',
      }),
    ]);
    expect(result.props[4]).toMatchObject({
      description: 'Show the arrow',
      descriptionZh: '是否显示箭头',
    });
    expect(result.props[5]).not.toHaveProperty('since');
    expect(result.props.filter((prop) => prop.name === 'nested')).toEqual([
      expect.objectContaining({
        description: 'Nested shared prop',
        descriptionZh: '嵌套共享属性',
      }),
    ]);
    expect(result.subComponentProps['Tooltip.MenuItem']).toEqual([
      expect.objectContaining({
        name: 'disabled',
        description: 'Whether the menu item is disabled',
        descriptionZh: '菜单项是否禁用',
      }),
    ]);
    expect(result.subComponentProps['Tooltip.SubMenu']).toEqual([
      expect.objectContaining({
        name: 'disabled',
        description: 'Whether the sub-menu is disabled',
        descriptionZh: '子菜单是否禁用',
      }),
    ]);
  });

  it('classifies an embedded shared props file without a markdown heading', () => {
    const antdDir = fs.mkdtempSync(path.join(os.tmpdir(), 'antd-cli-props-'));
    tempDirs.push(antdDir);

    const popoverDir = path.join(antdDir, 'components', 'popover');
    const sharedDir = path.join(antdDir, 'components', 'tooltip', 'shared');
    fs.mkdirSync(popoverDir, { recursive: true });
    fs.mkdirSync(sharedDir, { recursive: true });

    fs.writeFileSync(path.join(popoverDir, 'index.en-US.md'), `## API

| Property | Description | Type | Default value | Version |
| --- | --- | --- | --- | --- |
| classNames | Component semantic classes | object | - | |

<!-- Common API -->

<embed src="../tooltip/shared/sharedProps.en-US.md"></embed>
`);
    fs.writeFileSync(path.join(sharedDir, 'sharedProps.en-US.md'), `| Property | Description | Type | Default | Version |
| --- | --- | --- | --- | --- |
| classNames | Shared semantic classes | object | - | 5.23.0 |
| styles | Shared semantic styles | object | - | 5.23.0 |
`);

    const result = extractProps(antdDir, 'popover', 'Popover');

    expect(result.props.map((prop) => prop.name)).toEqual(['classNames', 'styles']);
    expect(result.props[0]).toMatchObject({
      description: 'Component semantic classes',
      since: '5.23.0',
    });
  });

  it.skipIf(process.platform === 'win32')('rejects embedded files symlinked outside the source root', () => {
    const antdDir = fs.mkdtempSync(path.join(os.tmpdir(), 'antd-cli-props-'));
    const outsideDir = fs.mkdtempSync(path.join(os.tmpdir(), 'antd-cli-props-outside-'));
    tempDirs.push(antdDir, outsideDir);

    const tooltipDir = path.join(antdDir, 'components', 'tooltip');
    const sharedDir = path.join(tooltipDir, 'shared');
    fs.mkdirSync(sharedDir, { recursive: true });

    const outsideFile = path.join(outsideDir, 'outside.md');
    fs.writeFileSync(outsideFile, `| Property | Description | Type | Default |
| --- | --- | --- | --- |
| leaked | Must not be read | string | - |
`);
    fs.symlinkSync(outsideFile, path.join(sharedDir, 'sharedProps.en-US.md'));
    fs.writeFileSync(path.join(tooltipDir, 'index.en-US.md'), `## API

<embed src="./shared/sharedProps.en-US.md"></embed>
`);

    expect(extractProps(antdDir, 'tooltip', 'Tooltip').props).toEqual([]);
  });
});

it('distinguishes InputNumber from Input in legacy ConfigProvider translations', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'antd-component-config-'));
  tempDirs.push(dir);
  const folder = path.join(dir, 'components/config-provider');
  fs.mkdirSync(folder, { recursive: true });
  for (const lang of ['en-US', 'zh-CN']) {
    fs.writeFileSync(path.join(folder, `index.${lang}.md`), `## API
### Component Config
| Property | Description | Type |
| --- | --- | --- |
| input | ${lang === 'en-US' ? 'Set Input common props' : '设置 Input 组件的通用属性'} | object |
| inputNumber | ${lang === 'en-US' ? 'Set InputNumber common props' : '设置 Input 组件的通用属性'} | object |`);
  }
  const api = extractComponentApis(dir, new Map([['ConfigProvider', 'config-provider']]));
  expect(api.get('ConfigProvider')?.subComponentProps['ConfigProvider.Component Config']).toMatchObject([
    { name: 'input', descriptionZh: '设置 Input 组件的通用属性' },
    { name: 'inputNumber', descriptionZh: '设置 InputNumber 组件的通用属性' },
  ]);
});

it('uses only matching ConfigProvider fields and preserves explicit global settings', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'antd-component-config-'));
  tempDirs.push(dir);
  const dirs = new Map([['Alert', 'alert'], ['Button', 'button'], ['ConfigProvider', 'config-provider']]);
  for (const folder of dirs.values()) fs.mkdirSync(path.join(dir, 'components', folder), { recursive: true });
  fs.writeFileSync(path.join(dir, 'components/config-provider/index.en-US.md'), `## API
### Component Config
| Property | Type |
| --- | --- |
| alert | { closeIcon?: React.ReactNode, loadingIcon?: ReactNode } |
| button | { loadingIcon?: ReactNode } |`);
  fs.writeFileSync(path.join(dir, 'components/alert/index.en-US.md'), `## API
| Property | Type | Version | Global Config |
| --- | --- | --- | --- |
| closeIcon | CustomIcon | × | 5.14.0 |`);
  const read = () => extractComponentApis(dir, dirs);
  const result = read();
  expect(result.get('Alert')?.subComponentProps['Alert.Global Config']).toMatchObject([
    { name: 'closeIcon', type: 'CustomIcon' },
  ]);
  expect(result.get('Button')?.subComponentProps['Button.Global Config']).toMatchObject([
    { name: 'loadingIcon', type: 'ReactNode', since: '6.3.0' },
  ]);
  dirs.delete('ConfigProvider');
  expect(read().get('Button')?.subComponentProps).toEqual({});
});

it('fills a verified source-only prop until the official table documents it', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'antd-source-props-'));
  tempDirs.push(dir);
  const slider = path.join(dir, 'components', 'slider');
  fs.mkdirSync(slider, { recursive: true });
  const read = () => extractProps(dir, 'slider', 'Slider').props;
  const declaration = "  ariaDescribedByForHandle?: SliderProps['ariaDescribedByForHandle'];";
  fs.writeFileSync(path.join(slider, 'index.tsx'), 'export interface SliderBaseProps {}');
  expect(read()).toEqual([]);
  fs.writeFileSync(path.join(slider, 'index.tsx'), `export interface SliderBaseProps {\n${declaration}\n}`);
  expect(read()).toMatchObject([{ name: 'ariaDescribedByForHandle', since: '6.7.0' }]);
  fs.writeFileSync(path.join(slider, 'index.en-US.md'),
    '## API\n| Property | Type |\n| --- | --- |\n| ariaDescribedByForHandle | DocumentedType |');
  expect(read()).toMatchObject([{ name: 'ariaDescribedByForHandle', type: 'DocumentedType' }]);
});

it('keeps semantic slot names out of the API diff', () => {
  const doc = '## API\n### `styles` 和 `classNames` attribute\n| Property | Description | Version |\n| --- | --- | --- |\n| cover | Cover | 5.14.0 |';
  expect(parseApiSections(doc, 'en', 'Card').size).toBe(0);
});
