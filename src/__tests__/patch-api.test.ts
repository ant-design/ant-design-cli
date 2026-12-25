import { describe, expect, it } from 'vitest';
import { createToolHandler } from '../mcp/tools.js';
import { run, runCLI } from './helper.js';

describe('patch-level API history', () => {
  it.each([
    ['Avatar', '5.23.4', '5.24.9'],
    ['Avatar', '5.24.5', '5.24.6'],
    ['Badge', '5.8.4', '5.8.5'],
    ['ConfigProvider', '5.25.1', '5.25.2'],
    ['Input', '5.14.0', '5.14.1'],
    ['Calendar', '5.21.2', '5.21.3'],
    ['DatePicker', '5.21.5', '5.21.6'],
    ['Pagination', '6.2.0', '6.2.1'],
    ['DatePicker', '6.3.5', '6.3.6'],
    ['Drawer', '6.3.5', '6.3.6'],
    ['Select', '6.3.5', '6.3.6'],
    ['Slider', '6.3.5', '6.3.6'],
    ['Rate', '6.3.5', '6.3.6'],
    ['Flex', '6.3.5', '6.3.6'],
  ])('ignores documentation-only changes to %s between %s and %s', async (name, from, to) => {
    const diff = JSON.parse(await run('changelog', from, to, name, '--format', 'json'));
    expect(diff.diffs).toEqual([]);
  });

  it('preserves historical types and defaults across unescaped pipes in inline code', async () => {
    const info = JSON.parse(await run('info', 'InputNumber', '--version', '4.7.2', '--format', 'json'));
    expect(info.props).toContainEqual(expect.objectContaining({
      name: 'onStep', type: expect.stringContaining("'up' | 'down'"), default: '-',
    }));
  });

  it('includes the TabItem fields when items first shipped', async () => {
    const info = JSON.parse(await run('info', 'Tabs', '--version', '4.23.0', '--format', 'json'));
    expect(info.props).toContainEqual(expect.objectContaining({ name: 'items', since: '4.23.0' }));
    expect(info.subComponentProps['Tabs.TabItem']).toContainEqual(expect.objectContaining({ name: 'label' }));
  });

  it('resolves linked Tooltip props with the Popconfirm trigger default', async () => {
    const info = JSON.parse(await run('info', 'Popconfirm', '--version', '5.20.0', '--format', 'json'));
    expect(info.props).toContainEqual(expect.objectContaining({ name: 'trigger', default: '`click`' }));
  });

  it('reports global settings when first supported, even before they had dedicated columns', async () => {
    const added = async (from: string, to: string, component: string) => {
      const diff = JSON.parse(await run('changelog', from, to, component, '--format', 'json'));
      return diff.added.map((p: { name: string }) => p.name).filter((name: string) => name.includes('.Global Config.'));
    };
    expect(await added('5.13.3', '5.14.0', 'Alert')).toEqual(['Alert.Global Config.closeIcon']);
    expect(await added('6.1.4', '6.2.0', 'Alert')).toEqual([
      'Alert.Global Config.errorIcon', 'Alert.Global Config.infoIcon',
      'Alert.Global Config.successIcon', 'Alert.Global Config.warningIcon',
    ]);
    expect(await added('6.2.3', '6.3.0', 'Button')).toEqual(['Button.Global Config.loadingIcon']);
    expect(await added('6.3.7', '6.4.0', 'DatePicker')).toEqual(['DatePicker.Global Config.clearIcon']);
    const alert = JSON.parse(await run('info', 'Alert', '--version', '6.4.0', '--format', 'json'));
    expect(alert.subComponentProps['Alert.Global Config']).toContainEqual(
      expect.objectContaining({ name: 'closeIcon', since: '5.14.0' }),
    );
  });

  it('does not report a move from ConfigProvider to the component docs as a new API', async () => {
    const cli = JSON.parse(await run('changelog', '6.3.7', '6.4.0', '--format', 'json'));
    const affected = cli.diffs.filter((d: { component: string }) => ['Alert', 'Button'].includes(d.component));
    expect(affected).toMatchObject([{ component: 'Alert', added: [{ name: 'variant' }], changed: [], removed: [] }]);
    const tools = createToolHandler({ version: '6.7.4', lang: 'en' });
    const result = await tools('antd_changelog', { v1: '6.3.7', v2: '6.4.0', component: 'Alert' });
    expect(JSON.parse(result.content[0].text).diffs).toEqual(affected);
  });

  it('keeps global settings and deprecated component props distinct in CLI and MCP', async () => {
    const cli = JSON.parse(await run('info', 'Alert', '--version', '6.7.4', '--format', 'json', '--detail'));
    expect(cli.props).toContainEqual(expect.objectContaining({ name: 'closeIcon', deprecated: true }));
    expect(cli.props).not.toContainEqual(expect.objectContaining({ name: 'errorIcon' }));
    expect(cli.subComponentProps['Alert.Global Config']).toContainEqual(
      expect.objectContaining({ name: 'closeIcon', since: '5.14.0' }),
    );
    const tools = createToolHandler({ version: '6.7.4', lang: 'en' });
    const result = await tools('antd_info', { component: 'Alert', detail: true });
    expect(JSON.parse(result.content[0].text)).toEqual(cli);
  });

  it('resolves unannotated additions without changing the shared snapshot', async () => {
    const slider = async (version: string) => JSON.parse(
      await run('info', 'Slider', '--version', version, '--format', 'json'),
    ).props.map((p: { name: string }) => p.name);
    expect(await slider('6.7.1')).not.toContain('startPoint');
    expect(await slider('6.7.2')).toContain('startPoint');
    expect(await slider('6.7.0')).not.toContain('startPoint');
    expect(await slider('6.7.4')).toContain('startPoint');
  });

  it('compares earlier subcomponent types with their later definitions', async () => {
    const diff = JSON.parse(await run('changelog', '6.7.2', '6.7.3', 'Layout', '--format', 'json'));
    expect(diff.changed).toContainEqual({ name: 'Layout.Sider.collapsedWidth', change: 'number → number | string' });
  });

  it('follows QRCode across the qrcode to qr-code directory rename', async () => {
    const old = JSON.parse(await run('info', 'QRCode', '--version', '5.7.0', '--format', 'json'));
    expect(old.props).toContainEqual(expect.objectContaining({ name: 'value' }));
  });

  it('normalizes the v prefix and build metadata when looking up a release', async () => {
    const diff = JSON.parse(await run('changelog', 'v6.7.1+local', '6.7.2', 'Slider', '--format', 'json'));
    expect(diff.added).toEqual([{ name: 'startPoint', type: 'number' }]);
  });

  it('does not report identical APIs for unbundled patch versions', async () => {
    const result = await runCLI('changelog', '6.7.4', '6.7.999', '--format', 'json');
    expect(result.exitCode).toBe(1);
    expect(JSON.parse(result.stderr).code).toBe('VERSION_NOT_FOUND');
  });

  it('uses the same patch history in the MCP diff tool', async () => {
    const tools = createToolHandler({ version: '6.7.4', lang: 'en' });
    const result = await tools('antd_changelog', { v1: '6.7.1', v2: '6.7.2', component: 'Slider' });
    expect(JSON.parse(result.content[0].text).diffs).toEqual([
      { component: 'Slider', added: [{ name: 'startPoint', type: 'number' }], removed: [], changed: [] },
    ]);
  });

  it('includes the public Slider accessibility prop missing from the Markdown table', async () => {
    const info = async (version: string) => JSON.parse(await run('info', 'Slider', '--version', version, '--format', 'json'));
    const prop = expect.objectContaining({ name: 'ariaDescribedByForHandle', type: 'string | string[]', since: '6.7.0' });
    expect((await info('6.7.0')).props).toContainEqual(prop);
    expect((await info('6.6.8')).props).not.toContainEqual(prop);
  });
});
