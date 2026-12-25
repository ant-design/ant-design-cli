import { expect, it } from 'vitest';
import { parsePropsFromDoc } from '../api-doc.js';

it('skips nested Semantic DOM tables without dropping real props or later API sections', () => {
  const result = parsePropsFromDoc({
    name: 'Input',
    doc: `## API
### Input
| Property | Type |
| --- | --- |
| prefix | ReactNode |

### Semantic DOM
#### Input
| Property | Description |
| --- | --- |
| input | Input element |
| prefix | Wrapper of prefix |

#### Input.TextArea
| Property | Description |
| --- | --- |
| count | Character count |

### Input.Search
| Property | Type |
| --- | --- |
| loading | boolean |`,
  });
  expect(result?.props).toMatchObject([{ name: 'prefix', type: 'ReactNode' }]);
  expect(Object.keys(result!.subComponentProps)).toEqual(['Input.Search']);
});

it('reads GFM tables outside examples and preserves inline Markdown', () => {
  const result = parsePropsFromDoc({
    name: 'Select',
    doc: [
      '## API',
      '```md',
      '| Property | Type |',
      '| --- | --- |',
      '| example | number |',
      '## FAQ',
      '```',
      '',
      'Property | Description | Type',
      '--- | --- | ---',
      '~~mode~~ | Use `value` or [options](#options) | `a` \\| `b`',
    ].join('\n'),
  });
  expect(result?.props).toMatchObject([{
    name: 'mode', deprecated: true, description: 'Use `value` or [options](#options)', type: '`a` | `b`',
  }]);
});

it('recognizes the lowercase type header used by Rate and Flex', () => {
  const result = parsePropsFromDoc({
    name: 'Rate',
    doc: `## API
| Property | Description | type | Default | Version |
| --- | --- | --- | --- | --- |
| allowClear | Whether to allow clear | boolean | true | |`,
  });
  expect(result?.props).toMatchObject([{ name: 'allowClear', type: 'boolean', default: 'true' }]);
});

it('keeps legacy inline code pipes inside their cells without changing escaped pipes', () => {
  const result = parsePropsFromDoc({
    name: 'Input',
    doc: [
      '## API',
      '| Property | Description | Type | Default | Version |',
      '| --- | --- | --- | --- | --- |',
      '| autoSize | Use `true|false` or an object | boolean\\|object | false | |',
      "| onStep | Step callback | `(value: number, info: { type: 'up' | 'down' }) => void` | - | 4.7.0 |",
      '| animated | Only for `tabPosition="top" | "bottom"` | boolean \\| object | false | |',
      '| mode | `a\\|b` | `time|date|month` | `time` | |',
    ].join('\n'),
  });
  expect(result?.props).toMatchObject([
    { name: 'autoSize', description: 'Use `true|false` or an object', type: 'boolean|object', default: 'false' },
    { name: 'onStep', type: "`(value: number, info: { type: 'up' | 'down' }) => void`", default: '-', since: '4.7.0' },
    { name: 'animated', description: 'Only for `tabPosition="top" | "bottom"`', type: 'boolean | object', default: 'false' },
    { name: 'mode', description: '`a|b`', type: '`time|date|month`', default: '`time`' },
  ]);
  expect(result?.props[2]).not.toHaveProperty('since');
});

it('keeps the Color API separate from ColorPicker props', () => {
  const result = parsePropsFromDoc({
    name: 'ColorPicker',
    doc: '## API\n### Color\n| Name | Description |\n| --- | --- |\n| toHex | Convert |',
  });
  expect(result?.props).toEqual([]);
  expect(result?.subComponentProps['ColorPicker.Color']).toMatchObject([{ name: 'toHex' }]);
});

it('assigns the old Cascader showSearch table to its introductory paragraph', () => {
  const result = parsePropsFromDoc({
    name: 'Cascader',
    doc: `## API
| Property | Type |
| --- | --- |
| showSearch | boolean or object |

Fields in \`showSearch\`:

| Property | Description | Type |
| --- | --- | --- |
| limit | Set the count of filtered items | number |

### Option
| Property | Type |
| --- | --- |
| value | string |`,
    docZh: `## API
\`showSearch\` 为对象时，其中的字段：

| 参数 | 说明 | 类型 |
| --- | --- | --- |
| limit | 搜索结果展示数量 | number |`,
  });
  expect(result?.props).toMatchObject([{ name: 'showSearch' }]);
  expect(result?.subComponentProps['Cascader.showSearch']).toMatchObject([
    { name: 'limit', type: 'number', descriptionZh: '搜索结果展示数量' },
  ]);
  expect(result?.subComponentProps['Cascader.Option']).toMatchObject([{ name: 'value' }]);
});

it('keeps scrollTo argument shapes out of the Listy ref members', () => {
  const result = parsePropsFromDoc({
    name: 'Listy',
    doc: `## API
### Ref
| Name | Description | Type |
| --- | --- | --- |
| scrollTo | Scroll to an item | (config?: ListyScrollToConfig) => void |

\`ListyScrollToConfig\` is one of:

| Shape | Description |
| --- | --- |
| number | Scroll to a pixel offset |
| \`{ top?, left? }\` | Scroll to an absolute position |`,
  });
  expect(result?.subComponentProps['Listy.Ref']).toMatchObject([{ name: 'scrollTo' }]);
});

it('drops a documented inheritance link while keeping linked fields in MoreProps', () => {
  const result = parsePropsFromDoc({
    name: 'Tabs',
    doc: `## API
### MoreProps
| Property | Description | Type | Default | Version |
| --- | --- | --- | --- | --- |
| icon | Custom icon | ReactNode | - | |
| [DropdownProps](/components/dropdown#api) | Support other Dropdown props | | | |
| [buttonProps](#button) | Button options | ButtonProps | | |
| ~~visible~~ | Use \`open\` instead | boolean | - | |`,
  });
  expect(result?.subComponentProps['Tabs.MoreProps']).toMatchObject([
    { name: 'icon' },
    { name: 'buttonProps', type: 'ButtonProps' },
    { name: 'visible', deprecated: true },
  ]);
});

it('accepts the extra delimiter column in legacy Menu, Tabs and Message docs', () => {
  const result = parsePropsFromDoc({
    name: 'Tabs',
    doc: `## API
### Tabs
| Property | Description | Type | Default | Version |
| --- | --- | --- | --- | --- | --- |
| addIcon | Customize add icon | ReactNode | - | 4.4.0 |`.replaceAll('\n', '\r\n'),
  });
  expect(result?.props).toMatchObject([{ name: 'addIcon', type: 'ReactNode', since: '4.4.0' }]);
});

it('recognizes the old Mention component even with its deprecation suffix', () => {
  const result = parsePropsFromDoc({
    name: 'Mention (Deprecated)',
    doc: '## API\n### Mention\n| Property | Type |\n| --- | --- |\n| autoFocus | boolean |',
  });
  expect(result?.props).toMatchObject([{ name: 'autoFocus' }]);
});

it('pairs a translated heading by its anchor and uses 名称 for method names', () => {
  const result = parsePropsFromDoc({
    name: 'DatePicker',
    doc: '## API\n### Common Methods\n| Name | Description | Parameters |\n| --- | --- | --- |\n| focus() | Focus | (option?: FocusOptions) |',
    docZh: '## API\n### 共同的方法 {#common-methods}\n| 名称 | 说明 | 参数 |\n| --- | --- | --- |\n| focus() | 获取焦点 | - |',
  });
  expect(result?.subComponentProps['DatePicker.Common Methods']).toMatchObject([
    { name: 'focus()', type: '(option?: FocusOptions)', descriptionZh: '获取焦点' },
  ]);
});

it('separates config-only rows before matching same-name props across languages', () => {
  const result = parsePropsFromDoc({
    name: 'Alert',
    doc: `## API
| Property | Description | Version | [Global Config](/components/config-provider#component-config) |
| --- | --- | --- | --- |
| closeIcon | (Only supports global configuration) Custom icon | × | 5.14.0 |
| ~~closeIcon~~ | Legacy close icon | - | × |
| loadingIcon | (Only supports global configuration) Loading | | 6.3.0 |
| variant | Visual variant | 6.4.0 | 6.5.0 |`,
    docZh: `## API
| 参数 | 说明 | 版本 | [全局配置](/components/config-provider#component-config) |
| --- | --- | --- | --- |
| ~~closeIcon~~ | 旧版关闭图标 | - | × |
| closeIcon | （仅支持全局配置）自定义图标 | × | 5.14.0 |`,
  });
  expect(result?.props).toMatchObject([
    { name: 'closeIcon', descriptionZh: '旧版关闭图标', deprecated: true },
    { name: 'variant', since: '6.4.0' },
  ]);
  expect(result?.subComponentProps['Alert.Global Config']).toMatchObject([
    { name: 'closeIcon', descriptionZh: '（仅支持全局配置）自定义图标', since: '5.14.0' },
    { name: 'loadingIcon', since: '6.3.0' },
  ]);
});
