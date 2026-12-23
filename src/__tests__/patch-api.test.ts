import { describe, expect, it } from 'vitest';
import { createToolHandler } from '../mcp/tools.js';
import { run, runCLI } from './helper.js';

describe('patch-level API history', () => {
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
